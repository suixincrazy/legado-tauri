import type {Feed,Source} from './model';
import {rssSourceSupport} from './rule-subscription-import';
import {fetchText,type TextRequest} from './network';
import {httpUrl} from './rss-favorites';
import {htmlText} from './import';

export type RssCategory={name:string;url:string};
export const RSS_CATEGORY_LIMIT=100,RSS_CATEGORY_TEXT_LIMIT=64*1024;
const stopped=(signal?:AbortSignal)=>{if(signal?.aborted)throw new DOMException('分类加载已停止','AbortError');};
export function rssCategoryAddress(value:string,base?:string){
  const url=httpUrl(value,base);if(!url||/\{\{|@js:|<js>|,\s*\{/i.test(value))throw new Error('分类地址必须是静态 HTTP 或 HTTPS 地址');
  const parsed=new URL(url);if(parsed.username||parsed.password)throw new Error('分类地址不能包含账号密码');parsed.hash='';return parsed.href;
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
export async function loadRssCategories(feed:Feed,signal?:AbortSignal):Promise<RssCategory[]>{
  stopped(signal);const unsupported=rssSourceSupport(feed);if(unsupported)throw new Error(unsupported);
  const value=String(feed.legacy?.sortUrl||'').trim();
  if(value.length>RSS_CATEGORY_TEXT_LIMIT)throw new Error('分类配置超过 64 Ki 字符上限');
  if(!value.startsWith('@js:')&&!value.startsWith('<js>'))return parseRssCategories(value,feed.url);
  if(value.startsWith('<js>')&&!value.endsWith('</js>'))throw new Error('分类脚本缺少结束标记');
  const script=value.startsWith('@js:')?value.slice(4):value.slice(4,-5);if(!script.trim())throw new Error('分类脚本为空');
  const source:Source={bookSourceUrl:'rss:'+feed.url,bookSourceName:feed.name,enabledCookieJar:false};
  const request=async(value:TextRequest)=>{
    stopped(signal);const response=await fetchText({...value,url:rssCategoryAddress(value.url,feed.url),cookieJar:false},signal);stopped(signal);
    if(response.status!==undefined&&(response.status<200||response.status>=300))throw new Error(`分类获取失败（HTTP ${response.status}）`);
    return response;
  };
  const {SourceRuntime}=await import('./source-runtime');
  const vm=new SourceRuntime(source,{baseUrl:feed.url,trace:{signal,phase:'explore'}},request);
  try{
    await vm.initialize();stopped(signal);const result=await vm.evaluate(script);stopped(signal);
    if(typeof result!=='string')throw new Error('分类脚本需要返回文本');
    return parseRssCategories(result,feed.url);
  }finally{await vm.close();}
}
