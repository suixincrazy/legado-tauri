import type { SearchResult, Source } from './model';
import { sourceGroups } from './source-management';

export type SearchOptions = { precise: boolean; markRead: boolean; exclusions: string; scope: 'all' | 'groups' | 'sources'; selected: string[] };
export const defaultSearchOptions: SearchOptions = { precise: false, markRead: true, exclusions: '', scope: 'all', selected: [] };
export function sameSearchScope(a:SearchOptions,b:SearchOptions) { return a.scope===b.scope&&a.selected.length===b.selected.length&&a.selected.every(value=>b.selected.includes(value)); }
export function resolveSearchScope(sources:Source[],options:SearchOptions,target?:Source|null) {
  if(target)return {options,sources:[target]};
  const enabled=[...new Map(sources.filter(source=>source.enabled!==false).map(source=>[source.bookSourceUrl,source])).values()].sort((a,b)=>(Number(a.customOrder)||0)-(Number(b.customOrder)||0));
  const available=new Set(options.scope==='sources'?enabled.map(source=>source.bookSourceUrl):enabled.flatMap(sourceGroups));
  const selected=options.scope==='all'?[]:[...new Set(options.selected)].filter(value=>available.has(value));
  const next:SearchOptions={...options,scope:selected.length?options.scope:'all',selected};
  return {options:sameSearchScope(options,next)?options:next,sources:enabled.filter(source=>next.scope==='all'||(next.scope==='sources'?selected.includes(source.bookSourceUrl):sourceGroups(source).some(group=>selected.includes(group))))};
}
export function searchSources(sources: Source[], options: SearchOptions, target?: Source | null) {
  return resolveSearchScope(sources,options,target).sources;
}
export function mergeSearchResults(current: SearchResult[], incoming: SearchResult[]) {
  const map = new Map(current.map(item => [JSON.stringify([item.sourceUrl, item.url]), item]));
  for (const item of incoming) map.set(JSON.stringify([item.sourceUrl, item.url]), item);
  return [...map.values()];
}
export function searchOriginCount(results: readonly SearchResult[]) { return new Set(results.map(item=>item.sourceUrl)).size; }
export function searchSourceSections(groups:SearchResult[][],sources:Source[]) {
  const sections=new Map<string,{sourceUrl:string;sourceName:string;items:SearchResult[]}>();
  for(const item of groups.flat()) {
    let section=sections.get(item.sourceUrl);
    if(!section){section={sourceUrl:item.sourceUrl,sourceName:sources.find(source=>source.bookSourceUrl===item.sourceUrl)?.bookSourceName||item.sourceName||item.sourceUrl,items:[]};sections.set(item.sourceUrl,section);}
    section.items.push(item);
  }
  const order=new Map(sources.map((source,index)=>[source.bookSourceUrl,index]));
  return [...sections.values()].sort((a,b)=>(order.get(a.sourceUrl)??sources.length)-(order.get(b.sourceUrl)??sources.length));
}
export function groupSearchResults(results: SearchResult[], query: string, options: SearchOptions) {
  const normalize = (value: string) => value.trim().toLocaleLowerCase();
  const key=normalize(query);
  const rank=(item:SearchResult)=>{
    const name=normalize(item.name),author=normalize(item.author);
    if(!key)return 3;
    if(name===key||author===key)return 0;
    if(normalize(item.category||'').includes(key))return 1;
    return name.includes(key)||author.includes(key)?2:3;
  };
  const filters = options.exclusions.split('\n').map(normalize).filter(Boolean);
  const groups = new Map<string, {items:SearchResult[];rank:number;order:number}>();
  for (const item of results) {
    const relevance=rank(item);
    if (options.precise && key && relevance===3) continue;
    if (filters.some(word => normalize(`${item.name}\n${item.author}\n${item.category || ''}`).includes(word))) continue;
    const identity = JSON.stringify([normalize(item.name), normalize(item.author)]);
    const group=groups.get(identity);
    if(group){group.items.push(item);group.rank=Math.min(group.rank,relevance);}
    else groups.set(identity,{items:[item],rank:relevance,order:groups.size});
  }
  return [...groups.values()].sort((a,b)=>a.rank-b.rank||(a.rank<3?searchOriginCount(b.items)-searchOriginCount(a.items):0)||a.order-b.order).map(group=>group.items);
}
