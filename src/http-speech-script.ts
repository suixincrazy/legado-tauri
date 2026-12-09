import type {HttpTtsRule} from './http-tts-rules';
import {httpTtsBindings,type HttpTtsSelection} from './http-tts-catalog';
import {dynamicHttpSpeech,httpSpeechMetadata,httpSpeechRequest,type SpeechAudioRequest} from './http-read-aloud';
import {createHttpTtsSession,httpTtsRuntimeSource,httpTtsBaseUrl} from './http-tts-session';
import {initializeRssRuntime} from './rss-request';
import {checkSourceCancelled} from './source-trace';
import {checkHttpSpeechResponse,type SpeechAudioResponse} from './http-speech-response';

export async function prepareHttpSpeech(rule:HttpTtsRule,text:string,rate:number,followSystem:boolean,selection:HttpTtsSelection|undefined,signal:AbortSignal){
  const metadata=httpSpeechMetadata(rule),controller=new AbortController(),abort=()=>controller.abort();
  signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
  let session:Awaited<ReturnType<typeof createHttpTtsSession>>;
  try{session=await createHttpTtsSession(rule,controller.signal);}catch(error){signal.removeEventListener('abort',abort);throw error;}
  let timedOut=false;
  const deadline=Date.now()+30000,timer=setTimeout(()=>{timedOut=true;abort();},30000);
  let vm:import('./source-runtime').SourceRuntime|undefined;
  let checking=false,closed=false;
  const dispose=()=>{const current=vm;vm=undefined;void current?.close().catch(()=>{});};
  const close=()=>{closed=true;clearTimeout(timer);abort();signal.removeEventListener('abort',abort);session.close();if(!checking)dispose();};
  try{
    const {SourceRuntime}=await import('./source-runtime');
    const source=httpTtsRuntimeSource(rule),header=rule.header?.trim();
    if(header&&!/^@js:/i.test(header))source.header=header.startsWith('<js>')&&header.endsWith('</js>')?'@js:'+header.slice(4,-5):'@js:Object.fromEntries(Object.entries(JSON.parse('+JSON.stringify(header)+')).map(([name,value])=>[name,value.replace(/\\{\\{([\\s\\S]*?)\\}\\}/g,(_,code)=>{const result=(0,eval)(code);return result==null?"":String(result);})]))';
    vm=new SourceRuntime(source,{baseUrl:httpTtsBaseUrl(rule),trace:{phase:'content',signal:session.signal,deadline},ephemeral:session.session,rssCookie:session.cookie},value=>session.request(value));
    const bindings={speakText:text,speakSpeed:followSystem?(rule.speed??5)+5:Math.round(Math.max(.5,Math.min(5,rate))*10),...httpTtsBindings(rule,selection)};
    await initializeRssRuntime(vm,rule.jsLib,async()=>{await vm!.evaluate(`Object.assign(globalThis,${JSON.stringify(bindings)});`);});
    const staticRule={...rule,jsLib:null,header:null,loginCheckJs:null},script=rule.url.trim();
    let value;
    if(/^@js:/i.test(script)||script.startsWith('<js>')&&script.endsWith('</js>')){
      const generated=await vm.evaluate(/^@js:/i.test(script)?script.slice(4):script.slice(4,-5));
      if(typeof generated!=='string')throw new Error('HTTP 朗读请求脚本需要返回文本');
      value=await vm.makeRequest(generated,undefined,true);
    }else if(!dynamicHttpSpeech(staticRule)){
      const request=httpSpeechRequest(staticRule,text,rate,followSystem,selection),{url,method,headers,body}=request;
      value=await vm.makeRequest(url+','+JSON.stringify({method,headers,...body!==undefined?{body}:{}}),undefined,true);
    }else value=await vm.makeRequest(rule.url);
    checkSourceCancelled(session.signal);
    if(value.method&&value.method!=='GET'&&value.method!=='POST')throw new Error('HTTP 朗读只支持 GET 或 POST');
    const request=session.audio({...value,method:value.method==='POST'?'POST':'GET',headers:value.headers||{},...metadata,...rule.loginCheckJs?.trim()?{responseCheck:true}:{}} as SpeechAudioRequest);
    if(!request.responseCheck){await vm.close();vm=undefined;}clearTimeout(timer);
    const check=async(response:SpeechAudioResponse)=>{
      checkSourceCancelled(session.signal);
      if(!vm||closed||checking||!rule.loginCheckJs?.trim())throw new Error('HTTP 音频响应检查已失效');
      checking=true;let expired=false;const runtime=vm;
      runtime.context.trace!.deadline=Date.now()+30000;
      const timeout=setTimeout(()=>{expired=true;abort();},30000);
      try{await checkHttpSpeechResponse(runtime,response,rule.loginCheckJs);checkSourceCancelled(session.signal);}
      catch(error){if(expired&&!signal.aborted)throw new Error('HTTP 音频响应检查超过 30 秒，请重试');throw error;}
      finally{clearTimeout(timeout);checking=false;await runtime.close();if(vm===runtime)vm=undefined;}
    };
    return {request,check,commit:(valid:()=>boolean)=>session.commit(false,valid),close};
  }catch(error){try{await vm?.close();}finally{close();}if(timedOut&&!signal.aborted)throw new Error('HTTP 朗读请求脚本准备超过 30 秒，请重试');throw error;}
}
