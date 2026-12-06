import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { defaultSearchOptions, groupSearchResults, mergeSearchResults, searchOriginCount, searchSources } from './search-model';
import type { SearchResult, Source } from './model';
const result: SearchResult = { name:'书名',author:'作者',url:'https://example.org/1',sourceUrl:'one',sourceName:'源一',category:'奇幻' };
describe('search scope and results',()=>{
  it('restricts search to enabled sources in selected groups or explicit sources',()=>{
    const sources: Source[]=[{bookSourceUrl:'one',bookSourceName:'一',bookSourceGroup:'甲,乙'},{bookSourceUrl:'two',bookSourceName:'二',bookSourceGroup:'甲',enabled:false},{bookSourceUrl:'three',bookSourceName:'三',bookSourceGroup:'丙'}];
    expect(searchSources(sources,{...defaultSearchOptions,scope:'groups',selected:['乙']})).toEqual([sources[0]]);
    expect(searchSources(sources,{...defaultSearchOptions,scope:'sources',selected:['two','three']})).toEqual([sources[2]]);
    expect(searchSources(sources,defaultSearchOptions,sources[1])).toEqual([sources[1]]);
  });
  it('deduplicates repeated pages without discarding alternatives from other sources',()=>{
    const other={...result,sourceUrl:'two',sourceName:'源二'};
    const merged=mergeSearchResults([result],[{...result,intro:'updated'},other]);
    expect(merged).toHaveLength(2);expect(merged[0].intro).toBe('updated');
    expect(groupSearchResults(merged,'书',defaultSearchOptions)).toEqual([merged]);
  });
  it('includes name, author and category substrings in precise search and applies exclusions first',()=>{
    expect(groupSearchResults([result],'书',{...defaultSearchOptions,precise:true})).toEqual([[result]]);
    expect(groupSearchResults([result],'作者',{...defaultSearchOptions,precise:true})).toHaveLength(1);
    expect(groupSearchResults([result],'奇幻',{...defaultSearchOptions,precise:true})).toHaveLength(1);
    expect(groupSearchResults([result],'无关',{...defaultSearchOptions,precise:true})).toEqual([]);
    expect(groupSearchResults([{...result,category:'FANTASY'}],'',{...defaultSearchOptions,exclusions:'fantasy\n排除词'})).toEqual([]);
  });
  it('ranks exact name or author, category, partial name or author, then other results',()=>{
    const items=[{...result,name:'Unrelated',author:'Other',category:''},{...result,name:'Partial Public',author:'Other',category:''},{...result,name:'Category match',author:'Other',category:'Public,Fantasy'},{...result,name:'Exact author',author:'Public'},{...result,name:'Public',author:'Other'}];
    expect(groupSearchResults(items,' public ',defaultSearchOptions).map(g=>g[0].name)).toEqual(['Exact author','Public','Category match','Partial Public','Unrelated']);
    expect(items.map(i=>i.name)).toEqual(['Unrelated','Partial Public','Category match','Exact author','Public']);
  });
  it('promotes matching groups by distinct sources without counting alternate URLs twice',()=>{
    const first={...result,name:'First Public'},second={...result,name:'Second Public'};
    const urls=[first,{...first,url:first.url+'/other'},second,{...second,sourceUrl:'two'}];
    expect(groupSearchResults(urls,'Public',defaultSearchOptions).map(g=>g[0].name)).toEqual(['Second Public','First Public']);
    expect(searchOriginCount(urls.slice(0,2))).toBe(1);
    expect(groupSearchResults(urls,'Public',defaultSearchOptions)[1]).toEqual(urls.slice(0,2));
    expect(groupSearchResults(urls,'unmatched',defaultSearchOptions).map(g=>g[0].name)).toEqual(['First Public','Second Public']);
  });
  it('re-ranks completed pages while retaining stable ties, precise filters and every origin',()=>{
    const first={...result,name:'Alpha',url:'/alpha'},second={...result,name:'Beta',author:'Public',url:'/beta'};
    const initial=[first,second,{...result,name:'Gamma',author:'Public',url:'/gamma'}];
    const more=mergeSearchResults(initial,[{...second,sourceUrl:'two'},{...first,category:'Public'}]);
    expect(groupSearchResults(more,'Public',defaultSearchOptions).map(g=>g[0].name)).toEqual(['Beta','Gamma','Alpha']);
    expect(groupSearchResults(more,'Public',{...defaultSearchOptions,precise:true,exclusions:'beta'}).map(g=>g[0].name)).toEqual(['Gamma','Alpha']);
    expect(groupSearchResults(more,'', {...defaultSearchOptions,precise:true}).map(g=>g[0].name)).toEqual(['Alpha','Beta','Gamma']);
  });
  it('uses the best matching category across a group without rewriting its original fields',()=>{
    const plain={...result,name:'Shared',category:'Other'},match={...plain,category:'PUBLIC',sourceUrl:'two'};
    const partial={...result,name:'Partial Public',category:''};
    expect(groupSearchResults([partial,plain,match],'Public',defaultSearchOptions)).toEqual([[plain,match],[partial]]);
    expect(groupSearchResults([plain,match],'Public',{...defaultSearchOptions,precise:true})).toEqual([[match]]);
  });
});
