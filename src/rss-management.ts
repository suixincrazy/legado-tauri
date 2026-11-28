import type {Feed} from './model';

export function parseFeedGroups(value:string){return [...new Set(value.split(/\r?\n/).map(group=>group.trim()).filter(Boolean))];}
export function feedGroups(feeds:Feed[]){return [...new Set(feeds.flatMap(feed=>feed.groups||[]))].sort((a,b)=>a.localeCompare(b));}
export function sortFeeds(feeds:Feed[]){return [...feeds].sort((a,b)=>(a.order??Infinity)-(b.order??Infinity)||(a.id<b.id?-1:a.id>b.id?1:0));}
export function visibleFeeds(feeds:Feed[],group='all'){
  return sortFeeds(feeds).filter(feed=>feed.enabled!==false&&(group==='all'||(group==='ungrouped'?!feed.groups?.length:group.startsWith('group:')&&feed.groups?.includes(group.slice(6)))));
}

export type FeedScope='all'|'enabled'|'disabled'|'ungrouped'|`group:${string}`;
export type FeedBatchAction={type:'enable'|'disable'}|{type:'addGroup'|'removeGroup';group:string};
export function inFeedScope(feed:Feed,scope:FeedScope,query=''){
  const text=query.trim().toLowerCase();
  if(text&&![feed.name,feed.url,...feed.groups||[]].some(value=>value.toLowerCase().includes(text)))return false;
  switch(scope){
    case 'all':return true;
    case 'enabled':return feed.enabled!==false;
    case 'disabled':return feed.enabled===false;
    case 'ungrouped':return !feed.groups?.length;
    default:return feed.groups?.includes(scope.slice(6))===true;
  }
}
