import {afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,newBook} from './model';
import {newReplaceRule,replaceText} from './replacement-engine';
import {resegmentContent} from './resegment';
import {captureSearchOrigin,chapterSearchResults,makeSearchAnchor,readerSearchLimit,resolveSearchAnchor,searchCachedContent,searchDocument,type ReaderSearchScope} from './reader-search';
import {processReaderContent} from './reader-content';
import {scanChapter,type ChapterScan} from './reader-matches';

afterEach(()=>vi.unstubAllGlobals());
const origin={chapter:0,position:0};
const results=(title:string,body:string,query:string,scope:ReaderSearchScope='all',position=0,hidden=false,limit=1000)=>chapterSearchResults('public-book',0,undefined,title,body,query,scope,{chapter:0,position},hidden,limit);
class RuleWorker{onmessage?:(event:{data:unknown})=>void;postMessage(data:any){queueMicrotask(()=>this.onmessage?.({data:data.rule?{text:replaceText(data.text,data.rule)}:{text:resegmentContent(data.content,data.title)}}));}terminate(){}}
it('finds every case-sensitive non-overlapping literal occurrence using UTF-16 offsets and trimmed reader paragraphs',()=>{
  const doc=searchDocument('章😀','  😀猫 CAT 猫cat猫  \n\n下一猫段  ');
  const hits=results('章😀','  😀猫 CAT 猫cat猫  \n\n下一猫段  ','猫');
  expect(hits).toHaveLength(4);expect(hits.map(hit=>hit.start)).toEqual([6,12,16,20]);
  expect(hits.every(hit=>doc.text.slice(hit.start,hit.end)==='猫')).toBe(true);
  expect(results('Title','cat Cat CAT','cat')).toHaveLength(1);
  expect(results('Title','a.b axb a.b','a.b')).toHaveLength(2);
  expect(results('Title','aaa','aa')).toHaveLength(1);expect(results('Title','Text','   ')).toEqual([]);
});
it('includes directional boundaries and returns the nearest upward results when limited',()=>{
  const all=results('Title','word word word','word');
  expect(results('Title','word word word','word','down',all[1].start).map(hit=>hit.start)).toEqual(all.slice(1).map(hit=>hit.start));
  expect(results('Title','word word word','word','up',all[1].start).map(hit=>hit.start)).toEqual(all.slice(0,2).reverse().map(hit=>hit.start));
  const long=results('Title','x '.repeat(2000),'x','up',10000,false,2);
  expect(long).toHaveLength(3);expect(long.map(hit=>hit.start)).toEqual([4004,4002,4000]);
});
it('does not return hidden title hits and resolves visible title and title/body-spanning hits',()=>{
  expect(results('Needle','Body','Needle','all',0,true)).toEqual([]);
  const title=results('Needle','Body','Needle')[0],doc=searchDocument('Needle','Body');
  expect(resolveSearchAnchor(title.anchor,doc.text,doc.titleLength)).toEqual({start:0,end:6});
  expect(resolveSearchAnchor(title.anchor,doc.text,doc.titleLength,true)).toBeNull();
  const cross=results('Needle','Body','le\nBo')[0];
  expect(resolveSearchAnchor(cross.anchor,doc.text,doc.titleLength)).toEqual({start:4,end:9});
});
it('keeps repeated-text ordinals with a body fingerprint and ignores title length changes',()=>{
  const body=('same text '.repeat(200)).trim(),doc=searchDocument('Title',body),hit=results('Title',body,'text')[88];
  const next=searchDocument('A much longer title',body);
  expect(resolveSearchAnchor(hit.anchor,doc.text,doc.titleLength)).toEqual({start:hit.start,end:hit.end});
  expect(resolveSearchAnchor(hit.anchor,next.text,next.titleLength)).toEqual({start:hit.start+next.titleLength-doc.titleLength,end:hit.end+next.titleLength-doc.titleLength});
});
it('relocates by unique neighboring text and rejects missing or ambiguous changed content',()=>{
  const doc=searchDocument('Title','unique before needle unique after'),hit=results('Title','unique before needle unique after','needle')[0];
  const shifted=searchDocument('Title','An inserted paragraph.\nunique before needle unique after');
  expect(resolveSearchAnchor(hit.anchor,shifted.text,shifted.titleLength)?.start).toBe(shifted.text.indexOf('needle'));
  const ambiguous=searchDocument('Title','unique before needle unique after\nunique before needle unique after');
  expect(resolveSearchAnchor(hit.anchor,ambiguous.text,ambiguous.titleLength)).toBeNull();
  expect(resolveSearchAnchor(hit.anchor,doc.text.replace('needle','removed'),doc.titleLength)).toBeNull();
});
it('uses the current conversion and purification pipeline for every cached chapter and skips unavailable content',async()=>{
  vi.stubGlobal('Worker',RuleWorker);
  const chapters=[{title:'第一章',content:'第一章\n閱讀文字 阅读文字'},{title:'第二章',content:'閱讀文字'},{title:'未缓存'},{title:'分卷',content:'閱讀文字',isVolume:true}];
  const book=newBook('公开','txt',chapters),rule={...newReplaceRule(),id:1,pattern:'阅读',replacement:'读书',isRegex:false};
  const options={scope:'all' as const,origin,replace:true,prefs:{...DEFAULT_SETTINGS,chineseConversion:'simple' as const},rules:[rule],signal:new AbortController().signal};
  const result=await searchCachedContent(book,'读书',options);
  expect(result.cached).toBe(2);expect(result.searched).toBe(2);expect(result.results.map(hit=>hit.chapter)).toEqual([0,0,1]);
  expect(result.results[0].start).toBe(4);expect(result.failedRules).toBe(0);
  expect((await searchCachedContent({...book,useReplaceRule:false},'读书',options)).results).toEqual([]);
});
it('walks upward chapters in reverse and filters only the current chapter by the reader origin',async()=>{
  const book=newBook('Public','txt',[{title:'A',content:'hit hit'},{title:'B',content:'hit hit'},{title:'C',content:'hit hit'}]);
  const base={origin:{chapter:1,position:6},prefs:DEFAULT_SETTINGS,rules:[],signal:new AbortController().signal};
  const upward=await searchCachedContent(book,'hit',{...base,scope:'up'});
  expect(upward.results.map(hit=>[hit.chapter,hit.start])).toEqual([[1,6],[1,2],[0,6],[0,2]]);
  const downward=await searchCachedContent(book,'hit',{...base,scope:'down'});
  expect(downward.results.map(hit=>[hit.chapter,hit.start])).toEqual([[1,6],[2,2],[2,6]]);
});
it('stops between chapters, rejects an already cancelled run and limits retained results explicitly',async()=>{
  const controller=new AbortController(),book=newBook('Public','txt',[{title:'A',content:'hit'},{title:'B',content:'hit'}]),seen:number[]=[];
  const options={scope:'all' as const,origin,prefs:DEFAULT_SETTINGS,rules:[],signal:controller.signal,progress:(value:any)=>{seen.push(value.searched);controller.abort();}};
  await expect(searchCachedContent(book,'hit',options)).rejects.toMatchObject({name:'AbortError'});expect(seen).toEqual([1]);
  await expect(searchCachedContent(book,'hit',options)).rejects.toMatchObject({name:'AbortError'});expect(seen).toEqual([1]);
  const many=await searchCachedContent(newBook('Public','txt',[{title:'A',content:'hit '.repeat(2000)}]),'hit',{...options,progress:undefined,signal:new AbortController().signal});
  expect(many.results).toHaveLength(readerSearchLimit);expect(many.limited).toBe(true);
});
it('stores bounded context per match instead of retaining the whole chapter',()=>{
  const text='x'.repeat(20000)+'needle'+'y'.repeat(20000),start=20000,anchor=makeSearchAnchor(text,0,start,start+6);
  expect(anchor.before).toHaveLength(32);expect(anchor.after).toHaveLength(32);expect(anchor.match).toBe('needle');expect(JSON.stringify(anchor).length).toBeLessThan(300);
});
it('defaults replacement off and applies it only when enabled for both search and the book',async()=>{
  vi.stubGlobal('Worker',RuleWorker);
  const book=newBook('Public','txt',[{title:'Raw chapter',content:'閱讀 Raw token Raw'}]),before=structuredClone(book);
  const rule={...newReplaceRule(),pattern:'Raw',replacement:'Clean',isRegex:false,scopeTitle:true,scope:'Public'};
  const options={scope:'all' as const,origin,prefs:{...DEFAULT_SETTINGS,chineseConversion:'simple' as const},rules:[rule],signal:new AbortController().signal};
  const raw=await searchCachedContent(book,'Raw',options);
  expect(raw.results).toHaveLength(3);expect(raw.results.every(hit=>hit.title==='Raw chapter')).toBe(true);
  expect((await searchCachedContent(book,'Clean',options)).results).toEqual([]);
  const clean=await searchCachedContent(book,'Clean',{...options,replace:true});expect(clean.results).toHaveLength(3);expect(clean.results.every(hit=>hit.title==='Clean chapter')).toBe(true);
  expect((await searchCachedContent(book,'阅读',options)).results).toHaveLength(1);
  expect((await searchCachedContent({...book,useReplaceRule:false},'Clean',{...options,replace:true})).results).toEqual([]);
  expect((await searchCachedContent(book,'Clean',{...options,replace:true,rules:[{...rule,excludeScope:'Public'}]})).results).toEqual([]);
  expect(book).toEqual(before);
});
it('maps directional origins across length-changing replacements before filtering current-chapter results',async()=>{
  vi.stubGlobal('Worker',RuleWorker);
  const raw='Ad '+'x'.repeat(90)+'\nUnique anchor 😀Needle first\nLater Needle second',book=newBook('Public','txt',[{title:'Title',content:raw}]);
  const rule={...newReplaceRule(),pattern:'Ad',replacement:'A much longer introductory paragraph',isRegex:false};
  const rendered=await processReaderContent(raw,book,book.chapters[0],[rule],'none'),doc=searchDocument(rendered.title,rendered.content);
  const start=doc.text.indexOf('Needle'),anchor=captureSearchOrigin(0,start,doc.text,doc.titleLength);
  const options={scope:'down' as const,origin:anchor,prefs:DEFAULT_SETTINGS,rules:[rule],signal:new AbortController().signal};
  const unprocessed=searchDocument('Title',raw),down=await searchCachedContent(book,'Needle',options);
  expect(down.results.map(hit=>hit.start)).toEqual([unprocessed.text.indexOf('Needle'),unprocessed.text.lastIndexOf('Needle')]);
  expect((await searchCachedContent(book,'Needle',{...options,scope:'up'})).results.map(hit=>hit.start)).toEqual([unprocessed.text.indexOf('Needle')]);
  expect((await searchCachedContent(book,'Needle',{...options,replace:true})).results[0].start).toBe(start);
});
it('rejects transformed or missing directional origins instead of applying a stale offset to another chapter',async()=>{
  vi.stubGlobal('Worker',RuleWorker);
  const book=newBook('Public','txt',[{title:'Title',content:'Raw source paragraph'}]),doc=searchDocument('Title','Clean source paragraph');
  const options={scope:'up' as const,origin:captureSearchOrigin(0,6,doc.text,doc.titleLength),prefs:DEFAULT_SETTINGS,rules:[],signal:new AbortController().signal,progress:vi.fn()};
  await expect(searchCachedContent(book,'Raw',options)).rejects.toThrow('当前阅读起点');expect(options.progress).not.toHaveBeenCalled();
  await expect(searchCachedContent({...book,chapters:[{title:'Missing'}]},'Raw',options)).rejects.toThrow('当前阅读起点');
  expect((await searchCachedContent(book,'Raw',{...options,scope:'all'})).results).toHaveLength(1);
});
it('never maps a duplicated source context onto its only surviving copy after content changes',()=>{
  const body=('a'.repeat(40)+'Needle'+'b'.repeat(40)+'\n').repeat(3).trim(),doc=searchDocument('Title',body),hit=results('Title',body,'Needle')[1];
  expect(hit.anchor.contextUnique).toBe(false);
  expect(resolveSearchAnchor(hit.anchor,doc.text,doc.titleLength)?.start).toBe(hit.start);
  const single=searchDocument('Title','a'.repeat(40)+'Needle'+'b'.repeat(40));
  expect(resolveSearchAnchor(hit.anchor,single.text,single.titleLength)).toBeNull();
});

