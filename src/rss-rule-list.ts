import type {Feed} from './model';
import {rssSourceSupport} from './rule-subscription-import';
import type {TextRequest} from './network';
import {httpUrl,parseFeedArticles,type FeedArticle} from './rss-favorites';
import {htmlText} from './import';
import {dynamicRssUrl,resolveRssRequest,rssHttpAddress,rssUrlTemplate} from './rss-url';
import {initializeRssRuntime,rssRuntimeSource,fetchRssText,rssTrace,type RssExecution,rssRequestKey} from './rss-request';
import type {SourceRuntime} from './source-runtime';
import {rssSearchQuery,rssSearchTemplate} from './rss-remote-search';
import {createRssSession} from './rss-session';
import {rssImageUrl} from './rss-presentation';
import {rssRichContent} from './rss-rich-content';

export const RSS_PAGE_LIMIT=20,RSS_ARTICLE_LIMIT=1000;
export type RssListCursor={url:string;page:number;visited:string[];requestKeys?:string[];baseUrl?:string;template?:string;articleKeys?:string[];search?:{sourceUrl:string;key:string;template:string}};
export type RssListPage={sourceName:string;articles:FeedArticle[];next:RssListCursor|null;notice:string};
export function mergeRssArticles(current:FeedArticle[],incoming:FeedArticle[]){
  const result=current.slice(0,RSS_ARTICLE_LIMIT),keys=new Set(result.filter(a=>a.url).map(a=>JSON.stringify([a.sourceUrl,a.url])));
  for(const article of incoming){const key=JSON.stringify([article.sourceUrl,article.url]);if(article.url&&keys.has(key))continue;if(result.length===RSS_ARTICLE_LIMIT)break;result.push(article);if(article.url)keys.add(key);}
  return result;
}
const stopped=(signal?:AbortSignal)=>{if(signal?.aborted)throw new DOMException('加载已停止','AbortError');};
const address=rssHttpAddress;
export async function loadRssPage(feed:Feed,cursor:RssListCursor|null=null,signal?:AbortSignal,categoryUrl?:string,searchKey?:string,execution?:RssExecution):Promise<RssListPage>{
  stopped(signal);const unsupported=rssSourceSupport(feed);if(unsupported)throw new Error(unsupported);
  const search=searchKey!==undefined||cursor?.search?{sourceUrl:feed.url,key:rssSearchQuery(searchKey??cursor!.search!.key),template:rssSearchTemplate(feed)}:undefined;
  if(cursor&&search&&(cursor.search?.sourceUrl!==search.sourceUrl||cursor.search.key!==search.key||cursor.search.template!==search.template))throw new Error('搜索条件已变化，请重新搜索');
  const requestBase=cursor?.baseUrl??feed.url,template=rssUrlTemplate(cursor?.template??cursor?.url??search?.template??categoryUrl??feed.url,requestBase),page=cursor?.page??1,visited=cursor?.visited??[];
  if(!Number.isInteger(page)||page<1||page>RSS_PAGE_LIMIT)throw new Error('订阅分页已到上限');
  const phase=search?'search':'explore';
  const session=await createRssSession(feed,(value,s)=>fetchRssText(value,s,phase,execution),signal,execution?.ephemeral),request=session.request;
  const rules=feed.legacy,sourceName=feed.name||String(rules?.sourceName||'订阅'),pageMode=String(rules?.ruleNextPage||'').trim().toUpperCase()==='PAGE';
  const source=rssRuntimeSource(feed);
  let vm:SourceRuntime|undefined;
  const scriptRequest=async(value:TextRequest)=>{const response=await request(value);if(!source.loginCheckJs&&response.status!==undefined&&(response.status<200||response.status>=300))throw new Error(`订阅获取失败（HTTP ${response.status}）`);return response;};
  const runtime=async()=>{if(!vm){const {SourceRuntime}=await import('./source-runtime');vm=new SourceRuntime(source,{baseUrl:feed.url,page,key:search?.key,trace:rssTrace(phase,signal,execution),ephemeral:session.session,rssCookie:session.cookie},scriptRequest);await initializeRssRuntime(vm,rules?.jsLib);stopped(signal);}return vm;};
  const stop=(notice:string):RssListPage=>({sourceName,articles:[],next:null,notice});
  try{
    const configured=!!source.header||!!rules?.jsLib||!!source.loginUrl||!!source.loginCheckJs||!!source.enabledCookieJar||!!session.session.state?.['source:loginHeader']||dynamicRssUrl(template)||/,\s*\{/.test(template);
    const outgoing=configured?await resolveRssRequest(await runtime(),template,requestBase):{url:address(template,requestBase)},url=outgoing.url,key=rssRequestKey(outgoing),requestKeys=cursor?.requestKeys??[];
    stopped(signal);if(requestKeys.includes(key)||!cursor?.requestKeys&&visited.includes(url))return stop('已停止重复地址的分页');
    const received=await request({...outgoing,sourceKey:source.bookSourceUrl}),response=source.loginCheckJs?await(await runtime()).checkResponse(received):received,responseUrl=address(response.url||url),responseKey=rssRequestKey(outgoing,responseUrl);stopped(signal);
    if(response.status!==undefined&&(response.status<200||response.status>=300))throw new Error(`订阅获取失败（HTTP ${response.status}）`);
    if(requestKeys.includes(responseKey)||!cursor?.requestKeys&&visited.includes(responseUrl))return stop('已停止重定向到已读取地址的分页');
    let articles:FeedArticle[]=[],notice='',name=sourceName;
    if(!rules?.ruleArticles){
      const result=parseFeedArticles(response.body,feed.url,responseUrl,feed.name);articles=result.articles;name=result.sourceName;
    }else{
      const engine=await runtime();await engine.setPage(responseUrl,response.body);
      const rule=String(rules.ruleArticles).trim(),reverse=rule.startsWith('-');
      const nodes=await engine.rule(response.body,reverse?rule.slice(1):rule,true);
      if(!Array.isArray(nodes))throw new Error('文章列表规则没有返回列表');
      if(nodes.length>RSS_ARTICLE_LIMIT)notice=`本页仅处理前 ${RSS_ARTICLE_LIMIT} 项`;
      for(const node of nodes.slice(0,RSS_ARTICLE_LIMIT)){
        stopped(signal);
        const title=htmlText(String(await engine.rule(node,String(rules.ruleTitle))||''));
        const link=String(await engine.rule(node,String(rules.ruleLink))||'').trim();
        const articleUrl=httpUrl(link,responseUrl);if(!title||!articleUrl)continue;
        const rich=rssRichContent(rules.ruleDescription?String(await engine.rule(node,String(rules.ruleDescription))||''):'',responseUrl),content=rich.text;
        const pubDate=rules.rulePubDate?htmlText(String(await engine.rule(node,String(rules.rulePubDate))||'')):'';
        const image=rules.ruleImage?rssImageUrl(String(await engine.rule(node,String(rules.ruleImage))||''),responseUrl):'';
        articles.push({sourceUrl:feed.url,sourceName,url:articleUrl,title,content,...rich.html?{contentHtml:rich.html}:{},...pubDate?{pubDate}:{},...image?{image}:{}});
      }
      if(reverse)articles.reverse();
    }
    if(!articles.length){await session.commit();return {...stop(page>1?'已停止没有文章的分页':notice),sourceName:name};}
    const keys=new Set(cursor?.articleKeys??[]),fresh:FeedArticle[]=[];
    for(const article of articles){const key=article.url||JSON.stringify([article.title,article.content]);if(keys.has(key))continue;if(keys.size>=RSS_ARTICLE_LIMIT)break;keys.add(key);fresh.push(article);}
    if(!fresh.length)return {...stop(keys.size>=RSS_ARTICLE_LIMIT?`已达到 ${RSS_ARTICLE_LIMIT} 篇文章上限`:'已停止没有新增文章的分页'),sourceName:name};
    let next:RssListCursor|null=null;
    if(keys.size>=RSS_ARTICLE_LIMIT)notice=`已达到 ${RSS_ARTICLE_LIMIT} 篇文章上限`;
    else if(rules?.ruleNextPage){
      const raw=pageMode?template:String(await vm!.rule(response.body,String(rules.ruleNextPage))||'').trim();
      if(raw){
        let nextUrl:string|null=null;try{nextUrl=pageMode?template:rssUrlTemplate(raw,responseUrl);}catch{}
        const seen=[...new Set([...visited,url,responseUrl])],seenRequests=[...new Set([...requestKeys,key,responseKey])];
        if(!nextUrl)notice='下一页不是有效的 HTTP 或 HTTPS 地址';
        else if(!configured&&!dynamicRssUrl(nextUrl)&&!/,\s*\{/.test(nextUrl)&&seen.includes(address(nextUrl)))notice='已停止重复地址的分页';
        else if(page>=RSS_PAGE_LIMIT)notice=`已达到 ${RSS_PAGE_LIMIT} 页上限`;
        else next={url:pageMode?url:nextUrl,page:page+1,visited:seen,requestKeys:seenRequests,articleKeys:[...keys],...pageMode?{template}:{baseUrl:responseUrl},...search?{search}:{}};
      }
    }
    stopped(signal);await session.commit();return {sourceName:name,articles:fresh,next,notice};
  }finally{await vm?.close();}
}
