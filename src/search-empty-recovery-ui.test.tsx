import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {BookSearch} from './BookSearch';
import {Modal} from './ui';
import {searchSource} from './sources';
import {defaultSearchOptions} from './search-model';
import type {Source,SearchResult} from './model';
import * as storage from './storage';

vi.mock('./sources',()=>({searchSource:vi.fn()}));
vi.mock('./ui',async()=>({...await vi.importActual<typeof import('./ui')>('./ui'),Cover:()=>null}));
const sources:Source[]=[{bookSourceUrl:'https://a.test',bookSourceName:'Alpha',bookSourceGroup:'First'},{bookSourceUrl:'https://b.test',bookSourceName:'Beta',bookSourceGroup:'Other'}];
const initial={...defaultSearchOptions,precise:true,exclusions:'Blocked',scope:'groups' as const,selected:['First']};
const result=(source:Source,name='Other'):SearchResult=>({name,author:'Writer',url:source.bookSourceUrl+'/'+name,sourceUrl:source.bookSourceUrl,sourceName:source.bookSourceName});
let host:HTMLElement,root:ReturnType<typeof createRoot>;const notify=vi.fn(),close=vi.fn();
const calls=()=>vi.mocked(searchSource).mock.calls;
async function mount(extra:Partial<Parameters<typeof BookSearch>[0]>={}){await act(async()=>root.render(<Modal title="搜索" toolbarId="search-toolbar" close={close}><BookSearch sources={sources} books={[]} prefill="Public" manage={()=>{}} choose={()=>{}} open={()=>{}} notify={notify} {...extra}/></Modal>));await vi.waitFor(async()=>{await act(async()=>{});expect(host.querySelector('form')).not.toBeNull();});}
async function click(text:string,scope:ParentNode=host){await act(async()=>{const button=[...scope.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent===text||b.getAttribute('aria-label')===text);expect(button,'missing '+text).toBeDefined();button!.click();});}
async function input(value:string){await act(async()=>{const el=host.querySelector<HTMLInputElement>('input[aria-label="书名或作者"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));});}
async function snapshot(){const value=await storage.backupData();value.created='public';return value;}
const recovery=()=>host.querySelector('.search-empty');
beforeEach(async()=>{(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;host=document.createElement('div');document.body.append(host);root=createRoot(host);await storage.put('settings','searchOptions',initial);await storage.put('settings','searchHistory',[]);vi.mocked(searchSource).mockImplementation(async source=>[result(source)]);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.resetAllMocks();delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;});
it('explicitly relaxes precision using committed keyword and page one while retaining scope and exclusions',async()=>{
 await mount();await click('开始搜索');expect(recovery()?.textContent).toContain('关闭精准搜索并重搜');expect(recovery()?.textContent).not.toContain('改用全部书源搜索');const before=await snapshot();
 await input('Unsubmitted');await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',cancelable:true,bubbles:true})));await click('关闭精准搜索并重搜');
 expect(calls().map(c=>[c[0].bookSourceName,c[1],c[4]])).toEqual([['Alpha','Public',1],['Alpha','Public',1]]);expect(host.querySelector('.original-search-result')?.textContent).toContain('Other');
 expect(await storage.preference('searchOptions',{})).toEqual({...initial,precise:false});const after=await snapshot();before.managerPreferences.searchOptions={...initial,precise:false};expect(after).toEqual(before);
});
it('offers all sources only after an explicitly relaxed retry remains empty',async()=>{
 vi.mocked(searchSource).mockImplementation(async source=>source===sources[0]?[]:[result(source,'Public')]);await mount();await click('开始搜索');await click('关闭精准搜索并重搜');
 expect(calls()).toHaveLength(2);expect(recovery()?.textContent).toContain('改用全部书源搜索');await click('改用全部书源搜索');expect(calls().map(c=>c[0].bookSourceName)).toEqual(['Alpha','Alpha','Alpha','Beta']);expect(await storage.preference('searchOptions',{})).toEqual({...initial,precise:false,scope:'all',selected:[]});
});
it('restarts at page one after filtered later pages and clears old per-source cached rows',async()=>{
 await mount();await click('开始搜索');await click('加载下一页');expect(calls().at(-1)?.[4]).toBe(2);await click('查看书源结果 Alpha');await click('关闭',host.querySelector('.search-source-overlay')!);await click('关闭精准搜索并重搜');expect(calls().at(-1)?.[4]).toBe(1);
 const count=calls().length;await click('查看书源结果 Alpha');expect(calls()).toHaveLength(count+1);expect(calls().at(-1)?.[4]).toBe(1);
});
it('leaves recovery ignored and filter cancellation byte-equivalent without extra requests or writes',async()=>{
 await mount();await click('开始搜索');const before=await snapshot(),put=vi.spyOn(storage,'put');await click('查看屏蔽规则');expect(host.querySelector('textarea')?.value).toBe('Blocked');await click('取消');expect(await snapshot()).toEqual(before);expect(put).not.toHaveBeenCalled();expect(calls()).toHaveLength(1);
});
it('does not turn stopped or all-error results into successful empty recovery',async()=>{
 vi.mocked(searchSource).mockImplementationOnce((_s,_k,_e,_u,_p,execution)=>new Promise((_resolve,reject)=>execution!.signal!.addEventListener('abort',()=>reject(new DOMException('cancel','AbortError')))));
 await mount();await click('开始搜索');expect(recovery()).toBeNull();const before=await snapshot();await click('停止搜索');expect(recovery()?.textContent).toBe('搜索已停止');expect(await snapshot()).toEqual(before);
 vi.mocked(searchSource).mockRejectedValueOnce(new Error('HTTP 503'));await click('开始搜索');expect(recovery()?.textContent).toBe('书源搜索失败，请查看日志');expect(recovery()?.querySelector('button')).toBeNull();await click('1 个书源搜索失败，查看日志');expect(host.textContent).toContain('HTTP 503');
});
it('allows a successfully empty source alongside failure without hiding the error log',async()=>{
 await storage.put('settings','searchOptions',{...initial,scope:'all',selected:[]});vi.mocked(searchSource).mockImplementation(async source=>{if(source===sources[1])throw Error('HTTP 503');return [];});await mount();await click('开始搜索');expect(recovery()?.textContent).toContain('关闭精准搜索并重搜');expect(host.textContent).toContain('1 个书源搜索失败，查看日志');
});
it('shows no-enabled-source state and keeps fixed targets and discovery from changing global recovery settings',async()=>{
 await mount({sources:[]});await click('开始搜索');expect(recovery()?.textContent).toBe('没有已启用的书源');expect(recovery()?.querySelector('button')).toBeNull();
 await storage.put('settings','searchOptions',initial);await mount({target:sources[0]});await click('开始搜索');expect(recovery()?.textContent).not.toContain('关闭精准');expect(recovery()?.textContent).not.toContain('全部书源');
 vi.mocked(searchSource).mockResolvedValue([]);await mount({target:sources[0],exploreUrl:'https://a.test/explore'});expect(recovery()?.textContent).not.toContain('关闭精准');expect(await storage.preference('searchOptions',{})).toEqual(initial);
});
it('persists the explicit change and restores it through the application own backup',async()=>{
 await mount();await click('开始搜索');await click('关闭精准搜索并重搜');const saved=await storage.backupData();await storage.put('settings','searchOptions',initial);await storage.restoreData(saved);const after=await storage.backupData();after.created=saved.created;expect(after).toEqual(saved);
 await act(async()=>root.render(<span/>));await mount();await click('开始搜索');expect(host.querySelector('.original-search-result')).not.toBeNull();expect(await storage.preference('searchOptions',{})).toEqual({...initial,precise:false});
});
