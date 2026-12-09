import {fetchSpeechAudio,type SpeechAudioRequest,type SpeechRateLimit} from './http-read-aloud';
import type {SpeechAudioResponse} from './http-speech-response';

const windows=new Map<string,{until:number;used:number;count:number;interval:number}>();
function admit(limit:SpeechRateLimit){
  const now=performance.now();
  for(const [key,value] of windows)if(value.until<=now)windows.delete(key);
  const entry=windows.get(limit.key);
  if(!entry||entry.count!==limit.count||entry.interval!==limit.interval){windows.set(limit.key,{until:now+limit.interval,used:1,count:limit.count,interval:limit.interval});return 0;}
  if(entry.used<limit.count){entry.used++;return 0;}
  return Math.ceil(entry.until-now);
}
function sleep(ms:number,signal:AbortSignal){return new Promise<void>((resolve,reject)=>{
  const abort=()=>{clearTimeout(timer);reject(new DOMException('朗读已停止','AbortError'));};
  const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);
  if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true});
});}

export class HttpSpeechPlayer {
  private audio:HTMLAudioElement|undefined;
  private controller:AbortController|undefined;
  private objectUrl='';
  private generation=0;
  private started=false;
  private gapUntil=0;
  private remainingGap=0;
  needsRequest=false;
  response:SpeechAudioResponse|undefined;
  private responseGate:((error?:string)=>void)|undefined;
  waitingFor:'paragraph'|'rate'|''='';
  constructor(private playing:()=>void,private ended:()=>void,private failed:(error:string)=>void){}
  get retained(){return !!this.audio;}
  get seconds(){return this.audio?.currentTime||0;}
  async start(request:SpeechAudioRequest,gap=this.remainingGap){
    this.stop();const generation=this.generation,controller=new AbortController();this.controller=controller;
    try{
      if(gap>0){this.waitingFor='paragraph';this.gapUntil=performance.now()+gap;await sleep(gap,controller.signal);if(generation!==this.generation)return;this.gapUntil=0;}
      if(request.deferred){this.waitingFor='';this.needsRequest=true;return;}
      if(request.rateLimit){
        let delay:number;
        while((delay=admit(request.rateLimit))>0){this.waitingFor='rate';await sleep(delay,controller.signal);if(generation!==this.generation)return;}
      }
      this.waitingFor='';
      const data=await fetchSpeechAudio(request,controller.signal,request.responseCheck?response=>new Promise<void>((resolve,reject)=>{
        this.response=response;
        const timer=setTimeout(()=>this.acceptResponse('HTTP 音频响应检查超过 30 秒，请重试'),30000);
        this.responseGate=error=>{clearTimeout(timer);this.response=undefined;this.responseGate=undefined;error?reject(new Error(error)):resolve();};
      }):undefined);
      if(generation!==this.generation)return;
      this.controller=undefined;this.objectUrl=URL.createObjectURL(data);const audio=new Audio(this.objectUrl);this.audio=audio;
      audio.preload='auto';
      audio.onplaying=()=>{if(generation===this.generation){this.started=true;this.playing();}};
      audio.onended=()=>{if(generation===this.generation){this.stop();this.ended();}};
      audio.onerror=()=>{if(generation===this.generation){this.stop();this.failed('HTTP 朗读音频无法解码或播放');}};
      await audio.play();
    }catch(error){if(generation===this.generation&&!controller.signal.aborted){this.stop();this.failed('HTTP 朗读失败：'+String(error));}}
  }
  acceptResponse(error?:string){this.responseGate?.(error);}
  pause(){
    if(this.gapUntil){const remaining=Math.max(0,Math.ceil(this.gapUntil-performance.now()));this.stop();this.remainingGap=remaining;return;}
    if(this.remainingGap)return;
    if(this.controller||!this.started){this.stop();return;}
    this.audio?.pause();
  }
  async resume(){
    const generation=this.generation;
    try{await this.audio?.play();}catch(error){if(generation===this.generation){this.stop();this.failed('HTTP 朗读播放失败：'+String(error));}}
  }
  stop(){
    this.acceptResponse('朗读已停止');
    this.gapUntil=0;this.remainingGap=0;this.waitingFor='';this.needsRequest=false;
    this.generation++;this.controller?.abort();this.controller=undefined;
    this.started=false;
    if(this.audio){this.audio.onplaying=null;this.audio.onended=null;this.audio.onerror=null;this.audio.pause();this.audio.removeAttribute('src');this.audio.load();this.audio=undefined;}
    if(this.objectUrl)URL.revokeObjectURL(this.objectUrl);this.objectUrl='';
  }
}
