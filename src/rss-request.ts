import CryptoJS from 'crypto-js';
import {isTauri} from '@tauri-apps/api/core';
import type {Feed,Source} from './model';
import {fetchText,type TextRequest} from './network';
import type {SourceRuntime,RuntimeSession} from './source-runtime';
import {checkSourceCancelled,type SourceExecution,type SourcePhase} from './source-trace';
import bootstrap from './rss-request-vm.js?raw';
import {rssHttpAddress} from './rss-url';
import {rssLibraryScripts,RSS_LIBRARY_BODY_LIMIT} from './rss-library';
import {rssSessionKey} from './rss-session';

export type RssExecution=Pick<SourceExecution,'onEvent'>&{ephemeral?:RuntimeSession};
export function rssTrace(phase:SourcePhase,signal?:AbortSignal,execution?:RssExecution){
  return {phase,signal,onEvent:execution?.onEvent?(event:Parameters<NonNullable<SourceExecution['onEvent']>>[0])=>{if(event.type!=='response'&&!signal?.aborted)execution.onEvent?.(event);}:undefined};
}
export async function fetchRssText(value:TextRequest,signal?:AbortSignal,phase:SourcePhase='explore',execution?:RssExecution){
  checkSourceCancelled(signal);const response=await fetchText(rssTransportRequest(value),signal);checkSourceCancelled(signal);
  execution?.onEvent?.({type:'response',phase,time:Date.now(),url:response.url||value.url,body:response.body,status:response.status});return response;
}

export function rssRuntimeSource(feed:Feed):Source{
  const text=(key:string)=>typeof feed.legacy?.[key]==='string'?feed.legacy[key] as string:undefined;
  return {bookSourceUrl:rssSessionKey(feed),bookSourceName:feed.name,enabledCookieJar:feed.legacy?.enabledCookieJar===true,header:text('header'),loginUrl:text('loginUrl'),loginUi:text('loginUi'),loginCheckJs:text('loginCheckJs')};
}
export async function initializeRssRuntime(vm:SourceRuntime,library?:unknown,prepare?:()=>Promise<void>){
  const scripts=rssLibraryScripts(library);
  await vm.initialize(async()=>{
    await vm.evaluate(bootstrap);
    await prepare?.();
    let remaining=RSS_LIBRARY_BODY_LIMIT;
    for(const script of scripts){
      const code=script.url?await vm.loadLibraryScript(script.url,remaining):script.code!;
      if(code.length>remaining)throw new Error('脚本库内容总计超过 1 Mi 字符上限');
      remaining-=code.length;await vm.evaluate(code);
    }
  });
  return vm;
}
export function rssTransportRequest(value:TextRequest):TextRequest{
  const request={...value,url:rssHttpAddress(value.url),cookieJar:false};
  if(!isTauri())for(const name of Object.keys(value.headers||{})){
    if(/^(?:accept-charset|accept-encoding|access-control-request-headers|access-control-request-method|connection|content-length|cookie2?|date|dnt|expect|host|keep-alive|origin|referer|te|trailer|transfer-encoding|upgrade|user-agent|via)$|^(?:proxy-|sec-)/i.test(name))throw new Error('浏览器不能设置此订阅请求头：'+name);
  }
  return request;
}
export function rssRequestKey(request:TextRequest,url=request.url){
  return CryptoJS.SHA256(JSON.stringify([url,request.method||'GET',Object.entries(request.headers||{}).sort(([a],[b])=>a.localeCompare(b)),request.body??null])).toString();
}
