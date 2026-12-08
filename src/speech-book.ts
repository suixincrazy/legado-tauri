import type {Book} from './model';
import * as storage from './storage';
import {loadChapter} from './sources';
import {processReaderContent} from './reader-content';
import {readingParagraphs} from './highlight-engine';
import {toLegacyPosition} from './legacy-position';
import type {ReplaceRule} from './replacement';
import {speechChunks,type SpeechChunk,type SpeechChapterLoader,type SpeechPositionWriter} from './read-aloud';
import {speechBookIdentity} from './speech-book-model';
import {sourceSnapshot} from './source-check-model';
import {checkSourceCancelled} from './source-trace';
import {speechSourceSession} from './speech-source-session';

export async function speechBookQueue(book:Book,currentText:string,start:number){
  const baseline=JSON.parse(JSON.stringify(book)) as Book,identity=speechBookIdentity(baseline);
  const source=baseline.sourceUrl?await storage.get<import('./model').Source>('sources',baseline.sourceUrl):undefined;
  const target=source?(await storage.sourceCheckTargets([source]))[0]:undefined;
  const chunks:SpeechChunk[]=baseline.chapters.flatMap((chapter,index)=>chapter.isVolume?[]:index===baseline.chapter?speechChunks(currentText,index,chapter.title,start):[{text:'',chapter:index,start:0,end:0,title:chapter.title,pending:true}]);
  const startIndex=chunks.findIndex(chunk=>chunk.chapter>=baseline.chapter);
  const documents=new Map<number,{title:string;body:string}>([[baseline.chapter,{title:currentText.split('\n')[0],body:currentText.slice(currentText.indexOf('\n')+1)}]]);
  const load:SpeechChapterLoader=async(index,signal,check)=>{
    checkSourceCancelled(signal);await check();
    const current=await storage.get<Book>('books',baseline.id),chapter=current?.chapters[index];
    if(!current||!chapter||speechBookIdentity(current)!==identity)throw new Error('书籍或目录已变化，请重新开始朗读');
    if(target){
      const [latest]=await storage.sourceCheckTargets([target.source]);
      if(!latest||latest.revision!==target.revision||sourceSnapshot(latest.source)!==sourceSnapshot(target.source))throw new Error('书源已变化，请重新开始朗读');
    }
    const original=target?await storage.sourceState(target.source.bookSourceUrl):{},session=target?speechSourceSession(target.source,original,signal):undefined;
    let text=chapter.content;
    if(text===undefined){
      if(!target||!session)throw new Error('该章节尚未缓存，请恢复对应书源后重新开始朗读');
      const working=JSON.parse(JSON.stringify({...current,chapter:index})) as Book;
      text=await loadChapter(working.chapters[index],target.source,working,{signal,...session});
    }
    checkSourceCancelled(signal);await check();
    const prefs=await storage.settings(),rules=await storage.preference<ReplaceRule[]>('replaceRules',[]);
    const processed=await processReaderContent(text,{...current,chapter:index},chapter,rules,prefs.chineseConversion,prefs.replaceEnableDefault);
    checkSourceCancelled(signal);await check();
    if(processed.failedRules.length)throw new Error('正文净化规则执行失败，请修正规则后重试');
    const title=processed.title||chapter.title,body=title+'\n'+readingParagraphs(processed.content,title.length+1).map(row=>row.text).join('\n');
    const next=speechChunks(body,index,title);
    if(!processed.content.trim()||!next.length)throw new Error('该章节没有可朗读的正文');
    const saved=await storage.commitSpeechChapter(current,index,text,target,original,session?.session.state||original,signal);
    documents.set(index,{title,body:processed.content});
    window.dispatchEvent(new CustomEvent('legado-speech-chapter',{detail:{book:saved}}));
    await check();return next;
  };
  const onPosition:SpeechPositionWriter=async(state,valid)=>{
    const doc=documents.get(state.chapter);if(!doc)return;
    const prefs=await storage.settings(),paragraphs=readingParagraphs(doc.body,doc.title.length+1),position=toLegacyPosition(state.position,doc.title,paragraphs,prefs.textIndent,prefs.titleAlign!=='hidden');
    if(!valid())return;
    const saved=await storage.saveSpeechPosition(baseline,state.chapter,{position,indent:prefs.textIndent,titleVisible:prefs.titleAlign!=='hidden'},valid);
    if(!valid())return;
    window.dispatchEvent(new CustomEvent('legado-speech-position',{detail:{book:saved,position:state.position}}));
  };
  return {chunks,startIndex:Math.max(0,startIndex),chapterLoader:load,onPosition};
}
