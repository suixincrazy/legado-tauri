import 'fake-indexeddb/auto';
import { act, createElement, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { SourceDebugger } from './SourceDebugger';
import { debugSource } from './source-debug';
import { exploreKinds } from './sources';
import { newBook, type Source } from './model';

vi.mock('./source-debug', () => ({ debugSource: vi.fn() }));
vi.mock('./sources', () => ({ exploreKinds: vi.fn() }));
vi.mock('./source-explore-cache', () => ({ clearExploreCache: vi.fn() }));
vi.mock('./QrScanner', () => ({ QrScanner: ({ scanned }: { scanned: (text: string) => void }) => createElement('button', { onClick: () => scanned('++https://debug.test/toc') }, 'Fixture scan') }));
let root: ReturnType<typeof createRoot> | undefined, host: HTMLElement;
afterEach(async () => { if (root) await act(async () => root!.unmount()); host?.remove(); root = undefined; vi.resetAllMocks(); delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT; });
const source:Source={bookSourceName:'Fixture',bookSourceUrl:'https://debug.test'};
async function mount(strict=false, close=vi.fn(),configured=source) {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  if(!vi.mocked(exploreKinds).getMockImplementation())vi.mocked(exploreKinds).mockResolvedValue([{ title: '分类', url: '/explore' }]);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
  await act(async () => {const view=createElement(SourceDebugger,{source:configured,close});root!.render(strict?createElement(StrictMode,null,view):view);});
  return host;
}
function button(label: string) { return [...host.querySelectorAll<HTMLButtonElement>('button')].find(node => node.getAttribute('aria-label') === label || node.textContent === label)!; }
async function click(label: string) { await act(async () => button(label).click()); }
async function input(text: string) {
  const field = host.querySelector('input')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text); field.dispatchEvent(new Event('input', { bubbles: true })); });
}
it('runs the QR result through the actual debug entry without losing its prefix', async () => {
  await mount(); vi.mocked(debugSource).mockResolvedValue({ book: newBook('Fixture', 'online', [{ title: '章' }]), content: '正文' });
  await click('调试菜单'); await click('扫描二维码'); await click('Fixture scan');
  expect(debugSource).toHaveBeenCalledTimes(1); expect(vi.mocked(debugSource).mock.calls[0][1]).toBe('++https://debug.test/toc');
  expect(host.querySelector<HTMLInputElement>('[aria-label="调试输入"]')?.value).toBe('++https://debug.test/toc');
});
it('submits once, displays raw response as text, and returns to logs after viewing it', async () => {
  await mount();
  vi.mocked(debugSource).mockImplementation(async (_source, _input, execution) => {
    execution?.onEvent?.({ type: 'response', phase: 'content', time: 1, url: 'https://debug.test/1', body: '<script>throw Error("must not execute")</script><p>正文</p>' });
    return { book: newBook('Fixture', 'online', [{ title: '章' }]), content: '正文' };
  });
  await input('--https://debug.test/1'); await click('开始调试');
  expect(debugSource).toHaveBeenCalledTimes(1);
  expect(host.querySelector('.source-debug-log')?.textContent).toContain('正文页解析完成');
  await click('调试菜单'); await click('正文源码');
  expect(host.querySelector('.source-debug-raw pre')?.textContent).toContain('<script>');
  expect(host.querySelector('.source-debug-raw script')).toBeNull();
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>('[aria-label="关闭"]')].at(-1)!.click());
  expect(host.querySelector('.source-debug-raw')).toBeNull();
  expect(host.querySelector('.source-debug-log')?.textContent).toContain('正文页解析完成');
});
it('suppresses stale completion and late responses after stop, then closes in-flight work on unmount', async () => {
  await mount(); let resolve!: (value: Awaited<ReturnType<typeof debugSource>>) => void;
  vi.mocked(debugSource).mockImplementation(() => new Promise(done => { resolve = done; }));
  await input('关键词'); await click('开始调试');
  const execution = vi.mocked(debugSource).mock.calls[0][2]!;
  await click('停止调试'); expect(execution.signal?.aborted).toBe(true);
  await act(async () => {
    execution.onEvent?.({ type: 'response', phase: 'search', time: 1, url: 'https://debug.test/stale', body: 'stale' });
    resolve({ book: newBook('Fixture', 'online', [{ title: '章' }]), content: 'stale completion' });
  });
  expect(host.textContent).not.toContain('stale'); expect(host.textContent).toContain('已停止调试');
  await click('开始调试'); const next = vi.mocked(debugSource).mock.calls.at(-1)![2]!;
  await act(async () => root!.unmount()); root = undefined; expect(next.signal?.aborted).toBe(true);
});

