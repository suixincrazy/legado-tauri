import CryptoJS from 'crypto-js';
import {isTauri} from '@tauri-apps/api/core';
import type {Feed,Source} from './model';
import type {TextRequest} from './network';
import type {SourceRuntime} from './source-runtime';
import bootstrap from './rss-request-vm.js?raw';
import {rssHttpAddress} from './rss-url';

export function rssRuntimeSource(feed:Feed):Source{
  return {bookSourceUrl:'rss:'+feed.url,bookSourceName:feed.name,enabledCookieJar:false,header:typeof feed.legacy?.header==='string'?feed.legacy.header:undefined};
}
export async function initializeRssRuntime(vm:SourceRuntime){await vm.initialize();await vm.evaluate(bootstrap);return vm;}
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
