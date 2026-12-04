import type {Feed} from './model';
import {rssSourceSupport} from './rule-subscription-import';
import type {TextRequest} from './network';
import type {FeedArticle} from './rss-favorites';
import {rssRichContent,rssPlainHtml,RSS_RICH_LIMIT} from './rss-rich-content';
import {rssHttpAddress,rssUrlTemplate,resolveRssRequest} from './rss-url';
import {initializeRssRuntime,rssRuntimeSource,fetchRssText,rssTrace,type RssExecution,rssRequestKey} from './rss-request';
import {createRssSession} from './rss-session';

export const RSS_CONTENT_PAGE_LIMIT=20,RSS_CONTENT_TEXT_LIMIT=2*1024*1024;
const stopped=(signal?:AbortSignal)=>{if(signal?.aborted)throw new DOMException('正文加载已停止','AbortError');};
const address=rssUrlTemplate;
export async function loadRssContent(feed:Feed,article:FeedArticle,signal?:AbortSignal,execution?:RssExecution):Promise<{body:string;bodyHtml?:string;pages:number}>{
  stopped(signal);const unsupported=rssSourceSupport(feed);if(unsupported)throw new Error(unsupported);
  if(article.sourceUrl!==feed.url)throw new Error('文章与订阅源不一致');
  const rule=String(feed.legacy?.ruleContent||'').trim();if(!rule)throw new Error('订阅源没有正文规则');
  const nextRule=String(feed.legacy?.nextContentUrl||'');
  const source=rssRuntimeSource(feed);
  const session=await createRssSession(feed,(value,s)=>fetchRssText(value,s,'content',execution),signal,execution?.ephemeral),request=session.request;
  const scriptRequest=async(value:TextRequest)=>{const response=await request(value);if(!source.loginCheckJs&&response.status!==undefined&&(response.status<200||response.status>=300))throw new Error(`正文获取失败（HTTP ${response.status}）`);return response;};
  const {SourceRuntime}=await import('./source-runtime');
  const pending=[{template:address(article.url),base:article.url}],seen=new Set<string>(),parts:string[]=[],richParts:string[]=[];
  let sequential=true,total=0,richTotal=0,hasHtml=false,requests=0;
  while(pending.length){
    stopped(signal);const item=pending.shift()!;
    const vm=new SourceRuntime(source,{baseUrl:item.base,page:requests+1,trace:rssTrace('content',signal,execution),ephemeral:session.session,rssCookie:session.cookie},scriptRequest);
    try{
      await initializeRssRuntime(vm,feed.legacy?.jsLib);stopped(signal);
      const outgoing=await resolveRssRequest(vm,item.template,item.base),key=rssRequestKey(outgoing);if(seen.has(key))continue;
      if(requests===RSS_CONTENT_PAGE_LIMIT)throw new Error(`正文超过 ${RSS_CONTENT_PAGE_LIMIT} 页上限，未替换已保存正文`);
      seen.add(key);requests++;
      const received=await request({...outgoing,sourceKey:source.bookSourceUrl}),response=source.loginCheckJs?await vm.checkResponse(received):received,finalUrl=rssHttpAddress(response.url||outgoing.url),finalKey=rssRequestKey(outgoing,finalUrl);
      if(response.status!==undefined&&(response.status<200||response.status>=300))throw new Error(`正文获取失败（HTTP ${response.status}）`);
      if(finalUrl!==outgoing.url&&seen.has(finalKey))continue;seen.add(finalKey);
      stopped(signal);await vm.setPage(finalUrl,response.body);
      const rich=rssRichContent(String(await vm.rule(response.body,rule)||''),finalUrl),body=rich.text;stopped(signal);
      if(!body.trim()&&!rich.html?.includes('<img '))throw new Error('正文规则未提取到文本或图片');
      total+=body.length+(parts.length?2:0);
      if(total>RSS_CONTENT_TEXT_LIMIT)throw new Error('正文超过 2 Mi 字符上限，未替换已保存正文');
      parts.push(body);
      const html=rich.html??rssPlainHtml(body);richTotal+=html.length+(richParts.length?4:0);hasHtml ||= !!rich.html;
      if(richTotal>RSS_RICH_LIMIT)throw new Error('正文超过 2 Mi 字符上限，未替换已保存正文');
      richParts.push(html);
      if(nextRule&&sequential){
        const raw=await vm.rule(response.body,nextRule,'raw');stopped(signal);
        const links=(Array.isArray(raw)?raw:[raw]).flatMap(value=>String(value??'').split('\n')).map(value=>value.trim()).filter(Boolean);
        const next=[...new Set(links.map(value=>address(value,finalUrl)))];
        if(next.length>1&&next.length>RSS_CONTENT_PAGE_LIMIT-requests)throw new Error(`正文超过 ${RSS_CONTENT_PAGE_LIMIT} 页上限，未替换已保存正文`);
        pending.push(...next.map(template=>({template,base:finalUrl})));if(next.length>1)sequential=false;
      }
    }finally{await vm.close();}
  }
  const bodyHtml=hasHtml?rssRichContent(richParts.join('<hr>')).html:undefined;
  stopped(signal);await session.commit();return {body:parts.join('\n\n'),...bodyHtml?{bodyHtml}:{},pages:parts.length};
}
