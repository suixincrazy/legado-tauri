import type {HttpTtsRule} from './http-tts-rules';
import {httpTtsBindings,type HttpTtsSelection} from './http-tts-catalog';
import {rssLibraryScripts} from './rss-library';
import type {SpeechAudioResponse} from './http-speech-response';

export type SpeechRateLimit={key:string;count:number;interval:number};
export type SpeechAudioRequest={url:string;method:'GET'|'POST';headers:Record<string,string>;body?:string;contentType:string;retry?:number;credentialsExpireAt?:number;rateLimit?:SpeechRateLimit;pauseAfterMs?:number;deferred?:boolean;responseCheck?:boolean};
export const HTTP_AUDIO_LIMIT=8*1024*1024;
export function speechRetry(value:unknown):number{
  if(value===undefined)return 0;
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value>3)throw new Error('HTTP 朗读 retry 必须为整数且最多 3 次');
  return Math.max(0,value);
}
export const httpSpeechEngine=(id:number)=>`http:${id}`;
export const isHttpSpeechEngine=(id:string)=>id.startsWith('http:');
export function httpSpeechSnapshot(value:unknown):string {
  if(value&&typeof value==='object')return Array.isArray(value)?'['+value.map(httpSpeechSnapshot).join(',')+']':'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+httpSpeechSnapshot((value as Record<string,unknown>)[key])).join(',')+'}';
  return JSON.stringify(value);
}
function substitute(template:string,bindings:Record<string,string|number>,url=false):string {
  if(/\{\{|\}\}|<js>|@js:/i.test(template.replace(/\{\{[\s\S]*?\}\}/g,'')))throw new Error('HTTP 朗读暂不支持动态脚本');
  const output=template.replace(/\{\{([\s\S]*?)\}\}/g,(_,input:string)=>{
    const expression=input.trim();
    if(Object.prototype.hasOwnProperty.call(bindings,expression))return url?encodeURIComponent(String(bindings[expression])):String(bindings[expression]);
    const encoded=/^(encodeURIComponent|JSON\.stringify)\(\s*(\w+)\s*\)$/.exec(expression);
    if(encoded&&Object.prototype.hasOwnProperty.call(bindings,encoded[2]))return encoded[1]==='encodeURIComponent'?encodeURIComponent(String(bindings[encoded[2]])):JSON.stringify(bindings[encoded[2]]);
    throw new Error('HTTP 朗读暂不支持此模板表达式：'+expression.slice(0,80));
  });
  return output;
}
function object(value:unknown,label:string):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error(label+'必须为 JSON 对象');
  return value as Record<string,unknown>;
}
function speechTiming(rule:HttpTtsRule,paragraphEnd:boolean){
  const raw=rule.concurrentRate?.trim();let rateLimit:SpeechRateLimit|undefined;
  if(raw&&raw!=='0'){
    const match=/^(?:(\d+)\/)?(\d+)$/.exec(raw),count=Number(match?.[1]??1),interval=Number(match?.[2]);
    if(!match||![count,interval].every(n=>Number.isInteger(n)&&n>0&&n<=2147483647))throw new Error('HTTP 朗读限流应为正整数毫秒或 次数/毫秒，0 表示不限流');
    rateLimit={key:httpSpeechEngine(rule.id),count,interval};
  }
  const pause=rule.pauseDuration??0;
  if(!Number.isSafeInteger(pause))throw new Error('HTTP 朗读段间停顿必须为整数毫秒');
  return {...rateLimit&&{rateLimit},...paragraphEnd&&pause>0&&{pauseAfterMs:Math.min(10000,pause)}};
}
export function dynamicHttpSpeech(rule:HttpTtsRule){
  const binding='(?:speakText|speakSpeed|currentToneID|currentSpeakerName|currentEmotionName|currentEmotionTag)',simple=new RegExp(`^(?:${binding}|(?:encodeURIComponent|JSON\\.stringify)\\(\\s*${binding}\\s*\\))$`);
  const split=rule.url.search(/,\s*\{/);
  if(split>=0)try{if(Object.prototype.hasOwnProperty.call(JSON.parse(rule.url.slice(split+1)),'js'))return true;}catch{/* Template scripts may generate the options later. */}
  return !!rule.loginCheckJs?.trim()||!!rule.jsLib?.trim()||[rule.url,rule.header||''].some(value=>/@js:|<\/?js>/i.test(value)||[...value.matchAll(/\{\{([\s\S]*?)\}\}/g)].some(([,code])=>!simple.test(code.trim())));
}
export function httpSpeechMetadata(rule:HttpTtsRule,paragraphEnd=false){
  for(const key of ['voiceList','voiceListUrl','emotionList','emotionListUrl','speakersUrl','emotionsUrl'])if(rule[key]!=null&&rule[key]!==''&&(!Array.isArray(rule[key])||rule[key].length))throw new Error('此 HTTP 朗读规则需要尚未支持的远程语音目录');
  if(rule.loginCheckJs!=null&&(typeof rule.loginCheckJs!=='string'||rule.loginCheckJs.length>65536))throw new Error('HTTP 音频响应检查需要脚本文本且最多 64 Ki 字符');
  if(!rule.url.trim()||rule.url.length>65536||(rule.header?.length??0)>65536)throw new Error('HTTP 朗读地址或请求头为空或超过 64 Ki 字符');
  rssLibraryScripts(rule.jsLib);
  const timing=speechTiming(rule,paragraphEnd);
  const expected=(rule.contentType||'').trim().toLowerCase();
  if(expected&&!/^(?:audio\/(?:[a-z0-9.+-]+|\*|\.\*)|application\/octet-stream)$/.test(expected))throw new Error('HTTP 朗读响应类型只支持具体音频 MIME、audio/.* 或 application/octet-stream');
  return {contentType:expected,...timing};
}
export function httpSpeechRequest(rule:HttpTtsRule,text:string,rate:number,followSystem:boolean,selection?:HttpTtsSelection,paragraphEnd=false):SpeechAudioRequest {
  const metadata=httpSpeechMetadata(rule,paragraphEnd);
  if(dynamicHttpSpeech(rule))throw new Error('HTTP 朗读动态请求需要在播放时准备');
  const split=/,\s*(?=\{)/.exec(rule.url),template=split?rule.url.slice(0,split.index):rule.url;
  const options=split?object(JSON.parse(rule.url.slice(split.index+1)),'请求选项'):{};
  for(const key of Object.keys(options))if(!['method','headers','header','body','charset','retry'].includes(key))throw new Error('HTTP 朗读暂不支持请求选项：'+key);
  const retry=speechRetry(options.retry);
  if(options.charset!=null&&(typeof options.charset!=='string'||!/^utf-?8$/i.test(options.charset)))throw new Error('HTTP 朗读请求选项目前仅支持 UTF-8 编码');
  const speed=followSystem?(rule.speed??5)+5:Math.round(Math.max(.5,Math.min(5,rate))*10);
  const bindings={speakText:text,speakSpeed:speed,...httpTtsBindings(rule,selection)};
  const url=new URL(substitute(template.trim(),bindings,true));
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new Error('HTTP 朗读需要无内嵌账号的 HTTP(S) 地址');
  const method=String(options.method||'GET').toUpperCase();
  if(method!=='GET'&&method!=='POST')throw new Error('HTTP 朗读只支持 GET 或 POST');
  const headers:Record<string,string>={};
  for(const raw of [rule.header,options.header,options.headers]){
    if(raw==null||raw==='')continue;
    for(const [name,value] of Object.entries(object(typeof raw==='string'?JSON.parse(raw):raw,'请求头'))){
      if(typeof value!=='string'||!/^[-!#$%&'*+.^_`|~0-9A-Za-z]+$/.test(name)||/[\r\n]/.test(value))throw new Error('HTTP 朗读请求头无效');
      if(/^(cookie|host|content-length|connection|proxy-.*|sec-.*)$/i.test(name))throw new Error('HTTP 朗读不支持请求头：'+name);
      const expanded=substitute(value,bindings);if(/[\r\n\0]/.test(expanded))throw new Error('HTTP 朗读请求头不能包含换行');
      headers[name.toLowerCase()]=expanded;
    }
  }
  const replaceJson=(value:unknown):unknown=>typeof value==='string'?substitute(value,bindings):Array.isArray(value)?value.map(replaceJson):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,item])=>[key,replaceJson(item)])):value;
  let body:string|undefined;
  if(options.body!==undefined){
    if(method!=='POST')throw new Error('HTTP 朗读 GET 请求不能包含正文');
    if(typeof options.body==='string'){
      let parsed:unknown;try{parsed=JSON.parse(options.body);}catch{/* Plain form/text bodies are supported. */}
      body=parsed!==undefined?JSON.stringify(replaceJson(parsed)):substitute(options.body,bindings);
    }else body=JSON.stringify(replaceJson(options.body));
    if(!headers['content-type'])headers['content-type']=typeof options.body==='object'||/^[\[{]/.test(body)?'application/json':'application/x-www-form-urlencoded';
  }
  return {url:url.href,method,headers,...body!==undefined?{body}:{},...retry?{retry}:{},...metadata};
}
export function checkSpeechAudioType(type:string,expected:string){
  const mime=type.split(';')[0].trim().toLowerCase();
  if(!mime.startsWith('audio/')&&mime!=='application/octet-stream')throw new Error('HTTP 朗读返回的不是音频');
  if(expected&&!(expected==='audio/.*'||expected==='audio/*'?mime.startsWith('audio/'):mime===expected))throw new Error('HTTP 朗读响应类型与规则不符');
  return mime;
}
export async function fetchSpeechAudio(request:SpeechAudioRequest,signal:AbortSignal,check?:(response:SpeechAudioResponse)=>Promise<void>):Promise<Blob>{
  const controller=new AbortController(),abort=()=>controller.abort(),timer=setTimeout(abort,30000);
  signal.addEventListener('abort',abort,{once:true});let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
  try{
    let remaining=speechRetry(request.retry),received=0;
    const init:RequestInit={method:request.method,headers:request.headers,body:request.body,credentials:'omit',redirect:'error',signal:controller.signal};
    while(true){
      if(controller.signal.aborted||signal.aborted)throw new DOMException('朗读已停止或请求超过 30 秒','AbortError');
      if(request.credentialsExpireAt!==undefined&&Date.now()>=request.credentialsExpireAt)throw new Error('HTTP 朗读登录 Cookie 已过期，请重新登录并播放');
      const response=await fetch(request.url,init),again=!response.ok&&(response.status<300||response.status>=400)&&remaining>0;
      const type=response.headers.get('content-type')||'';
      if(!again&&!check){if(!response.ok)throw new Error('HTTP 朗读请求失败：'+response.status);checkSpeechAudioType(type,request.contentType);}
      if(received+Number(response.headers.get('content-length'))>HTTP_AUDIO_LIMIT)throw new Error('HTTP 朗读音频超过 8 MiB');
      const parts:Uint8Array<ArrayBuffer>[]= [];let size=0;reader=response.body?.getReader();
      if(!reader&&!check&&!again)throw new Error('HTTP 朗读无法读取音频流');
      if(reader)while(true){const next=await reader.read();if(next.done)break;size+=next.value.length;received+=next.value.length;if(received>HTTP_AUDIO_LIMIT)throw new Error('HTTP 朗读音频超过 8 MiB');if(!again)parts.push(new Uint8Array(next.value));}
      reader?.releaseLock();reader=undefined;
      if(controller.signal.aborted||signal.aborted)throw new DOMException('朗读已停止或请求超过 30 秒','AbortError');
      if(again){remaining--;continue;}
      clearTimeout(timer);
      if(check){
        const preview=new Uint8Array(Math.min(size,65536));let at=0;
        for(const part of parts){const count=Math.min(part.length,preview.length-at);preview.set(part.subarray(0,count),at);at+=count;if(at===preview.length)break;}
        let binary='';for(const byte of preview)binary+=String.fromCharCode(byte);
        await check({url:response.url||request.url,status:response.status,headers:Object.fromEntries(response.headers.entries()),size,bodyBase64:btoa(binary)});
        if(signal.aborted)throw new DOMException('朗读已停止','AbortError');
      }
      if(!response.ok)throw new Error('HTTP 朗读请求失败：'+response.status);
      checkSpeechAudioType(type,request.contentType);
      if(!size)throw new Error('HTTP 朗读返回空音频');
      return new Blob(parts,{type});
    }
  }finally{clearTimeout(timer);signal.removeEventListener('abort',abort);controller.abort();if(reader){await reader.cancel().catch(()=>{});reader.releaseLock();}}
}
