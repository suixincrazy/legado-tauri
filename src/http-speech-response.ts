import type {SourceRuntime} from './source-runtime';
import {HTTP_AUDIO_LIMIT} from './http-read-aloud';

export const SPEECH_CHECK_BODY_LIMIT=64*1024;
export type SpeechAudioResponse={url:string;status:number;headers:Record<string,string>;size:number;bodyBase64:string};
export async function checkHttpSpeechResponse(vm:SourceRuntime,response:SpeechAudioResponse,script:string){
  const url=new URL(response.url);
  if(!/^https?:$/.test(url.protocol)||url.username||url.password||!Number.isInteger(response.status)||response.status<100||response.status>599||!Number.isSafeInteger(response.size)||response.size<0||response.size>HTTP_AUDIO_LIMIT)throw new Error('HTTP 朗读响应元数据无效');
  if(!response.headers||typeof response.headers!=='object'||Array.isArray(response.headers)||Object.values(response.headers).some(v=>typeof v!=='string')||JSON.stringify(response.headers).length>65536)throw new Error('HTTP 朗读响应头无效或超过 64 Ki 字符');
  if(typeof response.bodyBase64!=='string'||response.bodyBase64.length>4*Math.ceil(SPEECH_CHECK_BODY_LIMIT/3))throw new Error('HTTP 朗读响应检查正文超过 64 KiB');
  const bytes=Uint8Array.from(atob(response.bodyBase64),c=>c.charCodeAt(0));
  if(bytes.length!==Math.min(response.size,SPEECH_CHECK_BODY_LIMIT))throw new Error('HTTP 朗读响应检查正文不完整');
  const data={...response,headers:Object.fromEntries(Object.entries(response.headers).map(([k,v])=>[k.toLowerCase(),v])),bytes:Array.from(bytes),text:new TextDecoder().decode(bytes)};
  await vm.evaluate(`(function(data,code){
    const complete=()=>{if(data.size>65536)throw Error('响应正文超过 64 KiB，检查脚本只能读取状态与响应头');};
    const header=(name,fallback=null)=>Object.prototype.hasOwnProperty.call(data.headers,String(name).toLowerCase())?data.headers[String(name).toLowerCase()]:fallback;
    const headers=Object.freeze(Object.assign(Object.create(null),data.headers,{get:header}));
    const body=Object.freeze({contentLength:()=>data.size,contentType:()=>header('content-type'),string:()=>{complete();return data.text;},bytes:()=>{complete();return data.bytes.slice();}});
    const response=Object.freeze({code:()=>data.status,statusCode:()=>data.status,isSuccessful:()=>data.status>=200&&data.status<300,url:()=>data.url,header,headers:()=>headers,body:()=>body});
    globalThis.result=response;
    const checked=(0,eval)(code);
    if(checked!==response)throw Error('HTTP 音频检查脚本必须返回原始 result；暂不支持替换响应');
  })(${JSON.stringify(data)},${JSON.stringify(script.replace(/^\s*@js:|^\s*<js>|<\/js>\s*$/gi,''))});`);
}
