import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {BookSearch} from './BookSearch';
import {searchSource} from './sources';
import {defaultSearchOptions} from './search-model';
import type {Source,SearchResult} from './model';
import * as storage from './storage';

vi.mock('./sources',()=>({searchSource:vi.fn()}));vi.mock('./ui',()=>({Cover:()=>null}));
const sources:Source[]=[{bookSourceUrl:'https://z.test',bookSourceName:'Zulu',bookSourceGroup:'Last',customOrder:9},{bookSourceUrl:'https://a.test',bookSourceName:'Alpha',bookSourceGroup:'First',customOrder:1},{bookSourceUrl:'https://off.test',bookSourceName:'Disabled',bookSourceGroup:'Disabled',enabled:false}];
let host:HTMLElement,toolbar:HTMLElement,root:ReturnType<typeof createRoot>;const notify=vi.fn();
const result=(source:Source):SearchResult=>({name:source.bookSourceName,author:'Public',url:source.bookSourceUrl+'/book',sourceUrl:source.bookSourceUrl,sourceName:source.bookSourceName});
async function mount(extra:Partial<Parameters<typeof BookSearch>[0]>={}){await act(async()=>root.render(<BookSearch sources={sources} books={[]} prefill="Public" manage={()=>{}} choose={()=>{}} open={()=>{}} notify={notify} {...extra}/>));await vi.waitFor(async()=>{await act(async()=>{});expect(toolbar.querySelector('form')).not.toBeNull();});}
async function click(text:string,scope:ParentNode=document){await act(async()=>{const button=[...scope.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent===text||b.getAttribute('aria-label')===text);expect(button).toBeDefined();button!.click();});}
async function input(label:string,value:string){await act(async()=>{const el=document.querySelector<HTMLInputElement>('input[aria-label="'+label+'"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));});}
async function select(name:string){await act(async()=>{const el=[...host.querySelectorAll('label')].find(l=>l.textContent===name)?.querySelector('input');expect(el).toBeDefined();el!.click();});}
const calls=()=>vi.mocked(searchSource).mock.calls;
beforeEach(async()=>{(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;host=document.createElement('div');toolbar=document.createElement('div');toolbar.id='search-toolbar';document.body.append(host,toolbar);root=createRoot(host);await storage.put('settings','searchOptions',defaultSearchOptions);await storage.put('settings','searchHistory',[]);vi.mocked(searchSource).mockImplementation(async source=>[result(source)]);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();toolbar.remove();vi.restoreAllMocks();vi.resetAllMocks();delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;});
it('awaits stored preferences before automatic searches and cleans stale selections once',async()=>{
 const options={...defaultSearchOptions,scope:'sources',selected:['https://z.test','deleted']};await storage.put('settings','searchOptions',options);const put=vi.spyOn(storage,'put');
 await mount({initialQuery:'Public'});expect(calls().map(c=>c[0].bookSourceName)).toEqual(['Zulu']);expect(await storage.preference('searchOptions',{})).toEqual({...options,selected:['https://z.test']});expect(put.mock.calls.filter(c=>c[1]==='searchOptions')).toHaveLength(1);
});
it('filters names and URLs, retains hidden checked choices, and cancels without writes',async()=>{
 await mount();const before=await storage.backupData();await click('选择搜索范围');await click('书源');await select('Zulu');await input('筛选搜索范围','A.TEST');expect(host.textContent).not.toContain('Zulu');await select('Alpha');await input('筛选搜索范围','');expect([...host.querySelectorAll('.search-scope-list input')].filter(n=>(n as HTMLInputElement).checked)).toHaveLength(2);expect(host.textContent).not.toContain('Disabled');await click('取消');const after=await storage.backupData();after.created=before.created;expect(after).toEqual(before);expect(calls()).toHaveLength(0);
});
it('applies a group selected from the default all-sources tab and avoids writes on unchanged confirmation',async()=>{
 await mount();await click('选择搜索范围');await select('Last');await click('确定');expect(await storage.preference('searchOptions',{})).toEqual({...defaultSearchOptions,scope:'groups',selected:['Last']});
 const put=vi.spyOn(storage,'put');await click('选择搜索范围');await click('确定');expect(put).not.toHaveBeenCalled();await click('开始搜索');expect(calls().map(c=>c[0].bookSourceName)).toEqual(['Zulu']);
});
it('cancels a running query and waits for cleanup before restarting the committed keyword at page one',async()=>{
 let release!:(value:SearchResult[])=>void;const slow=new Promise<SearchResult[]>(resolve=>{release=resolve;});vi.mocked(searchSource).mockImplementationOnce(()=>slow).mockResolvedValue([]);
 await storage.put('settings','searchOptions',{...defaultSearchOptions,scope:'sources',selected:['https://z.test']});await mount();await click('开始搜索');const signal=calls()[0][5]!.signal!;await input('书名或作者','Unsubmitted');await click('选择搜索范围');await click('书源');await select('Zulu');await select('Alpha');await click('确定');expect(signal.aborted).toBe(true);expect(calls()).toHaveLength(1);
 await act(async()=>release([result(sources[0])]));expect(calls().map(c=>[c[0].bookSourceName,c[1],c[4]])).toEqual([['Zulu','Public',1],['Alpha','Public',1]]);expect(host.querySelector('.original-search-result')).toBeNull();expect(host.querySelector('.search-scope-summary')?.textContent).toContain('Alpha');expect(await storage.preference('searchHistory',[])).toEqual(['Public']);
});
it('offers an explicit all-source retry for completed empty scoped results',async()=>{
 vi.mocked(searchSource).mockImplementation(async source=>source.bookSourceName==='Zulu'?[]:[result(source)]);await storage.put('settings','searchOptions',{...defaultSearchOptions,scope:'sources',selected:['https://z.test']});await mount();await click('开始搜索');expect(calls()).toHaveLength(1);await click('改用全部书源搜索');expect(calls().map(c=>c[0].bookSourceName)).toEqual(['Zulu','Alpha','Zulu']);expect(host.querySelector('.original-search-result')?.textContent).toContain('Alpha');expect(await storage.preference('searchOptions',{})).toEqual(defaultSearchOptions);
});
it('cleans fully stale ranges and uses all enabled sources without retaining old rows in an empty library',async()=>{
 await storage.put('settings','searchOptions',{...defaultSearchOptions,scope:'groups',selected:['Gone']});await mount();await click('开始搜索');expect(calls().map(c=>c[0].bookSourceName)).toEqual(['Alpha','Zulu']);expect(await storage.preference('searchOptions',{})).toEqual(defaultSearchOptions);
 await mount({sources:[]});await click('开始搜索');expect(host.querySelector('.original-search-result')).toBeNull();expect(notify).toHaveBeenCalledWith('没有已启用的书源');
});
it('leaves explicit targets independent and hides the ineffective global scope controls',async()=>{
 const options={...defaultSearchOptions,scope:'groups',selected:['Gone']};await storage.put('settings','searchOptions',options);await mount({target:sources[2]});await click('开始搜索');expect(calls().map(c=>c[0].bookSourceName)).toEqual(['Disabled']);await click('搜索菜单');expect(host.textContent).not.toContain('分组或书源');expect(host.querySelector('.search-scope-summary')).toBeNull();expect(await storage.preference('searchOptions',{})).toEqual(options);
});
