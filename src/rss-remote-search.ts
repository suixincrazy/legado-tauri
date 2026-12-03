import type {Feed} from './model';
import {rssUrlTemplate} from './rss-url';

export const RSS_SEARCH_LIMIT=256;
export const hasRssSearch=(feed:Feed)=>typeof feed.legacy?.searchUrl==='string'&&!!feed.legacy.searchUrl.trim();
export function rssSearchQuery(value:string){
  const query=value.trim();if(!query)throw new Error('请输入文章关键词');
  if(query.length>RSS_SEARCH_LIMIT)throw new Error(`文章关键词不能超过 ${RSS_SEARCH_LIMIT} 个字符`);
  return query;
}
export function rssSearchTemplate(feed:Feed){
  if(!hasRssSearch(feed))throw new Error('此订阅源没有有效的远程搜索地址');
  return rssUrlTemplate(String(feed.legacy!.searchUrl),feed.url);
}