it('waits for a cancelled run to release its runtime before starting another', async () => {
  await mount(); let resolve!: (value: Awaited<ReturnType<typeof debugSource>>) => void;
  vi.mocked(debugSource).mockImplementation(() => new Promise(done => { resolve = done; }));
  await input('第一个'); await click('开始调试'); const execution = vi.mocked(debugSource).mock.calls[0][2]!;
  await input('第二个'); await click('开始调试');
  expect(execution.signal?.aborted).toBe(true); expect(debugSource).toHaveBeenCalledTimes(1);
  vi.mocked(debugSource).mockResolvedValue({ book: newBook('Fixture', 'online', [{ title: '章' }]), content: '最新结果' });
  await act(async () => resolve({ book: newBook('Fixture', 'online', [{ title: '章' }]), content: '旧结果' }));
  expect(debugSource).toHaveBeenCalledTimes(2); expect(host.textContent).not.toContain('旧结果'); expect(host.textContent).toContain('最新结果');
});
function deferred<T>() { let resolve!:(value:T)=>void,reject!:(error:Error)=>void; const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;}); return {promise,resolve,reject}; }
const completed=(content='Fresh')=>({book:newBook('Fixture','online',[{title:'Chapter'}]),content});
async function refresh(){await click('调试菜单');await click('刷新发现');}
it('stops initial discovery, rejects late categories, and waits for cleanup before retry',async()=>{
  const old=deferred<Awaited<ReturnType<typeof exploreKinds>>>();vi.mocked(exploreKinds).mockReturnValueOnce(old.promise);
  await mount();const signal=vi.mocked(exploreKinds).mock.calls[0][1]!.signal!;
  await click('停止加载发现');expect(signal.aborted).toBe(true);expect(host.textContent).toContain('已停止加载发现');
  vi.mocked(exploreKinds).mockResolvedValue([{title:'Fresh category',url:'/fresh'}]);await click('重新加载发现');expect(exploreKinds).toHaveBeenCalledTimes(1);
  await act(async()=>old.resolve([{title:'Stale category',url:'/stale'}]));expect(exploreKinds).toHaveBeenCalledTimes(2);expect(host.textContent).toContain('Fresh category');expect(host.textContent).not.toContain('Stale category');
});
it('serializes discovery to debug to refresh and discards superseded queued work',async()=>{
  const old=deferred<Awaited<ReturnType<typeof exploreKinds>>>();vi.mocked(exploreKinds).mockReturnValueOnce(old.promise);
  await mount();await input('Public');await click('开始调试');expect(vi.mocked(exploreKinds).mock.calls[0][1]!.signal!.aborted).toBe(true);expect(debugSource).not.toHaveBeenCalled();
  vi.mocked(exploreKinds).mockResolvedValue([{title:'Final category',url:'/final'}]);await refresh();await refresh();
  await act(async()=>old.reject(new Error('Old cleanup error')));expect(debugSource).not.toHaveBeenCalled();expect(exploreKinds).toHaveBeenCalledTimes(2);expect(host.textContent).toContain('Final category');expect(host.textContent).not.toContain('Old cleanup error');
  const debug=deferred<Awaited<ReturnType<typeof debugSource>>>();vi.mocked(debugSource).mockReturnValueOnce(debug.promise);
  await click('开始调试');await refresh();expect(vi.mocked(debugSource).mock.calls[0][2]!.signal!.aborted).toBe(true);expect(exploreKinds).toHaveBeenCalledTimes(2);
  await act(async()=>debug.resolve(completed('Stale body')));expect(exploreKinds).toHaveBeenCalledTimes(3);expect(host.textContent).not.toContain('Stale body');
});
it('releases rejected discovery and debug tasks so both can be retried',async()=>{
  vi.mocked(exploreKinds).mockRejectedValueOnce(new Error('Category unavailable'));await mount();expect(host.textContent).toContain('Category unavailable');
  vi.mocked(exploreKinds).mockResolvedValue([{title:'Recovered',url:'/recovered'}]);await click('重新加载发现');expect(host.textContent).toContain('Recovered');
  vi.mocked(debugSource).mockRejectedValueOnce(new Error('Page unavailable'));await input('Public');await click('开始调试');expect(host.textContent).toContain('Page unavailable');
  vi.mocked(debugSource).mockResolvedValue(completed());await click('开始调试');expect(host.textContent).toContain('Fresh');expect(host.textContent).not.toContain('Page unavailable');
});
it.each(['close','escape','unmount'])('cancels initial discovery on %s',async(action)=>{
  const old=deferred<Awaited<ReturnType<typeof exploreKinds>>>();vi.mocked(exploreKinds).mockReturnValueOnce(old.promise);const close=vi.fn();await mount(false,close);
  const signal=vi.mocked(exploreKinds).mock.calls[0][1]!.signal!;
  if(action==='close')await click('关闭');else if(action==='escape')await act(async()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});else {await act(async()=>root!.unmount());root=undefined;}
  expect(signal.aborted).toBe(true);if(action!=='unmount')expect(close).toHaveBeenCalledOnce();
  await act(async()=>old.resolve([{title:'Late category',url:'/late'}]));expect(host.textContent).not.toContain('Late category');
});
it('tracks complete source configuration without restarting identical rerenders',async()=>{
  const old=deferred<Awaited<ReturnType<typeof exploreKinds>>>();vi.mocked(exploreKinds).mockReturnValueOnce(old.promise);await mount();const signal=vi.mocked(exploreKinds).mock.calls[0][1]!.signal!;
  await act(async()=>root!.render(createElement(SourceDebugger,{source:{...source},close:vi.fn()})));expect(exploreKinds).toHaveBeenCalledTimes(1);expect(signal.aborted).toBe(false);
  const changed={...source,header:'{"Public":"changed"}'};vi.mocked(exploreKinds).mockResolvedValue([{title:'New config',url:'/new'}]);
  await act(async()=>root!.render(createElement(SourceDebugger,{source:changed,close:vi.fn()})));expect(signal.aborted).toBe(true);expect(exploreKinds).toHaveBeenCalledTimes(1);
  await act(async()=>old.resolve([{title:'Old config',url:'/old'}]));expect(vi.mocked(exploreKinds).mock.calls[1][0]).toEqual(changed);expect(host.textContent).toContain('New config');expect(host.textContent).not.toContain('Old config');
  const debug=deferred<Awaited<ReturnType<typeof debugSource>>>();vi.mocked(debugSource).mockReturnValueOnce(debug.promise);await input('Public');await click('开始调试');const execution=vi.mocked(debugSource).mock.calls[0][2]!;
  await act(async()=>root!.render(createElement(SourceDebugger,{source:{...source,bookSourceUrl:'https://next.test'},close:vi.fn()})));expect(execution.signal!.aborted).toBe(true);
  await act(async()=>{execution.onEvent!({type:'log',phase:'content',time:1,text:'Late log'});debug.resolve(completed('Late body'));});expect(host.textContent).not.toContain('Late log');expect(host.textContent).not.toContain('Late body');expect(exploreKinds).toHaveBeenCalledTimes(3);
});
it('starts a live discovery task under StrictMode and cancels it on unmount',async()=>{
  const old=deferred<Awaited<ReturnType<typeof exploreKinds>>>();vi.mocked(exploreKinds).mockReturnValue(old.promise);await mount(true);
  expect(exploreKinds).toHaveBeenCalledOnce();const signal=vi.mocked(exploreKinds).mock.calls[0][1]!.signal!;expect(signal.aborted).toBe(false);
  await act(async()=>root!.unmount());root=undefined;expect(signal.aborted).toBe(true);await act(async()=>old.resolve([]));
});
it('keeps bounded completed logs and exact page responses after stop, then isolates the next run',async()=>{
  await mount();const old=deferred<Awaited<ReturnType<typeof debugSource>>>();vi.mocked(debugSource).mockReturnValueOnce(old.promise);await input('Public');await click('开始调试');const execution=vi.mocked(debugSource).mock.calls[0][2]!;
  const body='<script>globalThis.publicInjected=true</script>\n<p>Exact page</p>';
  await act(async()=>{for(let i=0;i<305;i++)execution.onEvent!({type:'log',phase:'content',time:1,text:'Public log '+i});execution.onEvent!({type:'response',phase:'content',time:1,url:'https://debug.test/chapter',origin:'page',body});execution.onEvent!({type:'response',phase:'content',time:1,url:'https://debug.test/nested',origin:'request',body:'Nested request'});});
  await click('停止调试');expect(host.querySelectorAll('.source-debug-log li')).toHaveLength(300);expect(host.textContent).not.toContain('Public log 0');expect(host.textContent).toContain('Public log 304');
  await click('调试菜单');await click('正文源码');expect(host.querySelector('.source-debug-raw pre')!.textContent).toBe(body);expect(host.querySelector('.source-debug-raw script')).toBeNull();
  await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('[aria-label="关闭"]')].at(-1)!.click());vi.mocked(debugSource).mockResolvedValue(completed());await click('开始调试');
  await act(async()=>old.resolve(completed('Old completion')));expect(host.textContent).not.toContain('Old completion');expect(host.textContent).not.toContain('Public log 304');expect(host.textContent).toContain('Fresh');
  await click('调试菜单');await click('正文源码');expect(host.textContent).toContain('暂无源码');
});

