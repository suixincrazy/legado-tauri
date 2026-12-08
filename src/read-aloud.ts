import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Book } from './model';
import {HTTP_TTS_KEY,type HttpTtsRule} from './http-tts-rules';
import {httpSpeechEngine,httpSpeechRequest,httpSpeechSnapshot,isHttpSpeechEngine,type SpeechAudioRequest} from './http-read-aloud';
import {HttpSpeechPlayer} from './http-speech-player';
import {httpTtsCatalog,type HttpTtsChoice,type HttpTtsSelection} from './http-tts-catalog';

export type SpeechChunk = { text:string; chapter:number; start:number; end:number; title:string };
export type SpeechSettings = { engine:string; rate:number; followSystem:boolean; timer:number; readAloudStart:'page'|'sentence'; ignoreAudioFocus:boolean; readAloudWakeLock:boolean; mediaButtonPerNext:boolean; httpSelections?:Record<string,HttpTtsSelection> };
export type SpeechState = { state:'idle'|'loading'|'playing'|'paused'|'ended'|'error'; bookId:string; index:number; position:number; total:number; chapter:number; error:string; remaining:number; chapterStop:number; audioSeconds?:number };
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
let webRequests:SpeechAudioRequest[]=[];
const httpPlayer=new HttpSpeechPlayer(()=>{webState.state='playing';},()=>webNext(),error=>{webState.state='error';webState.error=error;stopWebTimer();});
function webNext(){
  const next=webQueue[webState.index+1];webState.index++;webState.position=next?.start||0;
  if(webStopChapter>=0&&(!next||next.chapter>=webStopChapter)){webState.chapter=next?.chapter??webState.chapter;webState.state='paused';stopWebTimer();return;}
  webSpeak();
}
function stopWebTimer(){if(webTimer)clearTimeout(webTimer);webTimer=undefined;webDeadline=0;webStopChapter=-1;webState.chapterStop=0;}
function webSpeak(){
  const chunk=webQueue[webState.index];if(!chunk){webState.state='ended';stopWebTimer();return;}
  const generation=++webGeneration;globalThis.speechSynthesis?.cancel();
  if(isHttpSpeechEngine(webPrefs.engine)){
    webState={...webState,state:'loading',chapter:chunk.chapter,position:chunk.start,error:''};
    if(!webRequests[webState.index]){webState.state='error';webState.error='HTTP 朗读请求已失效，请重新播放';return;}
    void httpPlayer.start(webRequests[webState.index]);return;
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
  if(action==='status'){webState.remaining=Math.max(0,Math.ceil((webDeadline-Date.now())/1000));return {...webState,audioSeconds:httpPlayer.seconds};}
  if(action==='engines')return globalThis.speechSynthesis?.getVoices().map(voice=>({id:voice.voiceURI,name:voice.name,language:voice.lang}))||[];
  if(action==='start'){
    if(!isHttpSpeechEngine((args.settings as SpeechSettings|undefined)?.engine||'')&&!globalThis.speechSynthesis)throw new Error('当前浏览器没有系统朗读引擎');
    stopWebTimer();httpPlayer.stop();webQueue=args.chunks as SpeechChunk[];webPrefs={...defaultSpeechSettings,...args.settings as SpeechSettings};webRequests=args.audioRequests as SpeechAudioRequest[]||[];
    webState={...idleSpeechState,bookId:String(args.bookId),total:webQueue.length,position:webQueue[0]?.start||0};webSpeak();
  }else if(action==='pause'){webGeneration++;globalThis.speechSynthesis?.cancel();httpPlayer.pause();webState.state='paused';}
  else if(action==='resume'){if(webState.state==='ended'){webState.index=0;webState.position=webQueue[0]?.start||0;}if(isHttpSpeechEngine(webPrefs.engine)&&httpPlayer.retained)void httpPlayer.resume();else webSpeak();}
  else if(action==='stop'){webGeneration++;globalThis.speechSynthesis?.cancel();httpPlayer.stop();stopWebTimer();webState={...idleSpeechState};webQueue=[];webRequests=[];}
  else if(action==='skip'){
    const direction=Number(args.direction)||1;let index=webState.index+direction;
    if(args.chapter){index=direction>0?webQueue.findIndex(chunk=>chunk.chapter>webState.chapter):webQueue.findIndex(chunk=>chunk.chapter===webState.chapter-1);}
    if(index>=0&&index<webQueue.length){webState.index=index;webState.position=webQueue[index].start;webSpeak();}
  }else if(action==='settings'){
    const next={...webPrefs,...args.settings as SpeechSettings},changed=next.engine!==webPrefs.engine||isHttpSpeechEngine(next.engine);
    webPrefs=next;webRequests=args.audioRequests as SpeechAudioRequest[]||[];
    if(changed){webGeneration++;globalThis.speechSynthesis?.cancel();httpPlayer.stop();webState.state='paused';webState.error='';}
    else if(webState.state==='playing')webSpeak();
  }
  if(action==='timer'||action==='start'){
    stopWebTimer();const timer=action==='start'?(args.timer as Record<string,unknown>||{minutes:webPrefs.timer}):args;const minutes=Number(timer.minutes)||0,chapters=Number(timer.chapters)||0;
    webState.chapterStop=chapters;webStopChapter=chapters?webState.chapter+chapters:-1;
    if(minutes>0){webDeadline=Date.now()+minutes*60000;webTimer=setTimeout(()=>{void webCommand('pause',{});stopWebTimer();},minutes*60000);}
  }
  return {...webState};
}
async function rawSpeechCommand<T=SpeechState>(action:string,args:Record<string,unknown>={}):Promise<T> {
  if(!isTauri())return await webCommand(action,args) as T;
  const request={operation:'readAloud',mode:'readAloud',action,...args};
  const response=/Android/i.test(navigator.userAgent)?await invoke<{json:string}>('java_bridge',{payload:JSON.stringify(request)}):await invoke<{json:string}>('source_browser',{request});
  const result=JSON.parse(response.json);if(result.error&&typeof result.state!=='string')throw new Error(result.error);return result as T;
}
let commandGeneration=0,rulesEpoch=0,activeRule:HttpTtsRule|undefined,activeChunks:SpeechChunk[]=[],activeSettings={...defaultSpeechSettings},ruleError='';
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
  commandGeneration++;activeRule=undefined;ruleError='HTTP 朗读规则已变化，请重新选择并播放';await rawSpeechCommand('settings',{settings:activeSettings,audioRequests:[]});
}
if(typeof window!=='undefined'){
  window.addEventListener('legado-http-tts-change',()=>{rulesEpoch++;void invalidateRule(true);});
  window.addEventListener('legado-http-tts-session-change',event=>{rulesEpoch++;if(activeRule?.id===(event as CustomEvent).detail?.id)void invalidateRule(true);});
}
export async function speechCommand<T=SpeechState>(action:string,args:Record<string,unknown>={}):Promise<T> {
  if(action==='engines'){
    const system=await rawSpeechCommand<SpeechEngine[]>('engines');
    const http=(await rules()).map(rule=>{let unavailable='',catalog:ReturnType<typeof httpTtsCatalog>={speakers:[],emotions:[]};try{httpSpeechRequest(rule,'测试',1,true);catalog=httpTtsCatalog(rule);if(rule.enabledCookieJar&&!isTauri())throw new Error('登录 Cookie 需要 Android 或 IOS 安装版');}catch(error){unavailable=String(error).replace(/^Error: /,'');}return {id:httpSpeechEngine(rule.id),name:rule.name,language:'HTTP 朗读',ruleId:rule.id,login:!!(rule.loginUrl||rule.loginUi),...catalog,unavailable};});
    return [...system,...http] as T;
  }
  if(action==='status'){await invalidateRule();const status=await rawSpeechCommand<SpeechState>('status');return (ruleError?{...status,state:'error',error:ruleError}:status) as T;}
  if(action==='stop'){commandGeneration++;activeRule=undefined;activeChunks=[];ruleError='';return rawSpeechCommand<T>(action,args);}
  if(action==='pause'){commandGeneration++;return rawSpeechCommand<T>(action,args);}
  if(action==='start'||action==='settings'){
    const generation=++commandGeneration,epoch=rulesEpoch,settings={...defaultSpeechSettings,...args.settings as SpeechSettings},chunks=action==='start'?args.chunks as SpeechChunk[]:activeChunks;
    if(action==='start')await rawSpeechCommand('pause');
    else if(activeChunks.length&&(activeRule||settings.engine!==activeSettings.engine))await rawSpeechCommand('pause');
    if(generation!==commandGeneration)return rawSpeechCommand<T>('status');
    const rule=await selectedHttpRule(settings);
    let audioRequests:SpeechAudioRequest[]=[];
    if(rule){const {createHttpTtsSession}=await import('./http-tts-session'),session=await createHttpTtsSession(rule);try{audioRequests=chunks.map(chunk=>session.audio(httpSpeechRequest(rule,chunk.text,settings.rate,settings.followSystem,settings.httpSelections?.[settings.engine])));}finally{session.close();}}
    if(generation!==commandGeneration)return rawSpeechCommand<T>('status');
    if(rule&&epoch!==rulesEpoch)throw new Error('HTTP 朗读规则已变化，请重新播放');
    activeRule=rule;activeSettings=settings;activeChunks=chunks;ruleError='';
    return rawSpeechCommand<T>(action,{...args,audioRequests});
  }
  if(action==='resume'||action==='skip'){await invalidateRule();if(ruleError)throw new Error(ruleError);}
  return rawSpeechCommand<T>(action,args);
}
