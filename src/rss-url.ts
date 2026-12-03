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
  if(/@js:|<\/?js>|,\s*\{/i.test(value))throw new Error('暂不支持混合地址脚本或请求选项');
  rssHttpAddress(value,base);
  return dynamicRssUrl(value)?value:rssHttpAddress(value,base);
}
export async function resolveRssUrl(vm:SourceRuntime,template:string,base:string){
  const value=rssUrlTemplate(template,base);
  if(!dynamicRssUrl(value))return value;
  // Evaluate scripts before inline expressions, then select the page alternative.
  const result=await vm.evaluate(`(function(){
    var value=${JSON.stringify(value)};
    if(/^@js:/i.test(value))value=(0,eval)(value.slice(4));
    else if(value.indexOf('<js>')===0)value=(0,eval)(value.slice(4,-5));
    if(typeof value!=='string')throw new Error('地址脚本需要返回文本');
    value=value.replace(/\\{\\{([\\s\\S]*?)\\}\\}/g,function(_,code){var v=(0,eval)(code);return v==null?'':code.trim()==='key'?encodeURIComponent(String(v)):String(v);});
    return value.replace(/<([^<>]*)>/g,function(_,options){var parts=options.split(',');return parts[Math.min(page,parts.length)-1].trim();});
  })()`);
  if(typeof result!=='string'||result.length>RSS_URL_LIMIT||dynamicRssUrl(result)||/,\s*\{/.test(result))throw new Error('动态地址无效或包含暂不支持的请求选项');
  const address=rssHttpAddress(result,base);
  return rssHttpAddress((await vm.makeRequest(address,base)).url);
}
