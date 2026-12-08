import 'fake-indexeddb/auto';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import * as storage from './storage';
import {newBook,type Book,type Source} from './model';
import {speechBookQueue} from './speech-book';
import {newReplaceRule,replaceText} from './replacement-engine';
import {resegmentContent} from './resegment';
const source:Source={bookSourceUrl:'https://speech.test',bookSourceName:'Public',mainJs:"function getContent(chapter){cache.put('loaded','temporary');return java.ajax(chapter.url);}"};
beforeEach(async()=>{
  for(const row of await storage.all<Book>('books'))await storage.remove('books',row.id);await storage.remove('sourceState',source.bookSourceUrl);await storage.put('sources',source.bookSourceUrl,source);
  await storage.put('settings','reader',{chineseConversion:'simple',replaceEnableDefault:true});await storage.put('settings','replaceRules',[]);
  class ContentWorker {onmessage?: (event:{data:unknown})=>void;postMessage(data:any){queueMicrotask(()=>this.onmessage?.({data:{text:data.rule?replaceText(data.text,data.rule):resegmentContent(data.content,data.title,()=>1)}}));}terminate(){}}
  vi.stubGlobal('Worker',ContentWorker);
  vi.stubGlobal('fetch',vi.fn(async()=>new Response('下一章\n我來到\n窗前。',{headers:{'content-type':'text/plain'}})));
});
afterEach(()=>vi.unstubAllGlobals());
async function queue(){const book={...newBook('Public','online',[{title:'开始',content:'缓存'},{title:'下一章',url:'https://speech.test/chapter'}]),url:'https://speech.test/book',sourceUrl:source.bookSourceUrl,reSegment:true};await storage.saveBook(book);return {book,...await speechBookQueue(book,'开始\n缓存',0)};}
it('loads raw content with isolated state, then removes its duplicate title, resegments, converts and replaces',async()=>{
  class Worker {onmessage?: (event:{data:unknown})=>void;postMessage(data:any){queueMicrotask(()=>this.onmessage?.({data:{text:data.rule?replaceText(data.text,data.rule):resegmentContent(data.content,data.title,()=>1)}}));}terminate(){}}
  vi.stubGlobal('Worker',Worker);await storage.put('settings','replaceRules',[{...newReplaceRule(),pattern:'我来到窗前',replacement:'净化正文',isRegex:false}]);
  const task=await queue();expect(fetch).not.toHaveBeenCalled();expect(task.chunks.at(-1)?.pending).toBe(true);
  const chunks=await task.chapterLoader(1,new AbortController().signal,async()=>{});expect(chunks.map(row=>row.text)).toEqual(['下一章','净化正文。']);
  expect((await storage.get<Book>('books',task.book.id))?.chapters[1].content).toBe('下一章\n我來到\n窗前。');
  expect(await storage.sourceState(source.bookSourceUrl)).toMatchObject({'cache:loaded':{value:'temporary'}});
});
it.each(['cancel','login','source'])('rejects a late %s response and leaves script state and content uncommitted',async kind=>{
  const task=await queue(),controller=new AbortController();let respond:(value:Response)=>void=()=>{},signal:AbortSignal|undefined;
  vi.mocked(fetch).mockImplementation((_url,init)=>{signal=init!.signal as AbortSignal;return new Promise(resolve=>respond=resolve);});
  const running=task.chapterLoader(1,controller.signal,async()=>{}),outcome=running.catch(error=>error);
  await vi.waitFor(()=>expect(fetch).toHaveBeenCalled());
  if(kind==='cancel')controller.abort();
  if(kind==='login')await storage.saveSourceState(source.bookSourceUrl,{'source:loginHeader':{value:'new'}});
  if(kind==='source'){await storage.remove('sources',source.bookSourceUrl);await storage.put('sources',source.bookSourceUrl,source);}
  respond(new Response('正文'));if(kind==='cancel')expect(signal?.aborted).toBe(true);
  const error=await outcome;expect(String(error)).toContain(kind==='cancel'?'停止':kind==='login'?'登录或脚本状态已变化':'书源已变化');expect((await storage.get<Book>('books',task.book.id))?.chapters[1].content).toBeUndefined();expect((await storage.sourceState(source.bookSourceUrl))['cache:loaded']).toBeUndefined();
});
