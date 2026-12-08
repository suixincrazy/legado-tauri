import {fetchSpeechAudio,type SpeechAudioRequest} from './http-read-aloud';

export class HttpSpeechPlayer {
  private audio:HTMLAudioElement|undefined;
  private controller:AbortController|undefined;
  private objectUrl='';
  private generation=0;
  private started=false;
  constructor(private playing:()=>void,private ended:()=>void,private failed:(error:string)=>void){}
  get retained(){return !!this.audio;}
  get seconds(){return this.audio?.currentTime||0;}
  async start(request:SpeechAudioRequest){
    this.stop();const generation=this.generation,controller=new AbortController();this.controller=controller;
    try{
      const data=await fetchSpeechAudio(request,controller.signal);
      if(generation!==this.generation)return;
      this.controller=undefined;this.objectUrl=URL.createObjectURL(data);const audio=new Audio(this.objectUrl);this.audio=audio;
      audio.preload='auto';
      audio.onplaying=()=>{if(generation===this.generation){this.started=true;this.playing();}};
      audio.onended=()=>{if(generation===this.generation){this.stop();this.ended();}};
      audio.onerror=()=>{if(generation===this.generation){this.stop();this.failed('HTTP 朗读音频无法解码或播放');}};
      await audio.play();
    }catch(error){if(generation===this.generation&&!controller.signal.aborted){this.stop();this.failed('HTTP 朗读失败：'+String(error));}}
  }
  pause(){
    if(this.controller||!this.started){this.stop();return;}
    this.audio?.pause();
  }
  async resume(){
    const generation=this.generation;
    try{await this.audio?.play();}catch(error){if(generation===this.generation){this.stop();this.failed('HTTP 朗读播放失败：'+String(error));}}
  }
  stop(){
    this.generation++;this.controller?.abort();this.controller=undefined;
    this.started=false;
    if(this.audio){this.audio.onplaying=null;this.audio.onended=null;this.audio.onerror=null;this.audio.pause();this.audio.removeAttribute('src');this.audio.load();this.audio=undefined;}
    if(this.objectUrl)URL.revokeObjectURL(this.objectUrl);this.objectUrl='';
  }
}
