import 'fake-indexeddb/auto';
import {act,StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {BookSearch} from './BookSearch';
import {SourceDiscover} from './SourceDiscover';
import {searchSource,exploreKinds} from './sources';
import {exploreUi} from './source-explore';
import * as storage from './storage';
import {clearExploreCache} from './source-explore-cache';
import type {Source,SearchResult} from './model';

vi.mock('./sources',()=>({searchSource:vi.fn(),exploreKinds:vi.fn()}));
vi.mock('./source-explore',()=>({exploreUi:vi.fn()}));
vi.mock('./ui',()=>({Cover:()=>null}));
vi.mock('./source-explore-cache',()=>({clearExploreCache:vi.fn().mockResolvedValue(undefined)}));
let root:ReturnType<typeof createRoot>|undefined,host:HTMLElement,toolbar:HTMLElement;
const source:Source={bookSourceUrl:'https://search.test',bookSourceName:'Public search'};
const result=(name:string,src=source):SearchResult=>({name,author:'Public author',intro:'Public summary',url:src.bookSourceUrl+'/'+name,sourceName:src.bookSourceName,sourceUrl:src.bookSourceUrl});
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve};}
beforeEach(async()=>{
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
  host=document.createElement('div');toolbar=document.createElement('div');toolbar.id='search-toolbar';document.body.append(host,toolbar);root=createRoot(host);
  await storage.put('settings','searchHistory',[]);
  vi.mocked(clearExploreCache).mockResolvedValue(undefined);
  vi.mocked(exploreUi).mockResolvedValue({values:{},labels:[],refresh:false,logs:[]});
});
afterEach(async()=>{if(root)await act(async()=>root!.unmount());root=undefined;host.remove();toolbar.remove();vi.resetAllMocks();delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;});
async function mountSearch(sources=[source],extras:Partial<Parameters<typeof BookSearch>[0]>={},strict=false){
  const node=<BookSearch sources={sources} books={[]} manage={()=>{}} choose={()=>{}} open={()=>{}} notify={()=>{}} {...extras}/>;
  await act(async()=>root!.render(strict?<StrictMode>{node}</StrictMode>:node));
  await vi.waitFor(async()=>{await act(async()=>{});expect(toolbar.querySelector('form')).not.toBeNull();});
}
async function click(label:string){await act(async()=>{const b=[...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label);expect(b).toBeDefined();b!.click();});}
async function search(word:string){await act(async()=>{const input=toolbar.querySelector('input')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,word);input.dispatchEvent(new Event('input',{bubbles:true}));});await click('开始搜索');}

