import type {SourceRuntime} from './source-runtime';
import {httpUrl} from './rss-favorites';

export const RSS_URL_LIMIT=64*1024;
export const dynamicRssUrl=(value:string)=>/\{\{|@js:|<js>|<[^<>]*>/i.test(value);
export function rssHttpAddress(value:string,base?:string){
  const url=httpUrl(value,base);if(!url)throw new Error('订阅地址必须是 HTTP 或 HTTPS');
  const parsed=new URL(url);if(parsed.username||parsed.password)throw new Error('订阅地址不能包含账号密码');
  parsed.hash='';return parsed.href;
}
export function rssUrlTemplate(value:string,base?:string){
  value=value.trim();if(!value||value.length>RSS_URL_LIMIT)throw new Error('订阅地址为空或超过 64 Ki 字符上限');
  if(/^@js:/i.test(value)){if(!value.slice(4).trim())throw new Error('地址脚本为空');return value;}
  if(value.startsWith('<js>')){if(!value.endsWith('</js>')||!value.slice(4,-5).trim())throw new Error('地址脚本需要完整的 <js> 标记');return value;}
  if(/@js:|<\/?js>/i.test(value))throw new Error('暂不支持混合地址脚本');
  const split=value.search(/,\s*\{/),url=split<0?value:value.slice(0,split),options=split<0?'':value.slice(split);
  if(options){let parsed;try{parsed=JSON.parse(options.slice(1));}catch{throw new Error('请求选项需要有效 JSON');}if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('请求选项需要 JSON 对象');}
  rssHttpAddress(url,base);
  return dynamicRssUrl(url)?value:rssHttpAddress(url,base)+options;
}
export async function resolveRssRequest(vm:SourceRuntime,template:string,base:string){
  const request=await vm.makeRequest(rssUrlTemplate(template,base),base);
  return {...request,url:rssHttpAddress(request.url)};
}
