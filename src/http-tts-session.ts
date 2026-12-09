import CryptoJS from 'crypto-js';
import {CookieJar} from 'tough-cookie';
import type {Source} from './model';
import type {HttpTtsRule} from './http-tts-rules';
import {HTTP_TTS_KEY} from './http-tts-rules';
import {httpSpeechSnapshot,type SpeechAudioRequest} from './http-read-aloud';
import type {RuntimeSession} from './source-runtime';
import {fetchRssText,rssTransportRequest} from './rss-request';
import type {TextRequest} from './network';
import {checkSourceCancelled} from './source-trace';
import * as storage from './storage';

export const httpTtsSessionPrefix=(id:number)=>`http-tts:${id}:`;
export const httpTtsSessionKey=(rule:HttpTtsRule)=>httpTtsSessionPrefix(rule.id)+CryptoJS.SHA256(httpSpeechSnapshot(rule)).toString();
let revision=0;
const running=new Set<AbortController>();
if(typeof window!=='undefined')for(const event of ['legado-http-tts-change','legado-http-tts-session-change'])window.addEventListener(event,()=>{revision++;for(const controller of running)controller.abort();});
export async function savedHttpTtsRule(id:number){const rows=(await storage.preference<HttpTtsRule[]>(HTTP_TTS_KEY,[])).filter(rule=>rule.id===id);if(rows.length!==1)throw new Error('HTTP 朗读规则已移除或标识重复');return rows[0];}
export function httpTtsRuntimeSource(rule:HttpTtsRule):Source{
  return {bookSourceUrl:httpTtsSessionKey(rule),bookSourceName:rule.name,enabledCookieJar:rule.enabledCookieJar===true,header:rule.header||undefined,loginUrl:rule.loginUrl||undefined,loginUi:Array.isArray(rule.loginUi)?JSON.stringify(rule.loginUi):rule.loginUi||undefined,loginCheckJs:rule.loginCheckJs||undefined};
}
export function httpTtsBaseUrl(rule:HttpTtsRule){
  for(const candidate of [rule.url,rule.loginUrl||''])try{const url=new URL(candidate.split(/,\s*(?=\{)|<js>|@js:/i)[0].replace(/\{\{[\s\S]*?\}\}/g,''));if(!/^https?:$/.test(url.protocol)||url.username||url.password)continue;return url.href;}catch{/* A fully scripted rule must use absolute request URLs. */}
  if(/^\s*(?:@js:|<js>)/i.test(rule.url))return 'https://http-tts.invalid/';
  throw new Error('HTTP 朗读登录需要静态 HTTP(S) 基础地址');
}
export async function createHttpTtsSession(rule:HttpTtsRule,signal?:AbortSignal){
  const key=httpTtsSessionKey(rule),epoch=revision,controller=new AbortController(),abort=()=>controller.abort();
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();running.add(controller);
  const close=()=>{signal?.removeEventListener('abort',abort);running.delete(controller);};
  try{
    checkSourceCancelled(controller.signal);
    const original=await storage.sourceState(key),session:RuntimeSession={state:JSON.parse(JSON.stringify(original)),rssKey:key};
    const state=session.state!,stored=state['cookie:rss']?.value,jar=stored&&typeof stored==='object'?CookieJar.deserializeSync(stored as any):new CookieJar();
    const enabled=rule.enabledCookieJar===true,baseUrl=httpTtsBaseUrl(rule);
    const snapshot=()=>{state['cookie:rss']={value:jar.toJSON()};};
    const cookie=(operation:string,url:string,value='')=>{
      const address=new URL(url,baseUrl).href;
      if(operation==='get')return enabled?jar.getCookieStringSync(address):'';
      if(operation==='set'){if(!value){for(const item of jar.getCookiesSync(address))jar.setCookieSync(`${item.key}=; Path=${item.path}; Max-Age=0`,address);}else for(const part of value.split(/;\s*/))if(part.includes('='))jar.setCookieSync(part+'; Path=/',address,{ignoreError:true});snapshot();}
      return value;
    };
    const request=async(value:TextRequest)=>{
      checkSourceCancelled(controller.signal);const scoped=value.sourceKey===key,headers={...value.headers};
      if(new URL(value.url).hostname==='http-tts.invalid')throw new Error('动态 HTTP 朗读规则需要绝对请求地址');
      if(scoped&&enabled&&!Object.keys(headers).some(name=>name.toLowerCase()==='cookie')){const text=cookie('get',value.url);if(text)headers.cookie=text;}
      const response=await fetchRssText({...value,headers,cookieJar:false,redirect:'manual'},controller.signal);
      if([301,302,303,307,308].includes(response.status||0))throw new Error('HTTP 朗读登录暂不支持重定向，请使用最终地址');
      if(scoped&&enabled){const received=response.setCookies??(response.headers?.['set-cookie']?[response.headers['set-cookie']]:[]);for(const text of received)jar.setCookieSync(text,response.url||value.url,{ignoreError:true});if(received.length)snapshot();}
      return response;
    };
    const audio=(request:SpeechAudioRequest):SpeechAudioRequest=>{
      if(new URL(request.url).hostname==='http-tts.invalid')throw new Error('动态 HTTP 朗读规则需要绝对音频地址');
      const raw=state['source:loginHeader']?.value,login=raw?JSON.parse(String(raw)):{};
      if(!login||typeof login!=='object'||Array.isArray(login))throw new Error('HTTP 朗读登录请求头无效');
      const headers:Record<string,string>={};
      for(const [name,value] of Object.entries(login)){if(typeof value!=='string'||!/^[-!#$%&'*+.^_`|~0-9A-Za-z]+$/.test(name)||/[\r\n\0]/.test(value)||/^(host|content-length|connection|proxy-.*|sec-.*)$/i.test(name))throw new Error('HTTP 朗读登录请求头无效');headers[name.toLowerCase()]=value;}
      for(const [name,value] of Object.entries(request.headers)){
        if(typeof value!=='string'||!/^[-!#$%&'*+.^_`|~0-9A-Za-z]+$/.test(name)||/[\r\n\0]/.test(value)||/^(host|content-length|connection|proxy-.*|sec-.*)$/i.test(name))throw new Error('HTTP 朗读请求头无效');
        headers[name.toLowerCase()]=value;
      }
      if(enabled&&!headers.cookie){const text=cookie('get',request.url);if(text)headers.cookie=text;}
      rssTransportRequest({...request,headers});
      const expires=enabled?jar.getCookiesSync(request.url).map(item=>item.expiryTime()).filter((value):value is number=>typeof value==='number'&&Number.isFinite(value)):[];
      return {...request,headers,...expires.length?{credentialsExpireAt:Math.min(...expires)}:{}};
    };
    const commit=async(announce=true,valid=()=>true)=>{
      checkSourceCancelled(controller.signal);
      await storage.commitHttpTtsSession(rule,key,original,state,()=>epoch===revision&&valid(),controller.signal);
      if(announce)window.dispatchEvent(new CustomEvent('legado-http-tts-session-change',{detail:{id:rule.id}}));
    };
    return {key,session,cookie,request,audio,commit,close,signal:controller.signal};
  }catch(error){close();throw error;}
}