it('aborts stop, keeps completed pages and retries only the unfinished per-source page',async()=>{
  const slow=deferred<SearchResult[]>();vi.mocked(searchSource).mockResolvedValueOnce([result('First')]).mockReturnValueOnce(slow.promise).mockResolvedValueOnce([result('Second')]);
  await mountSearch();await search('Public');await click('加载下一页');const signal=vi.mocked(searchSource).mock.calls[1][5]!.signal!;
  await click('停止搜索');expect(signal.aborted).toBe(true);expect(host.textContent).toContain('First');
  await act(async()=>slow.resolve([result('Stale')]));expect(host.textContent).not.toContain('Stale');expect(host.textContent).not.toContain('搜索失败');
  await click('加载下一页');expect(vi.mocked(searchSource).mock.calls.map(c=>c[4])).toEqual([1,2,2]);expect(host.textContent).toContain('Second');
  expect(await storage.preference('searchHistory',[])).toEqual(['Public']);
});
it('cancels every active source and never starts queued sources after stop',async()=>{
  const sources=Array.from({length:6},(_,i)=>({...source,bookSourceUrl:source.bookSourceUrl+'/'+i}));const pending=deferred<SearchResult[]>();vi.mocked(searchSource).mockReturnValue(pending.promise);
  await mountSearch(sources);await search('Many');expect(searchSource).toHaveBeenCalledTimes(4);
  const signals=vi.mocked(searchSource).mock.calls.map(c=>c[5]!.signal!);await click('停止搜索');expect(signals.every(s=>s.aborted)).toBe(true);
  await act(async()=>pending.resolve([]));expect(searchSource).toHaveBeenCalledTimes(4);expect(host.textContent).not.toContain('搜索失败');
});
it('waits for canceled cleanup and runs only the latest replacement with its own signal',async()=>{
  const old=deferred<SearchResult[]>();vi.mocked(searchSource).mockReturnValueOnce(old.promise).mockResolvedValue([result('Latest')]);
  await mountSearch();await search('Old');const signal=vi.mocked(searchSource).mock.calls[0][5]!.signal!;
  await search('Skipped');await search('Latest');expect(signal.aborted).toBe(true);expect(searchSource).toHaveBeenCalledTimes(1);
  await act(async()=>old.resolve([result('Old result')]));expect(vi.mocked(searchSource).mock.calls.map(c=>c[1])).toEqual(['Old','Latest']);
  expect(vi.mocked(searchSource).mock.calls[1][5]!.signal!.aborted).toBe(false);expect(host.textContent).toContain('Latest');expect(host.textContent).not.toContain('Old result');
});
it('cancels on unmount and source changes while allowing a fresh search',async()=>{
  const old=deferred<SearchResult[]>();vi.mocked(searchSource).mockReturnValueOnce(old.promise).mockResolvedValue([result('Fresh')]);const sources=[source];
  await mountSearch(sources);await search('Old');const signal=vi.mocked(searchSource).mock.calls[0][5]!.signal!;
  await mountSearch([{...source,bookSourceName:'Changed'}]);expect(signal.aborted).toBe(true);
  await act(async()=>old.resolve([]));await search('Fresh');expect(host.textContent).toContain('Fresh');
  const pending=deferred<SearchResult[]>();vi.mocked(searchSource).mockReturnValue(pending.promise);await search('Leaving');const last=vi.mocked(searchSource).mock.calls.at(-1)![5]!.signal!;
  await act(async()=>root!.unmount());root=undefined;expect(last.aborted).toBe(true);await act(async()=>pending.resolve([]));
});
it('restarts initial discovery after StrictMode cleanup without hanging or reporting cancellation as error',async()=>{
  vi.mocked(searchSource).mockImplementation(async(_s,_k,_e,_u,_p,execution)=>execution?.signal?.aborted?[result('Stale')]:[result('Current')]);
  await mountSearch([source],{exploreUrl:'/discover'},true);expect(host.textContent).toContain('Current');expect(host.textContent).not.toContain('Stale');expect(host.querySelector('[aria-label="停止搜索"]')).toBeNull();
  expect(searchSource).toHaveBeenCalledTimes(1);expect(vi.mocked(searchSource).mock.calls[0][5]!.signal!.aborted).toBe(false);
});
it('keeps actual source errors visible while canceled results stay hidden',async()=>{
  vi.mocked(searchSource).mockRejectedValue(new Error('Public failure'));await mountSearch();await search('Failure');await click('1 个书源搜索失败，查看日志');expect(host.textContent).toContain('Public failure');
});