for(const keyword of ['  ','Public','https://debug.test/book','发现::/explore','++/toc','--/chapter'])it('initializes and submits configured debug input '+JSON.stringify(keyword),async()=>{
  await mount(true,vi.fn(),{...source,ruleSearch:{checkKeyWord:keyword}});const expected=keyword.trim()?keyword:'我的';
  expect(host.querySelector<HTMLInputElement>('[aria-label="调试输入"]')!.value).toBe(expected);expect(debugSource).not.toHaveBeenCalled();
  vi.mocked(debugSource).mockResolvedValue(completed());await click('开始调试');expect(vi.mocked(debugSource).mock.calls[0][1]).toBe(expected);
});
it('updates an untouched default but preserves explicit input including empty text across same-source changes',async()=>{
  const close=vi.fn();await mount(false,close,{...source,ruleSearch:{checkKeyWord:'First'}});
  const render=async(value:string,url=source.bookSourceUrl)=>act(async()=>root!.render(createElement(SourceDebugger,{source:{...source,bookSourceUrl:url,ruleSearch:{checkKeyWord:value}},close})));
  const value=()=>host.querySelector<HTMLInputElement>('[aria-label="调试输入"]')!.value;
  await render('Second');expect(value()).toBe('Second');await input('Explicit');await render('Third');expect(value()).toBe('Explicit');
  vi.mocked(debugSource).mockResolvedValue(completed());await click('开始调试');expect(vi.mocked(debugSource).mock.calls.at(-1)![1]).toBe('Explicit');
  await input('');await render('Fourth');expect(value()).toBe('');await click('开始调试');expect(debugSource).toHaveBeenCalledTimes(1);
  await render('New source','https://debug.test/other');expect(value()).toBe('New source');
});
