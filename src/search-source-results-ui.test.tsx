import 'fake-indexeddb/auto';
import {StrictMode,act} from 'react';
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
const sources:Source[]=[{bookSourceUrl:'https://a.test',bookSourceName:'Alpha'},{bookSourceUrl:'https://b.test',bookSourceName:'Beta'}];
const result=(source:Source,page=1):SearchResult=>({name:'Public '+page,author:'Writer',url:source.bookSourceUrl+'/'+page,sourceUrl:source.bookSourceUrl,sourceName:source.bookSourceName});
let host:HTMLElement,root:ReturnType<typeof createRoot>;const choose=vi.fn(),close=vi.fn(),notify=vi.fn();
const calls=()=>vi.mocked(searchSource).mock.calls;
async function mount(extra:Partial<Parameters<typeof BookSearch>[0]>={}){await act(async()=>root.render(<Modal title="搜索" toolbarId="search-toolbar" close={close}><BookSearch sources={sources} books={[]} prefill="Public" manage={()=>{}} choose={choose} open={()=>{}} notify={notify} {...extra}/></Modal>));await vi.waitFor(async()=>{await act(async()=>{});expect(host.querySelector('form')).not.toBeNull();});}
async function click(text:string,scope:ParentNode=host){await act(async()=>{const button=[...scope.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent===text||b.getAttribute('aria-label')===text);expect(button,'missing '+text).toBeDefined();button!.click();});}
async function input(value:string){await act(async()=>{const el=host.querySelector<HTMLInputElement>('input[aria-label="书名或作者"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));});}
const sheet=()=>host.querySelector<HTMLElement>('.search-source-overlay')!;
async function snapshot(){const value=await storage.backupData();value.created="public-snapshot";return value;}
beforeEach(async()=>{(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;host=document.createElement('div');document.body.append(host);root=createRoot(host);await storage.put('settings','searchOptions',defaultSearchOptions);await storage.put('settings','searchHistory',[]);vi.mocked(searchSource).mockImplementation(async(source,_key,_explore,_url,page)=>page!<3?[result(source,page)]:[]);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.resetAllMocks();delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;});
it('uses the committed keyword and independent pages, preserves main rows, history and settings',async()=>{
 await mount();await click('开始搜索');const baseline=await snapshot();await input('Unsubmitted');await click('搜索菜单');await click('搜索菜单');
 // Return from input help without submitting the edited text.
 await act(async()=>host.querySelector('[role="dialog"]')!.dispatchEvent(new CustomEvent('legado-page-back',{cancelable:true})));
 await click('查看书源结果 Alpha');expect(calls().at(-1)?.slice(1,5)).toEqual(['Public',false,undefined,1]);await click('加载下一页',sheet());
 expect(calls().at(-1)?.[4]).toBe(2);expect(sheet().querySelectorAll('.original-search-result')).toHaveLength(2);await click('关闭',sheet());
 expect(host.querySelectorAll('.original-search-result')).toHaveLength(1);expect(await snapshot()).toEqual(baseline);await click('加载下一页');expect(calls().slice(-2).map(c=>c[4])).toEqual([2,2]);
});
it('retains the same source rows and scroll on reopen, then clears them for a new query',async()=>{
 await mount();await click('开始搜索');await click('查看书源结果 Alpha');await click('加载下一页',sheet());
 await act(async()=>{const list=sheet().querySelector<HTMLElement>('.search-source-results')!;list.scrollTop=172;list.dispatchEvent(new Event('scroll',{bubbles:true}));});
 await click('关闭',sheet());const count=calls().length;await click('查看书源结果 Alpha');expect(calls()).toHaveLength(count);expect(sheet().querySelector('.search-source-results')!.scrollTop).toBe(172);
 await click('关闭',sheet());await input('Fresh');await click('开始搜索');await click('查看书源结果 Alpha');expect(calls().at(-1)?.[1]).toBe('Fresh');expect(calls().at(-1)?.[4]).toBe(1);expect(sheet().querySelector('.search-source-results')!.scrollTop).toBe(0);
});
it('aborts main work and waits for its release before loading a source without accepting late rows',async()=>{
 let release!:(value:SearchResult[])=>void;vi.mocked(searchSource).mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
 await mount();await click('开始搜索');const signal=calls()[0][5]!.signal!;await click('查看书源结果 Alpha');expect(signal.aborted).toBe(true);expect(calls()).toHaveLength(2);
 await act(async()=>release([{...result(sources[0]),name:'Late'}]));expect(calls()).toHaveLength(3);expect(sheet().textContent).toContain('Public 1');expect(host.textContent).not.toContain('Late');
});
it('aborts on close, retries the same page and serializes a different source behind cleanup',async()=>{
 await mount();await click('开始搜索');await click('查看书源结果 Alpha');let release!:(value:SearchResult[])=>void;vi.mocked(searchSource).mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
 await click('加载下一页',sheet());const signal=calls().at(-1)![5]!.signal!;await click('关闭',sheet());expect(signal.aborted).toBe(true);await click('查看书源结果 Beta');const count=calls().length;
 await act(async()=>release([{...result(sources[0],2),name:'Late Alpha'}]));expect(calls()).toHaveLength(count+1);expect(calls().at(-1)?.[0]).toBe(sources[1]);expect(calls().at(-1)?.[4]).toBe(1);expect(sheet().textContent).not.toContain('Late Alpha');
});
it('keeps successful pages on stop and failure, retries without skipping pages, deduplicates and ends',async()=>{
 await mount();await click('开始搜索');await click('查看书源结果 Alpha');const baseline=await snapshot();
 vi.mocked(searchSource).mockImplementationOnce((_s,_k,_e,_u,_p,execution)=>new Promise((_resolve,reject)=>execution!.signal!.addEventListener('abort',()=>reject(new DOMException('cancel','AbortError')))));
 await click('加载下一页',sheet());await click('停止加载',sheet());expect(sheet().querySelectorAll('.original-search-result')).toHaveLength(1);
 vi.mocked(searchSource).mockRejectedValueOnce(new Error('<b>failure</b>'));await click('继续加载',sheet());expect(sheet().querySelector('[role="alert"]')?.textContent).toContain('<b>failure</b>');expect(sheet().querySelector('b')).toBeNull();
 vi.mocked(searchSource).mockResolvedValueOnce([result(sources[0]),result(sources[0],2)]);await click('重试',sheet());expect(calls().slice(-3).map(c=>c[4])).toEqual([2,2,2]);expect(sheet().querySelectorAll('.original-search-result')).toHaveLength(2);
 vi.mocked(searchSource).mockResolvedValueOnce([result(sources[0],2)]);await click('加载下一页',sheet());expect(sheet().textContent).toContain('已显示全部结果');expect(await snapshot()).toEqual(baseline);
});
it('closes only the source dialog on Escape, preserves the main page, and chooses the exact candidate',async()=>{
 await mount();await click('开始搜索');const opener=[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')==='查看书源结果 Alpha')!;opener.focus();await click('查看书源结果 Alpha');
 await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));expect(sheet()).toBeNull();expect(close).not.toHaveBeenCalled();expect(document.activeElement).toBe(opener);
 await click('查看书源结果 Alpha');await act(async()=>sheet().querySelector<HTMLButtonElement>('.original-search-result')!.click());expect(choose).toHaveBeenCalledWith(result(sources[0]));expect(sheet()).toBeNull();expect(close).not.toHaveBeenCalled();
});
it('cancels source loading on unmount and invalidates cached pages when sources change',async()=>{
 await mount();await click('开始搜索');await click('查看书源结果 Alpha');await click('关闭',sheet());await mount({sources:sources.map(s=>({...s,bookSourceName:s.bookSourceName+' Edited'}))});expect(sheet()).toBeNull();
 await click('开始搜索');vi.mocked(searchSource).mockImplementationOnce((_s,_k,_e,_u,_p,execution)=>new Promise((_resolve,reject)=>execution!.signal!.addEventListener('abort',()=>reject(new DOMException('cancel','AbortError')))));await click('查看书源结果 Alpha Edited');const signal=calls().at(-1)![5]!.signal!;
 await act(async()=>root.render(<span/>));expect(signal.aborted).toBe(true);
});
it('keeps explicit target and discovery entries fixed without nested source navigation',async()=>{
 await mount({target:sources[0]});await click('开始搜索');expect(host.querySelector('.search-source-links')).toBeNull();await mount({target:sources[0],exploreUrl:'https://a.test/explore'});expect(host.querySelector('.search-source-links')).toBeNull();
});
it('loads normally under React.StrictMode and preserves results across reopen',async()=>{
 await act(async()=>root.render(<StrictMode><Modal title="搜索" toolbarId="search-toolbar" close={close}><BookSearch sources={sources} books={[]} prefill="Public" manage={()=>{}} choose={choose} open={()=>{}} notify={notify}/></Modal></StrictMode>));
 await vi.waitFor(async()=>{await act(async()=>{});expect(host.querySelector('form')).not.toBeNull();});
 await click('开始搜索');await click('查看书源结果 Alpha');
 expect(sheet().querySelector('[role="status"]')).toBeNull();
 expect(sheet().querySelectorAll('.original-search-result')).toHaveLength(1);
 const count=calls().length;await click('关闭',sheet());await click('查看书源结果 Alpha');
 expect(calls()).toHaveLength(count);expect(sheet().querySelectorAll('.original-search-result')).toHaveLength(1);
});
it('shows empty first-page state, keeps cached source on identical-config rerender, and traps Tab inside top dialog',async()=>{
 await mount();await click('开始搜索');vi.mocked(searchSource).mockResolvedValueOnce([]);
 await click('查看书源结果 Alpha');expect(sheet().textContent).toContain('没有搜索到书籍');
 // Focus falls back to document.body after loading control disappears; Tab must return inside sheet.
 (document.activeElement as HTMLElement|null)?.blur();
 await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true})));
 expect(sheet().contains(document.activeElement)).toBe(true);
 // Rerendering with cloned identical sources (e.g., shelf book removal) keeps cached source state.
 const count=calls().length;await click('关闭',sheet());await mount({sources:sources.map(s=>({...s}))});
 await click('查看书源结果 Alpha');expect(calls()).toHaveLength(count);expect(sheet().textContent).toContain('没有搜索到书籍');
 await click('关闭',sheet());
 // Nested material-dialog traps Tab inside itself instead of escaping to outer BookSearch input.
 await click('选择搜索范围');const scopeDialog=host.querySelector<HTMLElement>('[aria-label="搜索范围"]')!;
 expect(scopeDialog).not.toBeNull();
 const scopeButtons=[...scopeDialog.querySelectorAll<HTMLButtonElement>('button')];
 scopeButtons[scopeButtons.length-1].focus();
 await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true})));
 expect(scopeDialog.contains(document.activeElement)).toBe(true);
 expect(host.querySelector('.search-help')).toBeNull();
});
