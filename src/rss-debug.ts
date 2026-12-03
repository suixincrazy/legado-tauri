import type {Feed} from './model';
import {loadRssCategories,type RssCategory} from './rss-categories';
import {loadRssPage,type RssListCursor,type RssListPage} from './rss-rule-list';
import {loadRssContent} from './rss-rule-content';
import {rssUrlTemplate} from './rss-url';
import {checkSourceCancelled,type SourceExecution,type SourceEvent} from './source-trace';
import type {RuntimeSession} from './source-runtime';

export type RssDebugTarget='categories'|'list'|'search'|'content';
export type RssDebugResult={categories?:RssCategory[];list?:RssListPage;content?:{body:string;pages:number}};
export type RssDebugEntry={id:number;kind:'response'|'rule'|'log'|'result'|'error';title:string;text:string;time:number};
export const RSS_DEBUG_ENTRY_LIMIT=200,RSS_DEBUG_TEXT_LIMIT=16000;
export function rssDebugEntry(id:number,kind:RssDebugEntry['kind'],title:string,text:string):RssDebugEntry{
  return {id,kind,title:title.slice(0,300),text:text.length>RSS_DEBUG_TEXT_LIMIT?text.slice(0,RSS_DEBUG_TEXT_LIMIT)+'\n[预览已截断]':text,time:Date.now()};
}
export function rssDebugEvent(id:number,event:SourceEvent):RssDebugEntry{
  if(event.type==='response')return rssDebugEntry(id,'response',`${event.phase==='content'?'正文':'列表/分类'}响应 ${event.status??''} ${event.url}`,event.body);
  if(event.type==='rule')return rssDebugEntry(id,'rule',event.rule,event.value);
  return rssDebugEntry(id,'log',event.type==='log'?'脚本日志':event.name,event.type==='log'?event.text:event.value);
}
export async function debugRssSource(feed:Feed,target:RssDebugTarget,input:string,execution:SourceExecution&{session?:RuntimeSession}={},cursor:RssListCursor|null=null):Promise<RssDebugResult>{
  checkSourceCancelled(execution.signal);
  const options={ephemeral:execution.session??{},onEvent:execution.onEvent},value=input.trim();
  if(target==='categories')return {categories:await loadRssCategories(feed,execution.signal,options)};
  if(target==='list'||target==='search')return {list:await loadRssPage(feed,cursor,execution.signal,target==='list'?value||undefined:undefined,target==='search'?value:undefined,options)};
  if(target==='content'){
    if(!value)throw new Error('请输入正文地址');
    const url=rssUrlTemplate(value,feed.url);
    return {content:await loadRssContent(feed,{sourceUrl:feed.url,sourceName:feed.name,url,title:'调试文章',content:''},execution.signal,options)};
  }
  throw new Error('未知的订阅调试目标');
}
