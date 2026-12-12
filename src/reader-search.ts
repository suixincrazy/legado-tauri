import CryptoJS from 'crypto-js';
import type {Book,Settings} from './model';
import type {ReplaceRule} from './replacement';
import {processReaderContent} from './reader-content';
import {readingParagraphs} from './highlight-engine';
import {scanChapter,type ChapterScan,type ReaderSearchScope,type SearchRange} from './reader-matches';
export type {ReaderSearchScope} from './reader-matches';
export type ReaderSearchOrigin={chapter:number;position:number;anchor?:ReaderSearchAnchor};
export type ReaderSearchAnchor={inTitle:boolean;spansTitle:boolean;position:number;length:number;digest:string;before:string;match:string;after:string;contextUnique:boolean};
export type ReaderSearchResult={bookId:string;chapter:number;chapterUrl?:string;title:string;start:number;end:number;excerpt:string;excerptStart:number;anchor:ReaderSearchAnchor};
export type ReaderSearchProgress={results:ReaderSearchResult[];searched:number;cached:number;limited:boolean;failedRules:number};
export const readerSearchLimit=1000;
export function searchDocument(title:string,content:string) {
  const titleLength=title.length+1,paragraphs=readingParagraphs(content,titleLength);
  return {text:title+'\n'+paragraphs.map(item=>item.text).join('\n'),titleLength};
}
const digest=(text:string)=>CryptoJS.SHA256(CryptoJS.enc.Utf16.parse(text)).toString();
export function makeSearchAnchor(text:string,titleLength:number,start:number,end:number,hash?:string,contexts=new Map<string,boolean>()):ReaderSearchAnchor {
  const inTitle=start<titleLength,spansTitle=inTitle&&end>titleLength,base=inTitle?0:titleLength,limit=inTitle&&!spansTitle?titleLength:text.length,section=text.slice(base,limit);
  const before=text.slice(Math.max(base,start-32),start),match=text.slice(start,end),after=text.slice(end,Math.min(limit,end+32)),context=before+match+after,key=base+':'+limit+':'+context;
  if(!contexts.has(key))contexts.set(key,section.indexOf(context)===section.lastIndexOf(context));
  return {inTitle,spansTitle,position:start-base,length:section.length,digest:hash??digest(section),before,match,after,contextUnique:contexts.get(key)!};
}
export function captureSearchOrigin(chapter:number,position:number,text:string,titleLength:number):ReaderSearchOrigin {
  const start=Math.max(0,Math.min(position,text.length-1));
  return {chapter,position:start,anchor:makeSearchAnchor(text,titleLength,start,start+1)};
}
export function resolveSearchAnchor(anchor:ReaderSearchAnchor,text:string,titleLength:number,hideTitle=false):{start:number;end:number}|null {
  if(hideTitle&&anchor.inTitle)return null;
  const base=anchor.inTitle?0:titleLength,limit=anchor.inTitle&&!anchor.spansTitle?titleLength:text.length,section=text.slice(base,limit);
  if(!anchor.match)return null;
  if(section.length===anchor.length&&digest(section)===anchor.digest&&section.slice(anchor.position,anchor.position+anchor.match.length)===anchor.match)
    return {start:base+anchor.position,end:base+anchor.position+anchor.match.length};
  if(!anchor.contextUnique)return null;
  const context=anchor.before+anchor.match+anchor.after,first=section.indexOf(context);
  if(first<0||section.indexOf(context,first+1)>=0)return null;
  const start=base+first+anchor.before.length;return {start,end:start+anchor.match.length};
}
export function chapterSearchResults(bookId:string,chapter:number,chapterUrl:string|undefined,title:string,content:string,query:string,scope:ReaderSearchScope,origin:ReaderSearchOrigin,hideTitle:boolean,limit=readerSearchLimit):ReaderSearchResult[] {
  const doc=searchDocument(title,content);
  const ranges=scanChapter({text:doc.text,offset:hideTitle?doc.titleLength:0,query,scope,position:chapter===origin.chapter?origin.position:undefined,limit});
  return formatResults(bookId,chapter,chapterUrl,title,doc,ranges);
}
function formatResults(bookId:string,chapter:number,chapterUrl:string|undefined,title:string,{text,titleLength}:ReturnType<typeof searchDocument>,selected:SearchRange[]):ReaderSearchResult[] {
  const hashes=new Map<number,string>(),contexts=new Map<string,boolean>();
  return selected.map(({start,end})=>{
    const section=start>=titleLength?1:end>titleLength?2:0;if(!hashes.has(section))hashes.set(section,digest(section===0?text.slice(0,titleLength):section===1?text.slice(titleLength):text));
    const from=Math.max(start<titleLength?0:titleLength,start-20),to=Math.min(text.length,end+20);
    return {bookId,chapter,chapterUrl,title,start,end,excerpt:text.slice(from,to),excerptStart:start-from,anchor:makeSearchAnchor(text,titleLength,start,end,hashes.get(section),contexts)};
  });
}
async function scanRegex(worker:Worker,scan:ChapterScan,signal:AbortSignal):Promise<SearchRange[]> {
  let timer:ReturnType<typeof setTimeout>|undefined,abort:()=>void;
  try{
    return await new Promise<SearchRange[]>((resolve,reject)=>{
      abort=()=>reject(new DOMException('搜索已停止','AbortError'));
      signal.addEventListener('abort',abort,{once:true});
      timer=setTimeout(()=>reject(new Error('正则搜索超时，请简化表达式')),2000);
      worker.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data.ranges);
      worker.onerror=()=>reject(new Error('正则搜索失败，请重试'));
      worker.postMessage(scan);
    });
  }finally{
    clearTimeout(timer);
    signal.removeEventListener('abort',abort!);
  }
}
export async function searchCachedContent(book:Book,query:string,options:{scope:ReaderSearchScope;origin:ReaderSearchOrigin;replace?:boolean;regex?:boolean;prefs:Settings;rules:ReplaceRule[];signal:AbortSignal;progress?:(value:ReaderSearchProgress)=>void}):Promise<ReaderSearchProgress> {
  const {scope,origin,prefs,rules,signal}=options,searchBook=options.replace?book:{...book,useReplaceRule:false};
  const chapters=book.chapters.map((chapter,index)=>({chapter,index})).filter(({chapter,index})=>chapter.content!==undefined&&!chapter.isVolume&&(scope==='all'||(scope==='up'?index<=origin.chapter:index>=origin.chapter)));
  if(scope==='up')chapters.reverse();
  const state:ReaderSearchProgress={results:[],searched:0,cached:chapters.length,limited:false,failedRules:0};
  const check=()=>{if(signal.aborted)throw new DOMException('搜索已停止','AbortError');};
  check();if(!query.trim())return state;
  const originError='当前阅读起点与搜索正文不一致，请调整替换选项或使用全局搜索';
  if(scope!=='all'&&!chapters.some(item=>item.index===origin.chapter))throw new Error(originError);
  const worker=options.regex?new Worker(new URL('./reader-search.worker.ts',import.meta.url),{type:'module'}):null;
  try{
    for(const {chapter,index} of chapters){
      check();const processed=await processReaderContent(chapter.content!,searchBook,chapter,rules,prefs.chineseConversion,prefs.replaceEnableDefault);check();
      const title=processed.title||chapter.title,doc=searchDocument(title,processed.content),hidden=prefs.titleAlign==='hidden';
      let position=index===origin.chapter?origin.position:undefined;
      if(scope!=='all'&&index===origin.chapter&&origin.anchor){
        const range=resolveSearchAnchor(origin.anchor,doc.text,doc.titleLength,hidden);
        if(!range)throw new Error(originError);position=range.start;
      }
      const scan={text:doc.text,offset:hidden?doc.titleLength:0,query,scope,position,limit:readerSearchLimit-state.results.length};
      const ranges=worker?await scanRegex(worker,scan,signal):scanChapter(scan);
      check();
      state.results.push(...formatResults(book.id,index,chapter.url,title,doc,ranges));state.searched++;state.failedRules+=processed.failedRules.length;
      if(state.results.length>readerSearchLimit){state.results.length=readerSearchLimit;state.limited=true;}
      options.progress?.({...state,results:[...state.results]});
      if(state.limited)break;
      if(!worker)await new Promise<void>(resolve=>setTimeout(resolve,0));
    }
    check();return state;
  }finally{worker?.terminate();}
}
