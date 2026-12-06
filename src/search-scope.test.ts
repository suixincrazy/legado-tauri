import 'fake-indexeddb/auto';
import {expect,it} from 'vitest';
import {defaultSearchOptions,resolveSearchScope,sameSearchScope} from './search-model';
import type {Source} from './model';

const sources:Source[]=[
 {bookSourceUrl:'z',bookSourceName:'Zulu',bookSourceGroup:'Shared,Last',customOrder:9},
 {bookSourceUrl:'a',bookSourceName:'Alpha',bookSourceGroup:'First,Shared',customOrder:1},
 {bookSourceUrl:'b',bookSourceName:'Beta',bookSourceGroup:'Shared',customOrder:1},
 {bookSourceUrl:'off',bookSourceName:'Disabled',bookSourceGroup:'Disabled',enabled:false,customOrder:-1},
];
it('orders eligible sources by custom order, retaining stable ties and unique URLs',()=>{
 const input=[...sources,sources[1]],before=JSON.stringify(input);
 expect(resolveSearchScope(input,defaultSearchOptions).sources.map(s=>s.bookSourceUrl)).toEqual(['a','b','z']);expect(JSON.stringify(input)).toBe(before);
});
it('removes unavailable groups while retaining every matching enabled source once',()=>{
 const options={...defaultSearchOptions,scope:'groups' as const,selected:['Missing','Shared','Disabled','First','Shared']};
 const result=resolveSearchScope(sources,options);expect(result.options).toEqual({...options,selected:['Shared','First']});expect(result.sources.map(s=>s.bookSourceUrl)).toEqual(['a','b','z']);
});
it('removes disabled and deleted selected sources without expanding a surviving range',()=>{
 const options={...defaultSearchOptions,scope:'sources' as const,selected:['z','off','deleted']};
 expect(resolveSearchScope(sources,options)).toEqual({options:{...options,selected:['z']},sources:[sources[0]]});
});
it('falls back to all enabled sources when no selection remains',()=>{
 for(const scope of ['groups','sources'] as const)for(const selected of [[],['Missing'],['Disabled']]){
  const result=resolveSearchScope(sources,{...defaultSearchOptions,scope,selected});expect(result.options).toEqual(defaultSearchOptions);expect(result.sources.map(s=>s.bookSourceUrl)).toEqual(['a','b','z']);
 }
});
it('keeps explicit targets independent of saved scope and enabled status',()=>{
 const options={...defaultSearchOptions,scope:'groups' as const,selected:['Missing']};
 expect(resolveSearchScope(sources,options,sources[3])).toEqual({options,sources:[sources[3]]});
});
it('keeps precision, markers and exclusions while cleaning empty libraries',()=>{
 const options={...defaultSearchOptions,precise:true,markRead:false,exclusions:'Private word',scope:'sources' as const,selected:['a']};
 expect(resolveSearchScope([],options)).toEqual({options:{...options,scope:'all',selected:[]},sources:[]});
});
it('retains unchanged scope and compares selection membership without reordering writes',()=>{
 const options={...defaultSearchOptions,scope:'sources' as const,selected:['a','z']};expect(resolveSearchScope(sources,options).options).toBe(options);
 expect(sameSearchScope(options,{...options,selected:['z','a']})).toBe(true);expect(sameSearchScope(options,{...options,selected:['a']})).toBe(false);
});
