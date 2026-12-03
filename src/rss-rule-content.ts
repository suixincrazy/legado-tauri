import type {Feed,Source} from './model';
import {rssSourceSupport} from './rule-subscription-import';
import {fetchText,type TextRequest} from './network';
import {httpUrl,type FeedArticle} from './rss-favorites';
import {htmlText} from './import';

export const RSS_CONTENT_PAGE_LIMIT=20,RSS_CONTENT_TEXT_LIMIT=2*1024*1024;
const stopped=(signal?:AbortSignal)=>{if(signal?.aborted)throw new DOMException('正文加载已停止','AbortError');};
function address(value:string,base?:string){
  const url=httpUrl(value,base);if(!url)throw new Error('正文地址必须是 HTTP 或 HTTPS');
  const parsed=new URL(url);if(parsed.username||parsed.password||/\{\{|@js:|<js>|,\s*\{/i.test(value))throw new Error('暂不支持此正文地址');
  parsed.hash='';return parsed.href;
}
export async function loadRssContent(feed:Feed,article:FeedArticle,signal?:AbortSignal):Promise<{body:string;pages:number}>{
  stopped(signal);const unsupported=rssSourceSupport(feed);if(unsupported)throw new Error(unsupported);
  if(article.sourceUrl!==feed.url)throw new Error('文章与订阅源不一致');
  const rule=String(feed.legacy?.ruleContent||'').trim();if(!rule)throw new Error('订阅源没有正文规则');
  const nextRule=String(feed.legacy?.nextContentUrl||'');
  const source:Source={bookSourceUrl:'rss:'+feed.url,bookSourceName:feed.name,enabledCookieJar:false};
  const request=async(value:TextRequest)=>{
    stopped(signal);const response=await fetchText({...value,url:address(value.url),cookieJar:false},signal);stopped(signal);
    if(response.status!==undefined&&(response.status<200||response.status>=300))throw new Error(`正文获取失败（HTTP ${response.status}）`);
    return response;
  };
  const {SourceRuntime}=await import('./source-runtime');
  const pending=[address(article.url)],seen=new Set<string>(),parts:string[]=[];
  let sequential=true,total=0,requests=0;
  while(pending.length){
    stopped(signal);const url=pending.shift()!;if(seen.has(url))continue;
    if(requests===RSS_CONTENT_PAGE_LIMIT)throw new Error(`正文超过 ${RSS_CONTENT_PAGE_LIMIT} 页上限，未替换已保存正文`);
    seen.add(url);requests++;
    const response=await request({url}),finalUrl=address(response.url||url);
    if(finalUrl!==url&&seen.has(finalUrl))continue;
    seen.add(finalUrl);
    const vm=new SourceRuntime(source,{baseUrl:finalUrl,page:requests,trace:{signal,phase:'content'}},request);
    try{
      await vm.initialize();stopped(signal);await vm.setPage(finalUrl,response.body);
      const body=htmlText(String(await vm.rule(response.body,rule)||''));stopped(signal);
      if(!body.trim())throw new Error('正文规则未提取到文本');
      total+=body.length+(parts.length?2:0);
      if(total>RSS_CONTENT_TEXT_LIMIT)throw new Error('正文超过 2 Mi 字符上限，未替换已保存正文');
      parts.push(body);
      if(nextRule&&sequential){
        const raw=await vm.rule(response.body,nextRule,'raw');stopped(signal);
        const links=(Array.isArray(raw)?raw:[raw]).flatMap(value=>String(value??'').split('\n')).map(value=>value.trim()).filter(Boolean);
        const next=[...new Set(links.map(value=>address(value,finalUrl)))].filter(value=>!seen.has(value));
        if(next.length>RSS_CONTENT_PAGE_LIMIT-requests)throw new Error(`正文超过 ${RSS_CONTENT_PAGE_LIMIT} 页上限，未替换已保存正文`);
        pending.push(...next);if(next.length>1)sequential=false;
      }
    }finally{await vm.close();}
  }
  stopped(signal);return {body:parts.join('\n\n'),pages:parts.length};
}