class SearchWorker extends RuleWorker {
  override postMessage(data:ChapterScan){
    if(!('query' in data))return super.postMessage(data);
    queueMicrotask(()=>this.onmessage?.({data:{ranges:scanChapter(data,true)}}));
  }
}
const regexOptions={scope:'all' as const,origin,prefs:DEFAULT_SETTINGS,rules:[],signal:new AbortController().signal,regex:true};
it('anchors variable-length Unicode matches, skips zero-width hits and respects title visibility',async()=>{
  vi.stubGlobal('Worker',SearchWorker);
  const book=newBook('Public','txt',[{title:'A1',content:'😀A23 a456 A7'}]);
  const search=(query:string,hidden=false)=>searchCachedContent(book,query,{...regexOptions,prefs:{...DEFAULT_SETTINGS,titleAlign:hidden?'hidden':'left'}});
  const found=await search('(?=😀)|A[0-9]+|$');
  expect(found.results.map(h=>[h.start,h.end,h.anchor.match])).toEqual([[0,2,'A1'],[5,8,'A23'],[14,16,'A7']]);
  const cross=(await search('1\\n.A\\d+')).results[0];
  expect(resolveSearchAnchor(cross.anchor,'A1\n😀A23 a456 A7',3)).toEqual({start:1,end:8});
  expect((await search('^..\\d+',true)).results.map(h=>h.anchor.match)).toEqual(['😀A23']);
  expect((await search('(?=.)|$',true)).results).toEqual([]);
});
it('uses the nearest matches for upward regex scans even after ten thousand matches',async()=>{
  vi.stubGlobal('Worker',SearchWorker);
  const book=newBook('Public','txt',[{title:'A',content:'x '.repeat(12000)+'xx xxx'}]),at={chapter:0,position:24002};
  const up=await searchCachedContent(book,'x+',{...regexOptions,scope:'up',origin:at});
  expect(up.limited).toBe(true);expect(up.results).toHaveLength(readerSearchLimit);
  expect(up.results.slice(0,2).map(h=>h.start)).toEqual([24002,24000]);
  const down=await searchCachedContent(book,'x+',{...regexOptions,scope:'down',origin:at});
  expect(down.results.map(h=>h.anchor.match)).toEqual(['xx','xxx']);
});
it('matches converted, optionally replaced cached prose and skips volumes and missing chapters',async()=>{
  vi.stubGlobal('Worker',SearchWorker);
  const book=newBook('Public','txt',[{title:'卷',isVolume:true,content:'閱讀'},{title:'未缓存'},{title:'章',content:'章\n閱讀12'}]);
  const rule={...newReplaceRule(),id:1,pattern:'阅读',replacement:'读书',isRegex:false};
  const options={...regexOptions,prefs:{...DEFAULT_SETTINGS,chineseConversion:'simple' as const},rules:[rule]};
  const result=await searchCachedContent(book,'读书\\d+',{...options,replace:true});
  expect(result.searched).toBe(1);expect(result.results[0]).toMatchObject({chapter:2,start:2,end:6,anchor:{match:'读书12'}});
  expect((await searchCachedContent(book,'读书\\d+',options)).results).toEqual([]);
});
it.each(['abort','timeout'])('terminates a blocked regex worker on %s without reporting stale hits',async mode=>{
  const controller=new AbortController(),terminate=vi.fn(),progress=vi.fn();
  let dispatched!:()=>void;const sent=new Promise<void>(resolve=>{dispatched=resolve;});
  vi.stubGlobal('Worker',class {postMessage=dispatched;terminate=terminate;});
  vi.useFakeTimers();
  try{
    const pending=searchCachedContent(newBook('Public','txt',[{title:'A',content:'xyz'}]),'x+',{...regexOptions,signal:controller.signal,progress});
    await sent;
    if(mode==='abort')controller.abort();else vi.advanceTimersByTime(2000);
    await expect(pending).rejects.toThrow(mode==='abort'?'已停止':'超时');
    expect(terminate).toHaveBeenCalledOnce();expect(progress).not.toHaveBeenCalled();
  }finally{vi.useRealTimers();}
});
