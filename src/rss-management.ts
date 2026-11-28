import type {Feed} from './model';

export function parseFeedGroups(value:string){return [...new Set(value.split(/\r?\n/).map(group=>group.trim()).filter(Boolean))];}
export function feedGroups(feeds:Feed[]){return [...new Set(feeds.flatMap(feed=>feed.groups||[]))].sort((a,b)=>a.localeCompare(b));}
export function visibleFeeds(feeds:Feed[],group='all'){
  return feeds.filter(feed=>feed.enabled!==false&&(group==='all'||(group==='ungrouped'?!feed.groups?.length:group.startsWith('group:')&&feed.groups?.includes(group.slice(6)))));
}
