import type { SearchResult, Source } from './model';
import { sourceGroups } from './source-management';

export type SearchOptions = { precise: boolean; markRead: boolean; exclusions: string; scope: 'all' | 'groups' | 'sources'; selected: string[] };
export const defaultSearchOptions: SearchOptions = { precise: false, markRead: true, exclusions: '', scope: 'all', selected: [] };
export function searchSources(sources: Source[], options: SearchOptions, target?: Source | null) {
  if (target) return [target];
  return sources.filter(source => source.enabled !== false && (options.scope === 'all' || (options.scope === 'sources' ? options.selected.includes(source.bookSourceUrl) : sourceGroups(source).some(group => options.selected.includes(group)))));
}
export function mergeSearchResults(current: SearchResult[], incoming: SearchResult[]) {
  const map = new Map(current.map(item => [JSON.stringify([item.sourceUrl, item.url]), item]));
  for (const item of incoming) map.set(JSON.stringify([item.sourceUrl, item.url]), item);
  return [...map.values()];
}
export function searchOriginCount(results: readonly SearchResult[]) { return new Set(results.map(item=>item.sourceUrl)).size; }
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
