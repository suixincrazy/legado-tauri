import type {Feed,Source} from './model';
import {rssSourceSupport} from './rule-subscription-import';
import {fetchText,type TextRequest} from './network';
import {httpUrl,parseFeedArticles,type FeedArticle} from './rss-favorites';
import {htmlText} from './import';
import {rssCategoryAddress} from './rss-categories';

export const RSS_PAGE_LIMIT=20,RSS_ARTICLE_LIMIT=1000;
export type RssListCursor={url:string;page:number;visited:string[]};
export type RssListPage={sourceName:string;articles:FeedArticle[];next:RssListCursor|null;notice:string};
export function mergeRssArticles(current:FeedArticle[],incoming:FeedArticle[]){
  const result=current.slice(0,RSS_ARTICLE_LIMIT),keys=new Set(result.filter(a=>a.url).map(a=>JSON.stringify([a.sourceUrl,a.url])));
  for(const article of incoming){const key=JSON.stringify([article.sourceUrl,article.url]);if(article.url&&keys.has(key))continue;if(result.length===RSS_ARTICLE_LIMIT)break;result.push(article);if(article.url)keys.add(key);}
  return result;
}
const stopped=(signal?:AbortSignal)=>{if(signal?.aborted)throw new DOMException('加载已停止','AbortError');};
function address(value:string,base?:string){const url=httpUrl(value,base);if(!url)throw new Error('文章列表地址必须是 HTTP 或 HTTPS');const parsed=new URL(url);if(parsed.username||parsed.password)throw new Error('文章列表地址不能包含账号密码');parsed.hash='';return parsed.href;}
export async function loadRssPage(feed:Feed,cursor:RssListCursor|null=null,signal?:AbortSignal,categoryUrl?:string):Promise<RssListPage>{
  stopped(signal);const unsupported=rssSourceSupport(feed);if(unsupported)throw new Error(unsupported);
  const url=address(cursor?.url||(categoryUrl?rssCategoryAddress(categoryUrl,feed.url):feed.url)),page=cursor?.page??1,visited=cursor?.visited??[];
  if(!Number.isInteger(page)||page<1||page>RSS_PAGE_LIMIT||visited.includes(url))throw new Error('订阅分页已到上限或遇到重复地址');
  const request=async(value:TextRequest)=>{stopped(signal);const response=await fetchText({...value,url:address(value.url),cookieJar:false},signal);stopped(signal);if(response.status!==undefined&&(response.status<200||response.status>=300))throw new Error(`订阅获取失败（HTTP ${response.status}）`);return response;};
  const response=await request({url});const responseUrl=address(response.url||url);stopped(signal);
  if(visited.includes(responseUrl))throw new Error('订阅分页重定向到已读取的地址');
  if(!feed.legacy?.ruleArticles){const result=parseFeedArticles(response.body,feed.url,responseUrl,feed.name);return {...result,articles:result.articles.slice(0,RSS_ARTICLE_LIMIT),next:null,notice:result.articles.length>RSS_ARTICLE_LIMIT?`仅显示前 ${RSS_ARTICLE_LIMIT} 篇文章`:''};}
  const rules=feed.legacy,sourceName=feed.name||String(rules.sourceName||'订阅');
  const source:Source={bookSourceUrl:'rss:'+feed.url,bookSourceName:sourceName,enabledCookieJar:false};
  const {SourceRuntime}=await import('./source-runtime');
  const vm=new SourceRuntime(source,{baseUrl:responseUrl,page,trace:{signal,phase:'explore'}},request);
  try{
    await vm.initialize();stopped(signal);await vm.setPage(responseUrl,response.body);
    const rule=String(rules.ruleArticles).trim(),reverse=rule.startsWith('-');
    const nodes=await vm.rule(response.body,reverse?rule.slice(1):rule,true);
    if(!Array.isArray(nodes))throw new Error('文章列表规则没有返回列表');
    const articles:FeedArticle[]=[];let notice=nodes.length>RSS_ARTICLE_LIMIT?`本页仅处理前 ${RSS_ARTICLE_LIMIT} 项`:'';
    const selected=nodes.slice(0,RSS_ARTICLE_LIMIT);
    for(const node of selected){
      stopped(signal);
      const title=htmlText(String(await vm.rule(node,String(rules.ruleTitle))||''));
      const link=String(await vm.rule(node,String(rules.ruleLink))||'').trim();
      const articleUrl=httpUrl(link,responseUrl);if(!title||!articleUrl)continue;
      const content=rules.ruleDescription?htmlText(String(await vm.rule(node,String(rules.ruleDescription))||'')):'';
      const pubDate=rules.rulePubDate?htmlText(String(await vm.rule(node,String(rules.rulePubDate))||'')):'';
      articles.push({sourceUrl:feed.url,sourceName,url:articleUrl,title,content,...pubDate?{pubDate}:{}});
    }
    if(reverse)articles.reverse();
    let next:RssListCursor|null=null;
    if(rules.ruleNextPage&&nodes.length){
      const raw=String(await vm.rule(response.body,String(rules.ruleNextPage))||'').trim();
      if(raw){
        const nextUrl=httpUrl(raw,responseUrl),seen=[...new Set([...visited,url,responseUrl])];
        if(!nextUrl)notice='下一页不是有效的 HTTP 或 HTTPS 地址';
        else if(seen.includes(address(nextUrl)))notice='已停止重复地址的分页';
        else if(page>=RSS_PAGE_LIMIT)notice=`已达到 ${RSS_PAGE_LIMIT} 页上限`;
        else next={url:address(nextUrl),page:page+1,visited:seen};
      }
    }
    stopped(signal);return {sourceName,articles:mergeRssArticles([],articles),next,notice};
  }finally{await vm.close();}
}
