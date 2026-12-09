import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Book } from './model';
import {HTTP_TTS_KEY,type HttpTtsRule} from './http-tts-rules';
import {dynamicHttpSpeech,httpSpeechMetadata,httpSpeechEngine,httpSpeechRequest,httpSpeechSnapshot,isHttpSpeechEngine,type SpeechAudioRequest} from './http-read-aloud';
import {HttpSpeechPlayer} from './http-speech-player';
import {httpTtsCatalog,type HttpTtsChoice,type HttpTtsSelection} from './http-tts-catalog';
import type {SpeechAudioResponse} from './http-speech-response';

export type SpeechChunk = { text:string; chapter:number; start:number; end:number; title:string; pending?:boolean };
export type SpeechSettings = { engine:string; rate:number; followSystem:boolean; timer:number; readAloudStart:'page'|'sentence'; ignoreAudioFocus:boolean; readAloudWakeLock:boolean; mediaButtonPerNext:boolean; httpSelections?:Record<string,HttpTtsSelection> };
export type SpeechState = { state:'idle'|'loading'|'playing'|'paused'|'ended'|'error'; bookId:string; index:number; position:number; total:number; chapter:number; error:string; remaining:number; chapterStop:number; audioSeconds?:number; queueId?:string; chapterToken?:number; playedRequest?:string; loadingChapter?:boolean; loadingRequest?:boolean; audioResponse?:SpeechAudioResponse; waitingFor?:'paragraph'|'rate'|'' };
export type SpeechChapterLoader=(chapter:number,signal:AbortSignal,check:()=>Promise<void>)=>Promise<SpeechChunk[]>;
export type SpeechPositionWriter=(state:SpeechState,valid:()=>boolean)=>Promise<void>;
export type SpeechEngine = { id:string; name:string; language?:string; unavailable?:string; ruleId?:number; login?:boolean; speakers?:HttpTtsChoice[]; emotions?:HttpTtsChoice[] };
export const defaultSpeechSettings:SpeechSettings = {engine:'',rate:1,followSystem:true,timer:0,readAloudStart:'sentence',ignoreAudioFocus:false,readAloudWakeLock:false,mediaButtonPerNext:false};
export const idleSpeechState:SpeechState = {state:'idle',bookId:'',index:0,position:0,total:0,chapter:0,error:'',remaining:0,chapterStop:0};

export function speechChunks(text:string,chapter:number,title:string,start=0,end=text.length):SpeechChunk[] {
  const chunks:SpeechChunk[]=[];
  const pattern=/[^\n]+/g;let match:RegExpExecArray|null;
  while((match=pattern.exec(text))){
    let from=Math.max(start,match.index),to=Math.min(end,match.index+match[0].length);
    while(from<to&&/\s/.test(text[from]))from++;
    while(to>from&&/\s/.test(text[to-1]))to--;
    while(from<to){
      let limit=Math.min(to,from+1500);
      if(limit<to){const part=text.slice(from,limit),punctuation=Math.max(part.lastIndexOf('。'),part.lastIndexOf('！'),part.lastIndexOf('？'),part.lastIndexOf('；'));if(punctuation>300)limit=from+punctuation+1;else if(/[\uD800-\uDBFF]/.test(text[limit-1]))limit--;}
      chunks.push({text:text.slice(from,limit),chapter,start:from,end:limit,title});from=limit;
    }
  }
  return chunks;
}
export function cachedSpeechQueue(book:Book,currentText:string,start:number,skipTitle=false):SpeechChunk[] {
  const chunks:SpeechChunk[]=[];
  for(let index=book.chapter;index<book.chapters.length;index++){
    const chapter=book.chapters[index];if(chapter.isVolume)continue;
    if(index!==book.chapter&&chapter.content===undefined)break;
    const text=index===book.chapter?currentText:chapter.title+'\n'+chapter.content!.split('\n').map(line=>line.trim()).filter(Boolean).join('\n');
    chunks.push(...speechChunks(text,index,chapter.title,index===book.chapter?Math.max(start,skipTitle?chapter.title.length+1:0):skipTitle?chapter.title.length+1:0));
  }
  return chunks;
}

export function sentenceStart(text:string,position:number):number {
  let start=Math.max(0,Math.min(position,text.length));while(start>0&&!/[。！？!?\n]/.test(text[start-1]))start--;
  while(start<position&&/[\s”’」』]/.test(text[start]))start++;return start;
}

