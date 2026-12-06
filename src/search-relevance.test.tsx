import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {BookSearch} from './BookSearch';
import {searchSource} from './sources';
import {defaultSearchOptions} from './search-model';
import * as storage from './storage';
import type {Source,SearchResult} from './model';
import fixture from '../scripts/fixtures/search-relevance.json';

vi.mock('./sources',()=>({searchSource:vi.fn()}));
vi.mock('./ui',()=>({Cover:()=>null}));
let root:ReturnType<typeof createRoot>,host:HTMLElement,toolbar:HTMLElement;
const sources:Source[]=Object.keys(fixture).map(name=>({bookSourceUrl:'https://public.test/'+name,bookSourceName:name}));
const choose=vi.fn();
const items=(source:Source,page:number):SearchResult[]=>((fixture as any)[source.bookSourceName][page]||[]).map((row:any)=>({...row,url:source.bookSourceUrl+'/'+row.id,sourceUrl:source.bookSourceUrl,sourceName:source.bookSourceName}));
const names=()=>[...host.querySelectorAll('.original-search-result h3>span')].map(n=>n.textContent);
async function click(label:string){await act(async()=>{const b=[...document.querySelectorAll<HTMLButtonElement>('button')].find(n=>n.getAttribute('aria-label')===label||n.textContent===label);expect(b).toBeDefined();b!.click();});}
async function mount(){await act(async()=>root.render(<BookSearch sources={sources} books={[]} prefill="Public" manage={()=>{}} choose={choose} open={()=>{}} notify={()=>{}}/>));await vi.waitFor(async()=>{await act(async()=>{});expect(toolbar.querySelector('form')).not.toBeNull();});}
beforeEach(async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;host=document.createElement('div');toolbar=document.createElement('div');toolbar.id='search-toolbar';document.body.append(host,toolbar);root=createRoot(host);
 await storage.put('settings','searchOptions',defaultSearchOptions);await storage.put('settings','searchHistory',[]);
 vi.mocked(searchSource).mockImplementation(async(source,_key,_explore,_url,page)=>items(source,page||1));
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();toolbar.remove();vi.resetAllMocks();delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;});

it('ranks asynchronous results and counts sources while retaining alternate URLs in the chooser',async()=>{
 let finish!:(v:SearchResult[])=>void;const beta=new Promise<SearchResult[]>(resolve=>{finish=resolve;});
 vi.mocked(searchSource).mockImplementation(async(source)=>source===sources[1]?beta:items(source,1));
 await mount();await click('开始搜索');expect(names()).toEqual(['Public','By writer','Tagged','Partial Public','Other early']);
 await act(async()=>finish(items(sources[1],1)));expect(names()).toEqual(['Public','By writer','Tagged','Partial Public','Public companion','Other early']);
 const partial=[...host.querySelectorAll<HTMLButtonElement>('.original-search-result')].find(n=>n.querySelector('h3>span')?.textContent==='Partial Public')!;
 expect(partial.querySelector('.origin-badge')?.textContent).toBe('1');await act(async()=>partial.click());
 const choices=host.querySelectorAll<HTMLButtonElement>('[aria-label="选择书源"] .setting-row');expect(choices).toHaveLength(2);
 await act(async()=>choices[1].click());expect(choose.mock.calls[0][0].url).toBe(sources[0].bookSourceUrl+'/partial-alternate');
});
it('re-ranks pages and precise matches, preserves origins and restores saved search settings',async()=>{
 await mount();await click('开始搜索');await click('加载下一页');
 expect(names()).toEqual(['Public','By writer','New exact','Tagged','Partial Public','Public companion','Other early']);
 const partial=[...host.querySelectorAll('.original-search-result')].find(n=>n.querySelector('h3>span')?.textContent==='Partial Public')!;expect(partial.querySelector('.origin-badge')?.textContent).toBe('2');
 await click('搜索菜单');await act(async()=>{const label=[...host.querySelectorAll('label')].find(n=>n.textContent==='精准搜索')!;(label.querySelector('input') as HTMLInputElement).click();});
 expect(names()).toEqual(['Public','By writer','New exact','Tagged','Partial Public','Public companion']);
 expect(await storage.preference('searchOptions',defaultSearchOptions)).toEqual({...defaultSearchOptions,precise:true});
 const saved=await storage.backupData();await storage.put('settings','searchOptions',defaultSearchOptions);await storage.restoreData(saved);
 await act(async()=>root.render(<span>Closed</span>));await mount();await click('开始搜索');expect(names()).not.toContain('Other early');expect(names()).toContain('Tagged');
});
it('keeps completed ranked results when a later page is canceled and retries that page',async()=>{
 await mount();await click('开始搜索');let finish!:(v:SearchResult[])=>void;const pending=new Promise<SearchResult[]>(resolve=>{finish=resolve;});
 vi.mocked(searchSource).mockReturnValue(pending);await click('加载下一页');const signals=vi.mocked(searchSource).mock.calls.slice(-2).map(c=>c[5]!.signal!);await click('停止搜索');expect(signals.every(s=>s.aborted)).toBe(true);
 await act(async()=>finish([{...items(sources[0],1)[0],name:'Stale',url:'/stale'}]));expect(names()).toEqual(['Public','By writer','Tagged','Partial Public','Public companion','Other early']);
 vi.mocked(searchSource).mockImplementation(async(source,_key,_explore,_url,page)=>items(source,page||1));await click('加载下一页');expect(vi.mocked(searchSource).mock.calls.slice(-2).every(c=>c[4]===2)).toBe(true);expect(names()).toContain('New exact');
});
