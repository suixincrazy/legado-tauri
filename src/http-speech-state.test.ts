import 'fake-indexeddb/auto';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {defaultSpeechSettings,speechChunks,speechCommand,type SpeechEngine} from './read-aloud';
import {HTTP_TTS_KEY} from './http-tts-rules';
import * as storage from './storage';
import {publicHttpTtsRule} from '../scripts/http-tts-login-fixture';
import {runHttpTtsLogin,clearHttpTtsLogin} from './http-tts-login';
import {httpTtsSessionKey} from './http-tts-session';

const rule={id:121,name:'Public HTTP voice',url:'https://audio.test/speak?text={{speakText}}&rate={{speakSpeed}}',lastUpdateTime:1};
const settings={...defaultSpeechSettings,engine:'http:121'},chunks=speechChunks('甲乙\n丙丁',2,'公开章');
const audios:FakeAudio[]=[];
class FakeAudio {
  onplaying:(()=>void)|null=null;onended:(()=>void)|null=null;onerror:(()=>void)|null=null;currentTime=0;preload='';
  constructor(public src:string){audios.push(this);}
  async play(){this.onplaying?.();}pause(){}removeAttribute(){}load(){}
}
beforeEach(async()=>{
  audios.length=0;vi.stubGlobal('Audio',FakeAudio);vi.stubGlobal('SpeechSynthesisUtterance',class{constructor(public text:string){}});
  vi.stubGlobal('speechSynthesis',{cancel:vi.fn(),getVoices:()=>[],speak:vi.fn()});
  vi.stubGlobal('fetch',vi.fn(async()=>new Response('public-audio',{headers:{'content-type':'audio/wav'}})));
  vi.stubGlobal('URL',Object.assign(URL,{createObjectURL:vi.fn(()=> 'blob:public-audio'),revokeObjectURL:vi.fn()}));
  await speechCommand('stop');await storage.put('settings',HTTP_TTS_KEY,[rule]);
});
afterEach(async()=>{await speechCommand('stop');vi.unstubAllGlobals();});
const waitPlaying=async()=>vi.waitFor(async()=>expect(await speechCommand('status')).toMatchObject({state:'playing'}),{timeout:4000});
const dynamicRule=(id=1251)=>({...rule,id,jsLib:'function endpoint(text){return "https://audio.test/audio?text="+encodeURIComponent(text)}',url:'@js:source.put("lastSpeech",speakText);endpoint(speakText)'});
it('does not execute dynamic libraries on listing or selection and prepares only the playing paragraph',async()=>{
  const dynamic=dynamicRule(),prefs={...settings,engine:'http:'+dynamic.id};await storage.put('settings',HTTP_TTS_KEY,[dynamic]);
  const before=await storage.backupData();expect((await speechCommand<SpeechEngine[]>('engines')).find(row=>row.id===prefs.engine)?.unavailable).toBe('');
  await speechCommand('settings',{settings:prefs});expect(fetch).not.toHaveBeenCalled();expect({...await storage.backupData(),created:before.created}).toEqual(before);
  await speechCommand('start',{bookId:'public',chunks,settings:prefs});await waitPlaying();expect(fetch).toHaveBeenCalledTimes(1);expect(new URL(String(vi.mocked(fetch).mock.calls[0][0])).searchParams.get('text')).toBe('甲乙');
  await vi.waitFor(async()=>expect((await storage.sourceState(httpTtsSessionKey(dynamic)))['source:lastSpeech']).toEqual({value:'甲乙'}));
  audios[0].onended?.();await vi.waitFor(()=>expect(audios).toHaveLength(2));expect(new URL(String(vi.mocked(fetch).mock.calls[1][0])).searchParams.get('text')).toBe('丙丁');
});
it('cancels dynamic request preparation on pause and ignores a late script response before retry',async()=>{
  const dynamic={...dynamicRule(1252),url:'@js:java.ajax("https://audio.test/token");endpoint(speakText)'};await storage.put('settings',HTTP_TTS_KEY,[dynamic]);
  let observed:AbortSignal|undefined,finish:(r:Response)=>void=()=>{};
  vi.mocked(fetch).mockImplementationOnce((_url,init)=>{observed=init!.signal as AbortSignal;return new Promise(resolve=>finish=resolve);});
  await speechCommand('start',{bookId:'public',chunks,settings:{...settings,engine:'http:1252'}});await vi.waitFor(()=>expect(observed).toBeDefined());
  await speechCommand('pause');expect(observed?.aborted).toBe(true);finish(new Response('late'));await new Promise(r=>setTimeout(r,150));expect(audios).toHaveLength(0);
  await speechCommand('resume');await waitPlaying();expect(fetch).toHaveBeenCalledTimes(3);expect(audios).toHaveLength(1);
});
it('reexecutes dynamic code on failed audio retry and discards the failed script state',async()=>{
  const dynamic=dynamicRule(1253);await storage.put('settings',HTTP_TTS_KEY,[dynamic]);vi.mocked(fetch).mockResolvedValueOnce(new Response('fail',{status:503}));
  await speechCommand('start',{bookId:'public',chunks,settings:{...settings,engine:'http:1253'}});await vi.waitFor(async()=>expect(await speechCommand('status')).toMatchObject({state:'error',index:0}));
  expect(await storage.sourceState(httpTtsSessionKey(dynamic))).toEqual({});await speechCommand('resume');await waitPlaying();expect(fetch).toHaveBeenCalledTimes(2);
});
it('saves a successfully played short dynamic segment even when it finishes between status polls',async()=>{
  const dynamic=dynamicRule(1255);await storage.put('settings',HTTP_TTS_KEY,[dynamic]);
  class ShortAudio extends FakeAudio {async play(){this.onplaying?.();this.onended?.();}}
  vi.stubGlobal('Audio',ShortAudio);
  await speechCommand('start',{bookId:'public',chunks:[chunks[0]],settings:{...settings,engine:'http:1255'}});
  await vi.waitFor(async()=>expect(await speechCommand('status')).toMatchObject({state:'ended'}),{timeout:4000});
  await vi.waitFor(async()=>expect((await storage.sourceState(httpTtsSessionKey(dynamic)))['source:lastSpeech']).toEqual({value:'甲乙'}));
});
it('preserves paragraph wait before running the next dynamic script and cancels that wait on engine changes',async()=>{
  const dynamic={...dynamicRule(1254),pauseDuration:850};await storage.put('settings',HTTP_TTS_KEY,[dynamic]);
  await speechCommand('start',{bookId:'public',chunks,settings:{...settings,engine:'http:1254'}});await waitPlaying();audios[0].onended?.();
  expect(await speechCommand('status')).toMatchObject({state:'loading',waitingFor:'paragraph'});await speechCommand('pause');await new Promise(r=>setTimeout(r,900));expect(fetch).toHaveBeenCalledTimes(1);
  await speechCommand('resume');await speechCommand('settings',{settings:{...settings,engine:''}});await new Promise(r=>setTimeout(r,950));expect(fetch).toHaveBeenCalledTimes(1);
});
it('freezes a paragraph gap on pause and omits gaps between fragments or chapters',async()=>{
  const timed={...rule,id:1241,pauseDuration:850},prefs={...settings,engine:'http:1241'};
  await storage.put('settings',HTTP_TTS_KEY,[timed]);
  const text=speechChunks('甲'.repeat(1502)+'\n乙',2,'公开章');
  await speechCommand('start',{bookId:'public',chunks:[...text,...speechChunks('丙',3,'三')],settings:prefs,timer:{minutes:1}});await waitPlaying();
  audios[0].onended?.();await waitPlaying();expect(fetch).toHaveBeenCalledTimes(2);
  audios[1].onended?.();expect(await speechCommand('status')).toMatchObject({state:'loading',waitingFor:'paragraph',index:2});
  await speechCommand('pause');await speechCommand('pause');await new Promise(r=>setTimeout(r,900));expect(fetch).toHaveBeenCalledTimes(2);
  await speechCommand('resume');expect(await speechCommand('status')).toMatchObject({waitingFor:'paragraph'});expect((await speechCommand('status')).remaining).toBeGreaterThan(0);
  await vi.waitFor(()=>expect(audios.length).toBe(3),{timeout:1500});audios[2].onended?.();await waitPlaying();expect(await speechCommand('status')).toMatchObject({chapter:3,index:3});
  audios[3].onended?.();expect(await speechCommand('status')).toMatchObject({state:'ended',waitingFor:''});
});
it('charges failed requests, preserves the window across restarts, and gives another rule its own window',async()=>{
  const first={...rule,id:1242,concurrentRate:'2/1600'},other={...first,id:1243};
  await storage.put('settings',HTTP_TTS_KEY,[first,other]);
  const start=(id:number)=>speechCommand('start',{bookId:'public',chunks,settings:{...settings,engine:'http:'+id}});
  vi.mocked(fetch).mockResolvedValueOnce(new Response('',{status:503}));await start(first.id);await vi.waitFor(async()=>expect(await speechCommand('status')).toMatchObject({state:'error',index:0}));
  await speechCommand('resume');await waitPlaying();await start(first.id);expect(await speechCommand('status')).toMatchObject({waitingFor:'rate'});expect(fetch).toHaveBeenCalledTimes(2);
  await start(other.id);await waitPlaying();expect(fetch).toHaveBeenCalledTimes(3);
  await new Promise(r=>setTimeout(r,1650));expect(fetch).toHaveBeenCalledTimes(3);
});
it('lists and selects rules without network or writes, then plays paragraphs and pauses in-place',async()=>{
  const before=await storage.backupData();expect((await speechCommand<SpeechEngine[]>('engines')).find(row=>row.id===settings.engine)?.unavailable).toBe('');
  await speechCommand('settings',{settings});expect(fetch).not.toHaveBeenCalled();expect({...await storage.backupData(),created:before.created}).toEqual(before);
  await speechCommand('start',{bookId:'public',chunks,settings});await waitPlaying();audios[0].currentTime=.5;
  await speechCommand('pause');expect(await speechCommand('status')).toMatchObject({state:'paused',index:0,position:0,audioSeconds:.5});
  await speechCommand('resume');await waitPlaying();expect(fetch).toHaveBeenCalledTimes(1);
  audios[0].onended?.();await waitPlaying();expect(await speechCommand('status')).toMatchObject({index:1,chapter:2,position:3});expect(fetch).toHaveBeenCalledTimes(2);
  audios[1].onended?.();expect(await speechCommand('status')).toMatchObject({state:'ended'});
});
it('cancels in-flight loading and ignores a late response before a clean retry',async()=>{
  let finish:(value:Response)=>void=()=>{};let signal:AbortSignal|undefined;
  vi.mocked(fetch).mockImplementationOnce((_url,init)=>{signal=init!.signal as AbortSignal;return new Promise(resolve=>finish=resolve);});
  await speechCommand('start',{bookId:'public',chunks,settings});expect(await speechCommand('status')).toMatchObject({state:'loading'});
  await speechCommand('pause');expect(signal?.aborted).toBe(true);finish(new Response('late',{headers:{'content-type':'audio/wav'}}));await new Promise(resolve=>setTimeout(resolve,0));expect(audios).toHaveLength(0);
  await speechCommand('resume');await waitPlaying();expect(audios).toHaveLength(1);
});
it('pauses engine changes without another synthesis and preserves system playback',async()=>{
  await speechCommand('start',{bookId:'public',chunks,settings});await waitPlaying();await speechCommand('settings',{settings:{...settings,engine:''}});
  expect(await speechCommand('status')).toMatchObject({state:'paused'});expect(speechSynthesis.speak).not.toHaveBeenCalled();
  await speechCommand('resume');expect(speechSynthesis.speak).toHaveBeenCalledTimes(1);expect(fetch).toHaveBeenCalledTimes(1);
});
it('cancels an active rule changed in storage and rejects resuming the old queue',async()=>{
  await speechCommand('start',{bookId:'public',chunks,settings});await waitPlaying();await storage.removeHttpTtsRule(rule.id);
  await vi.waitFor(async()=>expect(await speechCommand('status')).toMatchObject({state:'error',error:expect.stringContaining('规则已变化')}));
  await expect(speechCommand('resume')).rejects.toThrow('规则已变化');expect(fetch).toHaveBeenCalledTimes(1);
  await storage.put('settings',HTTP_TTS_KEY,[rule]);await speechCommand('settings',{settings});expect(fetch).toHaveBeenCalledTimes(1);await speechCommand('resume');await waitPlaying();expect(fetch).toHaveBeenCalledTimes(2);
});
it('keeps HTTP errors on the current paragraph and retries it explicitly',async()=>{
  vi.mocked(fetch).mockResolvedValueOnce(new Response('failed',{status:503,headers:{'content-type':'text/plain'}}));
  await speechCommand('start',{bookId:'public',chunks,settings});await vi.waitFor(async()=>expect(await speechCommand('status')).toMatchObject({state:'error',index:0}));
  await speechCommand('resume');await waitPlaying();expect(await speechCommand('status')).toMatchObject({index:0});
});
const pending=(chapter:number)=>({text:'',chapter,start:0,end:0,title:`Chapter ${chapter}`,pending:true});
it('loads a missing chapter at its boundary, keeps the minute timer and skips volume gaps backwards',async()=>{
  const loader=vi.fn(async(chapter:number)=>speechChunks('正文甲\n正文乙',chapter,'Next'));
  await speechCommand('start',{bookId:'public',chunks:[chunks[0],pending(4)],chapterLoader:loader,settings,timer:{minutes:5}});await waitPlaying();expect(loader).not.toHaveBeenCalled();
  audios[0].onended?.();await vi.waitFor(async()=>expect(await speechCommand('status')).toMatchObject({state:'playing',chapter:4,loadingChapter:false}));
  expect(loader).toHaveBeenCalledTimes(1);expect((await speechCommand('status')).remaining).toBeGreaterThan(290);
  await speechCommand('skip',{direction:-1,chapter:true});await waitPlaying();expect((await speechCommand('status')).chapter).toBe(2);
  await speechCommand('skip',{direction:1,chapter:true});await waitPlaying();expect((await speechCommand('status')).chapter).toBe(4);expect(loader).toHaveBeenCalledTimes(1);
});
it('pauses before a chapter-count boundary without fetching, then resumes explicitly',async()=>{
  const loader=vi.fn(async()=>speechChunks('Next',3,'Next'));
  await speechCommand('start',{bookId:'public',chunks:[chunks[0],pending(3)],chapterLoader:loader,settings,timer:{chapters:1}});await waitPlaying();audios[0].onended?.();
  expect(await speechCommand('status')).toMatchObject({state:'paused',chapter:3});await new Promise(resolve=>setTimeout(resolve,250));expect(loader).not.toHaveBeenCalled();
  await speechCommand('resume');await vi.waitFor(()=>expect(loader).toHaveBeenCalledTimes(1));await waitPlaying();
});
it('counts readable chapters rather than volume rows for a multi-chapter timer',async()=>{
  const loader=vi.fn(async(chapter:number)=>speechChunks('Next',chapter,'Next'));
  await speechCommand('start',{bookId:'public',chunks:[chunks[0],pending(4),pending(7)],chapterLoader:loader,settings,timer:{chapters:2}});await waitPlaying();audios[0].onended?.();
  await vi.waitFor(async()=>expect(await speechCommand('status')).toMatchObject({state:'playing',chapter:4}));audios[1].onended?.();
  expect(await speechCommand('status')).toMatchObject({state:'paused',chapter:7});expect(loader).toHaveBeenCalledTimes(1);
});
it('retries the failed chapter and cancels a pending chapter on pause without late audio',async()=>{
  let finish:(value:ReturnType<typeof speechChunks>)=>void=()=>{},signal:AbortSignal|undefined;
  const loader=vi.fn().mockRejectedValueOnce(new Error('正文 HTTP 503')).mockImplementationOnce((_chapter:number,abort:AbortSignal)=>{signal=abort;return new Promise(resolve=>finish=resolve);}).mockResolvedValue(speechChunks('Retry',3,'Next'));
  await speechCommand('start',{bookId:'public',chunks:[pending(3)],chapterLoader:loader,settings});
  await vi.waitFor(async()=>expect(await speechCommand('status')).toMatchObject({state:'error',chapter:3,error:'正文 HTTP 503'}));expect(fetch).not.toHaveBeenCalled();
  await speechCommand('resume');await vi.waitFor(()=>expect(loader).toHaveBeenCalledTimes(2));await speechCommand('pause');expect(signal?.aborted).toBe(true);
  finish(speechChunks('Late',3,'Next'));await new Promise(resolve=>setTimeout(resolve,20));expect(fetch).not.toHaveBeenCalled();
  await speechCommand('resume');await waitPlaying();expect(loader).toHaveBeenCalledTimes(3);expect(fetch).toHaveBeenCalledTimes(1);
});
it('rejects a pending chapter from the replaced book and cancels on restore',async()=>{
  let signal:AbortSignal|undefined,finish:(value:ReturnType<typeof speechChunks>)=>void=()=>{};
  const loader=vi.fn((_chapter:number,abort:AbortSignal)=>{signal=abort;return new Promise<ReturnType<typeof speechChunks>>(resolve=>finish=resolve);});
  await speechCommand('start',{bookId:'old',chunks:[pending(3)],chapterLoader:loader,settings});await vi.waitFor(()=>expect(loader).toHaveBeenCalled());
  await speechCommand('start',{bookId:'new',chunks,settings});expect(signal?.aborted).toBe(true);finish(speechChunks('Late',3,'Next'));await waitPlaying();expect(await speechCommand('status')).toMatchObject({bookId:'new',chapter:2});
  window.dispatchEvent(new Event('legado-data-restore'));expect((await speechCommand('status')).state).toBe('idle');
});
it('refreshes login and selected voice without synthesis until explicit playback',async()=>{
  const rule=publicHttpTtsRule('https://audio.test'),prefs={...settings,engine:'http:122',httpSelections:{'http:122':{speaker:'public-female',emotion:'happy'}}};
  await storage.put('settings',HTTP_TTS_KEY,[rule]);await storage.saveSourceState(httpTtsSessionKey(rule),{'source:loginHeader':{value:'{"Authorization":"Bearer first"}'}});
  await speechCommand('settings',{settings:prefs});expect(fetch).not.toHaveBeenCalled();await speechCommand('start',{bookId:'public',chunks,settings:prefs});await waitPlaying();
  expect(vi.mocked(fetch).mock.calls.at(-1)![1]?.headers).toMatchObject({authorization:'Bearer first'});expect(new URL(String(vi.mocked(fetch).mock.calls.at(-1)![0])).searchParams.get('voice')).toBe('public-female');
  vi.mocked(fetch).mockResolvedValueOnce(new Response('{"token":"new"}',{headers:{'content-type':'application/json'}}));await runHttpTtsLogin(rule.id,{user:'new'});
  await vi.waitFor(async()=>expect(await speechCommand('status')).toMatchObject({state:'error'}));const count=vi.mocked(fetch).mock.calls.length;
  await speechCommand('settings',{settings:prefs});expect(fetch).toHaveBeenCalledTimes(count);await speechCommand('resume');await waitPlaying();expect(vi.mocked(fetch).mock.calls.at(-1)![1]?.headers).toMatchObject({authorization:'Bearer new'});
  await clearHttpTtsLogin(rule.id);await vi.waitFor(async()=>expect(await speechCommand('status')).toMatchObject({state:'error'}));await expect(speechCommand('resume')).rejects.toThrow('变化');
});