async function mountDiscovery(src=source,strict=false){const node=<SourceDiscover source={src} browse={()=>{}} login={()=>{}}/>;await act(async()=>root!.render(strict?<StrictMode>{node}</StrictMode>:node));}
it('stops category loading and reloads with independent cancellation',async()=>{
  const old=deferred<Awaited<ReturnType<typeof exploreKinds>>>();vi.mocked(exploreKinds).mockReturnValueOnce(old.promise).mockResolvedValue([{title:'Fresh category',url:'/fresh'}]);
  await mountDiscovery();const signal=vi.mocked(exploreKinds).mock.calls[0][1]!.signal!;await click('停止加载');expect(signal.aborted).toBe(true);expect(host.textContent).toContain('已停止加载');
  await click('重新加载');await act(async()=>old.resolve([{title:'Stale',url:'/old'}]));expect(host.textContent).toContain('Fresh category');expect(host.textContent).not.toContain('Stale');expect(vi.mocked(exploreKinds).mock.calls[1][1]!.signal!.aborted).toBe(false);
});
it('aborts active control actions and drops queued actions after stop',async()=>{
  vi.mocked(exploreKinds).mockResolvedValue([{title:'Action',type:'button',action:'java.ajax("/slow")'}]);await mountDiscovery();
  const action=deferred<Awaited<ReturnType<typeof exploreUi>>>();vi.mocked(exploreUi).mockReturnValue(action.promise);
  await click('Action');await click('Action');const call=vi.mocked(exploreUi).mock.calls.at(-1)!;await click('停止加载');expect(call[3]!.signal!.aborted).toBe(true);
  await act(async()=>action.resolve({values:{},labels:['Stale action'],refresh:false,logs:[]}));expect(exploreUi).toHaveBeenCalledTimes(2);expect(host.textContent).not.toContain('Stale action');
});
it('cancels old discovery controls on source replacement and unmount',async()=>{
  vi.mocked(exploreKinds).mockResolvedValue([{title:'Action',type:'button',action:'old()'}]);await mountDiscovery();const action=deferred<Awaited<ReturnType<typeof exploreUi>>>();vi.mocked(exploreUi).mockReturnValueOnce(action.promise);
  await click('Action');const signal=vi.mocked(exploreUi).mock.calls.at(-1)![3]!.signal!;await mountDiscovery({...source,bookSourceUrl:'https://replacement.test'});expect(signal.aborted).toBe(true);
  await act(async()=>action.resolve({values:{},labels:['Stale'],refresh:false,logs:[]}));expect(host.textContent).not.toContain('Stale');
  const last=vi.mocked(exploreKinds).mock.calls.at(-1)![1]!.signal!;await act(async()=>root!.unmount());root=undefined;expect(last.aborted).toBe(true);
});
it('survives StrictMode discovery cleanup and completes the current load',async()=>{
  vi.mocked(exploreKinds).mockResolvedValue([{title:'Current',url:'/current'}]);await mountDiscovery(source,true);expect(host.textContent).toContain('Current');expect(host.textContent).not.toContain('正在加载');expect(exploreKinds).toHaveBeenCalledTimes(1);
});
it('cancels active actions when opening a category over the discovery page',async()=>{
  vi.mocked(exploreKinds).mockResolvedValue([{title:'Action',type:'button',action:'slow()'},{title:'Category',url:'/books'}]);const browse=vi.fn();
  await act(async()=>root!.render(<SourceDiscover source={source} browse={browse} login={()=>{}}/>));
  const pending=deferred<Awaited<ReturnType<typeof exploreUi>>>();vi.mocked(exploreUi).mockReturnValueOnce(pending.promise);await click('Action');const signal=vi.mocked(exploreUi).mock.calls.at(-1)![3]!.signal!;
  await click('Category');expect(signal.aborted).toBe(true);expect(browse).toHaveBeenCalledWith('/books');
  await act(async()=>pending.resolve({values:{},labels:['Stale'],refresh:false,logs:[]}));expect(host.textContent).not.toContain('Stale');
});
it('does not restart an old source after its asynchronous cache refresh completes',async()=>{
  vi.mocked(exploreKinds).mockImplementation(async src=>[{title:src.bookSourceName,url:'/books'}]);await mountDiscovery();
  const clearing=deferred<void>();vi.mocked(clearExploreCache).mockReturnValueOnce(clearing.promise);
  await click('刷新分类');const next={...source,bookSourceUrl:'https://new.test',bookSourceName:'New source'};await mountDiscovery(next);
  await act(async()=>clearing.resolve());expect(exploreKinds).toHaveBeenCalledTimes(2);expect(host.textContent).toContain('New source');
});
it('clears categories when a control requests source refresh and reloads current values',async()=>{
  vi.mocked(exploreKinds).mockResolvedValue([{title:'Action',type:'button',action:'source.refreshExplore()'}]);await mountDiscovery();
  vi.mocked(exploreUi).mockResolvedValueOnce({values:{},labels:['Action'],refresh:true,logs:[]});await click('Action');
  expect(clearExploreCache).toHaveBeenCalledWith([source.bookSourceUrl]);expect(exploreKinds).toHaveBeenCalledTimes(2);
});
