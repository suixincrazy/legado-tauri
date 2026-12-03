import type {Feed} from './model';
import {rssSourceSupport} from './rule-subscription-import';
import type {TextRequest} from './network';
import {rssHttpAddress,rssUrlTemplate} from './rss-url';
import {htmlText} from './import';
import {initializeRssRuntime,rssRuntimeSource,fetchRssText,rssTrace,type RssExecution} from './rss-request';
import {createRssSession} from './rss-session';

export type RssCategory={name:string;url:string};
export const RSS_CATEGORY_LIMIT=100,RSS_CATEGORY_TEXT_LIMIT=64*1024;
const stopped=(signal?:AbortSignal)=>{if(signal?.aborted)throw new DOMException('分类加载已停止','AbortError');};
export function rssCategoryAddress(value:string,base?:string){
  return rssUrlTemplate(value,base);
}
export function parseRssCategories(value:string,base:string):RssCategory[]{
  if(value.length>RSS_CATEGORY_TEXT_LIMIT)throw new Error('分类配置超过 64 Ki 字符上限');
  const entries=value.split(/(?:&&|\r?\n)+/).map(v=>v.trim()).filter(Boolean),result:RssCategory[]=[];
  if(entries.length>RSS_CATEGORY_LIMIT)throw new Error(`分类超过 ${RSS_CATEGORY_LIMIT} 项上限`);
  for(const entry of entries){
    const separator=entry.indexOf('::');if(separator<0||!entry.slice(separator+2).trim())throw new Error('分类需要使用 名称::地址 格式');
    const url=rssCategoryAddress(entry.slice(separator+2).trim(),base),name=htmlText(entry.slice(0,separator)).trim()||'默认分类';
    if(!result.some(row=>row.url===url))result.push({name,url});
  }
  return result.length?result:[{name:'全部',url:rssCategoryAddress(base)}];
}
export async function loadRssCategories(feed:Feed,signal?:AbortSignal,execution?:RssExecution):Promise<RssCategory[]>{
  stopped(signal);const unsupported=rssSourceSupport(feed);if(unsupported)throw new Error(unsupported);
  const value=String(feed.legacy?.sortUrl||'').trim();
  if(value.length>RSS_CATEGORY_TEXT_LIMIT)throw new Error('分类配置超过 64 Ki 字符上限');
  if(!value.startsWith('@js:')&&!value.startsWith('<js>'))return parseRssCategories(value,feed.url);
  if(value.startsWith('<js>')&&!value.endsWith('</js>'))throw new Error('分类脚本缺少结束标记');
  const script=value.startsWith('@js:')?value.slice(4):value.slice(4,-5);if(!script.trim())throw new Error('分类脚本为空');
  const source=rssRuntimeSource(feed);
  const session=await createRssSession(feed,async(value:TextRequest)=>{
    stopped(signal);const response=await fetchRssText({...value,url:rssHttpAddress(value.url,feed.url)},signal,'explore',execution);stopped(signal);
    if(response.status!==undefined&&(response.status<200||response.status>=300))throw new Error(`分类获取失败（HTTP ${response.status}）`);
    return response;
  },signal,execution?.ephemeral),request=session.request;
  const {SourceRuntime}=await import('./source-runtime');
  const vm=new SourceRuntime(source,{baseUrl:feed.url,trace:rssTrace('explore',signal,execution),ephemeral:session.session,rssCookie:session.cookie},request);
  try{
    await initializeRssRuntime(vm,feed.legacy?.jsLib);stopped(signal);const result=await vm.evaluate(script);stopped(signal);
    if(typeof result!=='string')throw new Error('分类脚本需要返回文本');
    const categories=parseRssCategories(result,feed.url);await session.commit();return categories;
  }finally{await vm.close();}
}