let webState={...idleSpeechState},webQueue:SpeechChunk[]=[],webPrefs={...defaultSpeechSettings},webGeneration=0,webDeadline=0,webTimer:ReturnType<typeof setTimeout>|undefined,webStopChapter=-1;
let webRequests:SpeechAudioRequest[]=[],webQueueId='',webChapterToken=0,webPlayedRequest='';
const httpPlayer=new HttpSpeechPlayer(()=>{webState.state='playing';webPlayedRequest=`${webQueueId}:${webChapterToken}:${webState.index}`;},()=>webNext(),error=>{webState.state='error';webState.error=error;stopWebTimer();});
function webNext(){
  const next=webQueue[webState.index+1],gap=webRequests[webState.index]?.pauseAfterMs;webState.index++;webState.position=next?.start||0;
  if(webStopChapter>=0&&(!next||next.chapter>=webStopChapter)){webState.chapter=next?.chapter??webState.chapter;webState.state='paused';stopWebTimer();return;}
  webSpeak(gap);
}
function stopWebTimer(){if(webTimer)clearTimeout(webTimer);webTimer=undefined;webDeadline=0;webStopChapter=-1;webState.chapterStop=0;}
function webSpeak(gap?:number){
  webChapterToken++;
  const chunk=webQueue[webState.index];if(!chunk){webState.state='ended';stopWebTimer();return;}
  const generation=++webGeneration;globalThis.speechSynthesis?.cancel();
  if(chunk.pending){httpPlayer.stop();webState={...webState,state:'loading',chapter:chunk.chapter,position:0,error:''};return;}
  if(isHttpSpeechEngine(webPrefs.engine)){
    webState={...webState,state:'loading',chapter:chunk.chapter,position:chunk.start,error:''};
    if(!webRequests[webState.index]){webState.state='error';webState.error='HTTP 朗读请求已失效，请重新播放';return;}
    void httpPlayer.start(webRequests[webState.index],gap);return;
  }
  httpPlayer.stop();
  const position=Math.max(chunk.start,Math.min(chunk.end,webState.position));
  const utterance=new SpeechSynthesisUtterance(chunk.text.slice(position-chunk.start));
  utterance.lang='zh-CN';utterance.rate=webPrefs.followSystem?1:webPrefs.rate;
  if(webPrefs.engine)utterance.voice=speechSynthesis.getVoices().find(voice=>voice.voiceURI===webPrefs.engine)||null;
  webState={...webState,state:'playing',chapter:chunk.chapter,position,error:''};
  utterance.onboundary=event=>{if(generation===webGeneration)webState.position=position+event.charIndex;};
  utterance.onend=()=>{if(generation===webGeneration)webNext();};
  utterance.onerror=event=>{if(generation===webGeneration&&event.error!=='canceled'&&event.error!=='interrupted'){webState.state='error';webState.error='系统朗读失败：'+event.error;stopWebTimer();}};
  speechSynthesis.speak(utterance);
}
async function webCommand(action:string,args:Record<string,unknown>):Promise<SpeechState|SpeechEngine[]> {
  if(action==='status'){webState.remaining=Math.max(0,Math.ceil((webDeadline-Date.now())/1000));return {...webState,audioSeconds:httpPlayer.seconds,queueId:webQueueId,chapterToken:webChapterToken,playedRequest:webPlayedRequest,loadingChapter:!!webQueue[webState.index]?.pending,loadingRequest:httpPlayer.needsRequest,audioResponse:httpPlayer.response,waitingFor:httpPlayer.waitingFor};}
  if(action==='engines')return globalThis.speechSynthesis?.getVoices().map(voice=>({id:voice.voiceURI,name:voice.name,language:voice.lang}))||[];
  if(action==='start'){
    if(!isHttpSpeechEngine((args.settings as SpeechSettings|undefined)?.engine||'')&&!globalThis.speechSynthesis)throw new Error('当前浏览器没有系统朗读引擎');
    stopWebTimer();httpPlayer.stop();webQueue=[...args.chunks as SpeechChunk[]];webPrefs={...defaultSpeechSettings,...args.settings as SpeechSettings};webRequests=args.audioRequests as SpeechAudioRequest[]||[];
    webQueueId=String(args.queueId||'');const index=Number(args.startIndex)||0;
    webState={...idleSpeechState,bookId:String(args.bookId),index,total:webQueue.length,position:webQueue[index]?.start||0};webSpeak();
  }else if(action==='pause'){webChapterToken++;webGeneration++;globalThis.speechSynthesis?.cancel();httpPlayer.pause();webState.state='paused';}
  else if(action==='resume'){if(webState.state==='ended'){webState.index=0;webState.position=webQueue[0]?.start||0;}if(isHttpSpeechEngine(webPrefs.engine)&&httpPlayer.retained)void httpPlayer.resume();else webSpeak();}
  else if(action==='stop'){webChapterToken++;webGeneration++;globalThis.speechSynthesis?.cancel();httpPlayer.stop();stopWebTimer();webState={...idleSpeechState};webQueue=[];webRequests=[];webQueueId='';}
  else if(action==='response'||action==='responseError'){
    if(args.queueId===webQueueId&&args.chapterToken===webChapterToken&&args.index===webState.index&&webState.state==='loading'&&httpPlayer.response)httpPlayer.acceptResponse(action==='responseError'?String(args.error):undefined);
  }
  else if(action==='request'||action==='requestError'){
    if(args.queueId!==webQueueId||args.chapterToken!==webChapterToken||args.index!==webState.index||webState.state!=='loading'||!httpPlayer.needsRequest)return webCommand('status',{});
    if(action==='requestError'){httpPlayer.stop();webState.state='error';webState.error=String(args.error);stopWebTimer();}
    else void httpPlayer.start(args.audioRequest as SpeechAudioRequest,0);
  }
  else if(action==='chapter'||action==='chapterError'){
    if(args.queueId!==webQueueId||args.chapterToken!==webChapterToken||webState.state!=='loading'||!webQueue[webState.index]?.pending)return webCommand('status',{});
    if(action==='chapterError'){webState.state='error';webState.error=String(args.error);stopWebTimer();}
    else{webQueue.splice(webState.index,1,...args.chunks as SpeechChunk[]);webRequests.splice(webState.index,1,...args.audioRequests as SpeechAudioRequest[]);webState.total=webQueue.length;webState.position=webQueue[webState.index]?.start||0;webSpeak();}
  }
  else if(action==='skip'){
    const direction=Number(args.direction)||1;let index=webState.index+direction;
    if(args.chapter){const previous=webQueue.filter(chunk=>chunk.chapter<webState.chapter).slice(-1)[0]?.chapter;index=direction>0?webQueue.findIndex(chunk=>chunk.chapter>webState.chapter):webQueue.findIndex(chunk=>chunk.chapter===previous);}
    if(index>=0&&index<webQueue.length){httpPlayer.stop();webState.index=index;webState.position=webQueue[index].start;webSpeak();}
  }else if(action==='settings'){
    const next={...webPrefs,...args.settings as SpeechSettings},changed=next.engine!==webPrefs.engine||isHttpSpeechEngine(next.engine);
    webPrefs=next;webRequests=args.audioRequests as SpeechAudioRequest[]||[];
    if(changed){webChapterToken++;webGeneration++;globalThis.speechSynthesis?.cancel();httpPlayer.stop();webState.state='paused';webState.error='';}
    else if(webState.state==='playing')webSpeak();
  }
  if(action==='timer'||action==='start'){
    stopWebTimer();const timer=action==='start'?(args.timer as Record<string,unknown>||{minutes:webPrefs.timer}):args;const minutes=Number(timer.minutes)||0,chapters=Number(timer.chapters)||0;
    webState.chapterStop=chapters;webStopChapter=chapters?Array.from(new Set(webQueue.slice(webState.index).map(chunk=>chunk.chapter)))[chapters]??Number.MAX_SAFE_INTEGER:-1;
    if(minutes>0){webDeadline=Date.now()+minutes*60000;webTimer=setTimeout(()=>{void webCommand('pause',{});stopWebTimer();},minutes*60000);}
  }
  return webCommand('status',{});
}
async function rawSpeechCommand<T=SpeechState>(action:string,args:Record<string,unknown>={}):Promise<T> {
  if(!isTauri())return await webCommand(action,args) as T;
  const request={operation:'readAloud',mode:'readAloud',action,...args};
  const response=/Android/i.test(navigator.userAgent)?await invoke<{json:string}>('java_bridge',{payload:JSON.stringify(request)}):await invoke<{json:string}>('source_browser',{request});
  const result=JSON.parse(response.json);if(result.error&&typeof result.state!=='string')throw new Error(result.error);return result as T;
}
let commandGeneration=0,rulesEpoch=0,activeRule:HttpTtsRule|undefined,activeChunks:SpeechChunk[]=[],activeSettings={...defaultSpeechSettings},ruleError='';
let chapterLoader:SpeechChapterLoader|undefined,positionWriter:SpeechPositionWriter|undefined,lastPosition='',queueId='',queueSerial=0,chapterPoll:ReturnType<typeof setInterval>|undefined,pollBusy=false,chapterCommands=0;
let chapterJob:{key:string;controller:AbortController}|undefined;
type RequestJob={key:string;controller:AbortController;checking?:boolean;prepared?:Awaited<ReturnType<typeof import('./http-speech-script').prepareHttpSpeech>>};
let requestJob:RequestJob|undefined;
function cancelRequest(){requestJob?.controller.abort();requestJob?.prepared?.close();requestJob=undefined;}
function cancelChapter(){chapterJob?.controller.abort();chapterJob=undefined;cancelRequest();}
const needsPolling=()=>!!chapterLoader||!!activeRule&&dynamicHttpSpeech(activeRule);
function startPolling(){if(needsPolling()&&!chapterPoll)chapterPoll=setInterval(()=>{void pollChapter().catch(()=>{});},100);}
function clearChapterQueue(){cancelChapter();chapterLoader=undefined;positionWriter=undefined;lastPosition='';queueId='';if(chapterPoll)clearInterval(chapterPoll);chapterPoll=undefined;}
async function audioRequestsFor(chunks:SpeechChunk[],settings:SpeechSettings,rule?:HttpTtsRule){
  if(!rule)return [];
  if(dynamicHttpSpeech(rule))return chunks.map((chunk,i)=>{
    const next=chunks[i+1],paragraphEnd=!!next&&!next.pending&&next.chapter===chunk.chapter&&next.start>chunk.end;
    return chunk.pending?{} as SpeechAudioRequest:{url:'',method:'GET' as const,headers:{},deferred:true,...httpSpeechMetadata(rule,paragraphEnd)};
  });
  const {createHttpTtsSession}=await import('./http-tts-session'),session=await createHttpTtsSession(rule);
  try{return chunks.map((chunk,i)=>{
    const next=chunks[i+1],paragraphEnd=!!next&&!next.pending&&next.chapter===chunk.chapter&&next.start>chunk.end;
    return chunk.pending?{} as SpeechAudioRequest:session.audio(httpSpeechRequest(rule,chunk.text,settings.rate,settings.followSystem,settings.httpSelections?.[settings.engine],paragraphEnd));
  });}finally{session.close();}
}
async function pollRequest(status:SpeechState){
  const key=`${status.queueId}:${status.chapterToken}:${status.index}`,job=requestJob;
  if(requestJob?.prepared&&status.playedRequest===requestJob.key){
    const current=requestJob;try{await current.prepared!.commit(()=>current===requestJob&&status.queueId===queueId);}
    finally{current.prepared!.close();if(current===requestJob)requestJob=undefined;}return;
  }
  if(job&&job.key!==key)cancelRequest();
  if(status.audioResponse&&status.state==='loading'&&requestJob?.key===key&&requestJob.prepared){
    const current=requestJob;if(current.checking)return;current.checking=true;
    const token=commandGeneration,valid=()=>current===requestJob&&!current.controller.signal.aborted&&token===commandGeneration;
    const target={queueId:status.queueId,chapterToken:status.chapterToken,index:status.index};
    void (async()=>{
      try{await current.prepared!.check(status.audioResponse!);if(valid())await rawSpeechCommand('response',target);}
      catch(error){if(valid())await rawSpeechCommand('responseError',{...target,error:String(error).replace(/^Error: /,'')});current.prepared?.close();if(current===requestJob)requestJob=undefined;}
    })();
    return;
  }
  if(!status.loadingRequest||status.state!=='loading'){if(status.state!=='loading')cancelRequest();return;}
  if(requestJob?.key===key||!activeRule)return;
  const rule=activeRule,settings=activeSettings,chunk=activeChunks[status.index];if(!chunk||chunk.pending)return;
  const controller=new AbortController(),current:RequestJob={key,controller};requestJob=current;
  const token=commandGeneration,valid=()=>current===requestJob&&!controller.signal.aborted&&token===commandGeneration;
  void (async()=>{
    try{
      const {prepareHttpSpeech}=await import('./http-speech-script');
      const prepared=await prepareHttpSpeech(rule,chunk.text,settings.rate,settings.followSystem,settings.httpSelections?.[settings.engine],controller.signal);current.prepared=prepared;
      const latest=await rawSpeechCommand<SpeechState>('status');
      if(!valid()||latest.queueId!==status.queueId||latest.chapterToken!==status.chapterToken||latest.index!==status.index||latest.state!=='loading'||!latest.loadingRequest){controller.abort();prepared.close();if(requestJob===current)requestJob=undefined;return;}
      await rawSpeechCommand('request',{queueId:status.queueId,chapterToken:status.chapterToken,index:status.index,audioRequest:prepared.request});
    }catch(error){
      if(valid()&&(error as Error).name!=='AbortError')await rawSpeechCommand('requestError',{queueId:status.queueId,chapterToken:status.chapterToken,index:status.index,error:String(error).replace(/^Error: /,'')});
      current.prepared?.close();if(requestJob===current)requestJob=undefined;
    }
  })();
}
async function pollChapter(){
  if(pollBusy||chapterCommands||!needsPolling())return;pollBusy=true;const generation=commandGeneration;
  try{
    await invalidateRule();const status=await rawSpeechCommand<SpeechState>('status'),key=`${status.queueId}:${status.chapterToken}`;
    if(chapterCommands||generation!==commandGeneration||!needsPolling())return;
    if(status.queueId===queueId&&!ruleError)await pollRequest(status);else cancelRequest();
    if(status.queueId===queueId&&status.state==='playing'&&positionWriter){
      const position=`${status.chapter}:${status.index}`;
      if(position!==lastPosition){const token=commandGeneration,id=queueId;await positionWriter(status,()=>token===commandGeneration&&id===queueId);if(token===commandGeneration)lastPosition=position;}
    }
    if(chapterCommands||generation!==commandGeneration||!needsPolling())return;
    if(status.queueId!==queueId||status.state!=='loading'||!status.loadingChapter||ruleError){chapterJob?.controller.abort();chapterJob=undefined;if(status.state==='idle')clearChapterQueue();if(status.state==='ended'&&chapterPoll){clearInterval(chapterPoll);chapterPoll=undefined;}return;}
    if(chapterJob?.key===key)return;cancelChapter();
    const controller=new AbortController(),job={key,controller},loader=chapterLoader,token=commandGeneration;chapterJob=job;
    const check=async()=>{const current=await rawSpeechCommand<SpeechState>('status');if(controller.signal.aborted||token!==commandGeneration||current.queueId!==status.queueId||current.chapterToken!==status.chapterToken||current.state!=='loading'||!current.loadingChapter)throw new DOMException('章节加载已取消','AbortError');};
    void (async()=>{
      try{
        if(!loader)return;const chunks=await loader(status.chapter,controller.signal,check);await check();
        const audioRequests=await audioRequestsFor(chunks,activeSettings,activeRule);await check();
        const result=await rawSpeechCommand<SpeechState>('chapter',{queueId:status.queueId,chapterToken:status.chapterToken,chunks,audioRequests});
        if(result.queueId===queueId&&!result.loadingChapter)activeChunks.splice(status.index,1,...chunks);
      }catch(error){if(!controller.signal.aborted&&(error as Error).name!=='AbortError')await rawSpeechCommand('chapterError',{queueId:status.queueId,chapterToken:status.chapterToken,error:String(error).replace(/^Error: /,'')});}
      finally{if(chapterJob===job)chapterJob=undefined;}
    })();
  }catch(error){if((error as Error).name!=='AbortError'){cancelChapter();await rawSpeechCommand('pause');ruleError=String(error).replace(/^Error: /,'');}}finally{pollBusy=false;}
}
async function rules(){return (await import('./storage')).preference<HttpTtsRule[]>(HTTP_TTS_KEY,[]);}
async function selectedHttpRule(settings:SpeechSettings){
  if(!isHttpSpeechEngine(settings.engine))return undefined;
  const matches=(await rules()).filter(row=>httpSpeechEngine(row.id)===settings.engine);
  if(matches.length!==1)throw new Error('HTTP 朗读规则已删除或标识重复，请重新选择');
  return matches[0];
}
async function invalidateRule(force=false){
  const previous=activeRule;if(!previous)return;
  const generation=commandGeneration;
  try{const current=await selectedHttpRule(activeSettings);if(generation!==commandGeneration)return;if(!force&&httpSpeechSnapshot(current)===httpSpeechSnapshot(previous))return;}
  catch{if(generation!==commandGeneration)return;}
  commandGeneration++;cancelChapter();activeRule=undefined;ruleError='HTTP 朗读规则已变化，请重新选择并播放';await rawSpeechCommand('settings',{settings:activeSettings,audioRequests:[]});
}
if(typeof window!=='undefined'){
  window.addEventListener('legado-http-tts-change',()=>{rulesEpoch++;void invalidateRule(true);});
  window.addEventListener('legado-http-tts-session-change',event=>{rulesEpoch++;if(activeRule?.id===(event as CustomEvent).detail?.id)void invalidateRule(true);});
  window.addEventListener('legado-data-restore',()=>{clearChapterQueue();void speechCommand('stop');});
}
async function runSpeechCommand<T=SpeechState>(action:string,args:Record<string,unknown>={}):Promise<T> {
  if(action==='engines'){
    const system=await rawSpeechCommand<SpeechEngine[]>('engines');
    const http=(await rules()).map(rule=>{let unavailable='',catalog:ReturnType<typeof httpTtsCatalog>={speakers:[],emotions:[]};try{if(dynamicHttpSpeech(rule))httpSpeechMetadata(rule);else httpSpeechRequest(rule,'测试',1,true);catalog=httpTtsCatalog(rule);if(rule.enabledCookieJar&&!isTauri())throw new Error('登录 Cookie 需要 Android 或 IOS 安装版');}catch(error){unavailable=String(error).replace(/^Error: /,'');}return {id:httpSpeechEngine(rule.id),name:rule.name,language:'HTTP 朗读',ruleId:rule.id,login:!!(rule.loginUrl||rule.loginUi),...catalog,unavailable};});
    return [...system,...http] as T;
  }
  if(action==='status'){await invalidateRule();const status=await rawSpeechCommand<SpeechState>('status');return (ruleError?{...status,state:'error',error:ruleError}:status) as T;}
  if(action==='stop'){commandGeneration++;clearChapterQueue();activeRule=undefined;activeChunks=[];ruleError='';return rawSpeechCommand<T>(action,args);}
  if(action==='pause'||action==='skip'){commandGeneration++;cancelChapter();}
  if(action==='start'||action==='settings'){
    const generation=++commandGeneration,epoch=rulesEpoch,settings={...defaultSpeechSettings,...args.settings as SpeechSettings},chunks=action==='start'?args.chunks as SpeechChunk[]:activeChunks;
    cancelChapter();if(action==='start')clearChapterQueue();
    if(action==='start')await rawSpeechCommand('pause');
    else if(activeChunks.length&&(activeRule||settings.engine!==activeSettings.engine))await rawSpeechCommand('pause');
    if(generation!==commandGeneration)return rawSpeechCommand<T>('status');
    const rule=await selectedHttpRule(settings);
    const audioRequests=await audioRequestsFor(chunks,settings,rule);
    if(generation!==commandGeneration)return rawSpeechCommand<T>('status');
    if(rule&&epoch!==rulesEpoch)throw new Error('HTTP 朗读规则已变化，请重新播放');
    activeRule=rule;activeSettings=settings;activeChunks=[...chunks];ruleError='';
    const {chapterLoader:loader,onPosition,...payload}=args;
    if(action==='start'){queueId=`${Date.now()}:${++queueSerial}`;chapterLoader=loader as SpeechChapterLoader|undefined;positionWriter=onPosition as SpeechPositionWriter|undefined;}
    const result=await rawSpeechCommand<T>(action,{...payload,queueId,audioRequests});
    startPolling();
    return result;
  }
  if(action==='resume'||action==='skip'){await invalidateRule();if(ruleError)throw new Error(ruleError);startPolling();}
  return rawSpeechCommand<T>(action,args);
}
export async function speechCommand<T=SpeechState>(action:string,args:Record<string,unknown>={}):Promise<T> {
  const changing=['start','stop','pause','resume','skip','settings'].includes(action);
  if(changing)chapterCommands++;
  try{return await runSpeechCommand<T>(action,args);}finally{if(changing)chapterCommands--;}
}
