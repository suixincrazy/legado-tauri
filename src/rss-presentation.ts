import type {Feed} from './model';

export const rssArticleStyles=['图文列表','大图列表','双列网格','瀑布流','三列网格'] as const;
export type RssArticleStyle=0|1|2|3|4;
export function validRssArticleStyle(value:unknown):value is RssArticleStyle{return typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<rssArticleStyles.length;}
export function rssArticleStyle(feed?:Feed|null):RssArticleStyle{
  const value=feed?.articleStyle??feed?.legacy?.articleStyle;
  return validRssArticleStyle(value)?value:0;
}
export function rssImageUrl(value:string,base?:string){
  if(!value.trim()||value.length>8192)return '';
  try{const url=new URL(value.trim(),base);return /^https?:$/.test(url.protocol)&&!url.username&&!url.password?url.href:'';}catch{return '';}
}
