import type {Feed} from './model';
import type {SharedFile} from './sharing';
import {validRssArticleStyle} from './rss-presentation';

export function validateFeedDocument(value:unknown):Feed[]{
  const data=value as {format?:unknown;version?:unknown;feeds?:unknown};
  if(!data||data.format!=='legado-feeds'||data.version!==1||!Array.isArray(data.feeds)||!data.feeds.length)throw new Error('请选择新版订阅源文件（legado-feeds，版本 1）');
  const ids=new Set<string>();
  for(const feed of data.feeds){
    if(!feed||typeof feed!=='object'||Array.isArray(feed)||typeof feed.id!=='string'||!feed.id.trim()||typeof feed.name!=='string'||!feed.name.trim()||typeof feed.url!=='string'||!feed.url.trim())throw new Error('订阅源的标识、名称或地址无效');
    if(ids.has(feed.id))throw new Error('文件包含重复的订阅源标识');ids.add(feed.id);
    if(feed.enabled!==undefined&&typeof feed.enabled!=='boolean')throw new Error('订阅源启用状态无效');
    if(feed.order!==undefined&&(!Number.isSafeInteger(feed.order)||feed.order<0))throw new Error('订阅源顺序无效');
    if(feed.articleStyle!==undefined&&!validRssArticleStyle(feed.articleStyle))throw new Error('文章布局无效');
    if(feed.groups!==undefined&&(!Array.isArray(feed.groups)||feed.groups.some((g:unknown)=>typeof g!=='string'||!g.trim()||g.trim()!==g||/[\r\n]/.test(g))||new Set(feed.groups).size!==feed.groups.length))throw new Error('订阅源分组无效');
    if(feed.legacy!==undefined&&(!feed.legacy||typeof feed.legacy!=='object'||Array.isArray(feed.legacy)||typeof feed.legacy.sourceUrl!=='string'))throw new Error('订阅源规则对象无效');
  }
  return data.feeds as Feed[];
}
export function feedExport(feeds:Feed[]):SharedFile{
  const data={format:'legado-feeds',version:1,feeds};validateFeedDocument(data);
  return {name:'legado-subscriptions.json',mime:'application/json',text:JSON.stringify(data,null,2)};
}
