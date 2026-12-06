import 'fake-indexeddb/auto';
import {act,StrictMode,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {SourceManager} from './SourceManager';
import {checkSource} from './source-management';
import * as storage from './storage';
import type {Source} from './model';
import {defaultSourceCheckOptions} from './source-check-options';

vi.mock('./source-management',async original=>({...await original<typeof import('./source-management')>(),checkSource:vi.fn()}));
const source:Source={bookSourceUrl:'https://public-check.test/first',bookSourceName:'First',respondTime:5,checkResult:{status:'ok',time:1,message:'Prior',stages:[]}};
const second={...source,bookSourceUrl:'https://public-check.test/second',bookSourceName:'Second'},third={...source,bookSourceUrl:'https://public-check.test/third',bookSourceName:'Third'};
const outcome={respondTime:20,checkResult:{status:'ok' as const,time:2,message:'Fresh',stages:['完成']}};
let root:ReturnType<typeof createRoot>|undefined,host:HTMLElement,toolbar:HTMLElement;const notify=vi.fn();
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve};}
beforeEach(async()=>{(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;await storage.all('sources');const db=await openDB('legado-reader');for(const n of db.objectStoreNames)await db.clear(n);db.close();await storage.saveSources([source,second,third]);host=document.createElement('div');toolbar=document.createElement('div');toolbar.id='source-toolbar';host.setAttribute('role','dialog');host.append(toolbar);document.body.append(host);root=createRoot(host.appendChild(document.createElement('div')));});
afterEach(async()=>{if(root)await act(async()=>root!.unmount());root=undefined;host.remove();vi.resetAllMocks();delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;});
async function click(label:string){await act(async()=>{const button=[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label);expect(button).toBeDefined();button!.click();});}
async function mount(initial=[source,second,third]){
  function Manager(){const [sources,setSources]=useState<Source[]>(initial);return <SourceManager sources={sources} books={[]} refresh={async()=>setSources(await storage.all('sources'))} notify={notify} login={()=>{}} search={()=>{}}/>;}
  await act(async()=>root!.render(<StrictMode><Manager/></StrictMode>));await click('书源管理菜单');await click('校验书源');
}
async function waitCalls(n:number){await act(async()=>{await vi.waitFor(()=>expect(checkSource).toHaveBeenCalledTimes(n));});}
it('keeps committed results, aborts current transport, leaves queued sources untouched and runs fresh after cleanup',async()=>{
  const slow=deferred<typeof outcome>();vi.mocked(checkSource).mockResolvedValueOnce(outcome).mockReturnValueOnce(slow.promise).mockResolvedValue(outcome);
  await mount();await click('校验当前列表');await waitCalls(2);const signal=vi.mocked(checkSource).mock.calls[1][3].signal!;
  await click('停止校验');expect(signal.aborted).toBe(true);expect(host.textContent).toContain('已停止校验');
  await click('校验当前列表');expect(checkSource).toHaveBeenCalledTimes(2);
  await act(async()=>slow.resolve({...outcome,respondTime:999}));await waitCalls(5);
  await act(async()=>{await vi.waitFor(()=>expect(notify).toHaveBeenCalled());});
  const stored=await storage.all<Source>('sources');expect(stored.map(v=>v.respondTime)).toEqual([20,20,20]);expect(vi.mocked(checkSource).mock.calls[2][3].signal?.aborted).toBe(false);expect(notify).toHaveBeenLastCalledWith('校验完成，已保存 3 个结果');
});
for(const action of ['close','escape','back','pagehide','beforeunload','unmount'] as const)it('cancels when leaving the check through '+action,async()=>{
  const slow=deferred<typeof outcome>();vi.mocked(checkSource).mockReturnValue(slow.promise);await mount();await click('校验当前列表');await waitCalls(1);const signal=vi.mocked(checkSource).mock.calls[0][3].signal!;
  if(action==='close')await click('关闭');
  else if(action==='escape')await act(async()=>host.querySelector('.source-check')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
  else if(action==='back')await act(async()=>host.dispatchEvent(new Event('legado-page-back',{cancelable:true})));
  else if(action==='pagehide'||action==='beforeunload')await act(async()=>window.dispatchEvent(new Event(action)));
  else{await act(async()=>root!.unmount());root=undefined;}
  expect(signal.aborted).toBe(true);await act(async()=>slow.resolve(outcome));expect(checkSource).toHaveBeenCalledTimes(1);expect(await storage.all('sources')).toEqual([source,second,third]);expect(notify).not.toHaveBeenCalled();
  if(action==='pagehide'||action==='beforeunload')expect(host.textContent).toContain('已停止校验');
});
it('rejects a source changed while checking and reports its actual skipped result',async()=>{
  const slow=deferred<typeof outcome>();vi.mocked(checkSource).mockReturnValueOnce(slow.promise).mockResolvedValue(outcome);await mount();await click('校验当前列表');await waitCalls(1);
  const changed={...source,bookSourceName:'Concurrent',customOrder:55,extra:{current:true}};await act(async()=>storage.saveSources([changed]));await act(async()=>slow.resolve(outcome));await waitCalls(3);
  await act(async()=>{await vi.waitFor(()=>expect(notify).toHaveBeenCalled());});expect((await storage.all<Source>('sources')).find(v=>v.bookSourceUrl===source.bookSourceUrl)).toEqual(changed);
  expect(host.textContent).toContain('书源已变更或删除，未保存校验结果');expect(notify).toHaveBeenLastCalledWith('校验完成，已保存 2 个结果，跳过 1 个已变更或删除的书源');
});
it('checks only selected visible sources and does not enqueue an unselected source',async()=>{
  vi.mocked(checkSource).mockResolvedValue(outcome);await mount();await act(async()=>host.querySelector<HTMLInputElement>('[aria-label="选择 Second"]')!.click());await click('校验选中');await waitCalls(1);
  await act(async()=>{await vi.waitFor(()=>expect(notify).toHaveBeenCalled());});expect(vi.mocked(checkSource).mock.calls[0][0]).toEqual(second);expect((await storage.all<Source>('sources')).filter(v=>v.bookSourceUrl!==second.bookSourceUrl)).toEqual([source,third]);
});

it('validates the fallback against current selected sources and performs no writes if any keyword is missing',async()=>{
  await mount();await act(async()=>{const field=host.querySelector<HTMLInputElement>('[aria-label="校验关键词"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,'');field.dispatchEvent(new Event('input',{bubbles:true}));});
  const before=await storage.backupData();await click('校验当前列表');await vi.waitFor(async()=>{await act(async()=>{});expect(host.textContent).toContain('部分书源未配置有效校验关键词');});
  expect(checkSource).not.toHaveBeenCalled();const after=await storage.backupData();after.created=before.created;expect(after).toEqual(before);
});

it('checks valid configured sources with an empty fallback and ignores unselected missing keywords',async()=>{
  const configured={...source,ruleSearch:{checkKeyWord:'Configured'}};await storage.saveSources([configured]);await mount([configured,second,third]);
  await act(async()=>{host.querySelector<HTMLInputElement>('[aria-label="选择 First"]')!.click();const field=host.querySelector<HTMLInputElement>('[aria-label="校验关键词"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,'');field.dispatchEvent(new Event('input',{bubbles:true}));});
  vi.mocked(checkSource).mockResolvedValue(outcome);await click('校验选中');await waitCalls(1);expect(vi.mocked(checkSource).mock.calls[0][0]).toEqual(configured);expect(vi.mocked(checkSource).mock.calls[0][1]).toBe('');
});
it('waits for every canceled concurrent worker before starting the replacement',async()=>{
  await storage.saveSourceCheckOptions({...defaultSourceCheckOptions,concurrency:2});
  const one=deferred<typeof outcome>(),two=deferred<typeof outcome>();vi.mocked(checkSource).mockReturnValueOnce(one.promise).mockReturnValueOnce(two.promise).mockResolvedValue(outcome);
  await mount();await click('校验当前列表');await waitCalls(2);const signals=vi.mocked(checkSource).mock.calls.map(call=>call[3].signal!);await click('停止校验');expect(signals.every(signal=>signal.aborted)).toBe(true);
  await click('校验当前列表');await act(async()=>one.resolve({...outcome,respondTime:998}));expect(checkSource).toHaveBeenCalledTimes(2);expect(await storage.all('sources')).toEqual([source,second,third]);
  await act(async()=>two.resolve({...outcome,respondTime:999}));await waitCalls(5);await act(async()=>{await vi.waitFor(()=>expect(notify).toHaveBeenCalled());});expect((await storage.all<Source>('sources')).map(v=>v.respondTime)).toEqual([20,20,20]);expect(notify).toHaveBeenLastCalledWith('校验完成，已保存 3 个结果');
});
for(const action of ['close','escape','back','unmount'] as const)it('cancels all concurrent workers through '+action+' and never starts queued work',async()=>{
  await storage.saveSourceCheckOptions({...defaultSourceCheckOptions,concurrency:2});const one=deferred<typeof outcome>(),two=deferred<typeof outcome>();vi.mocked(checkSource).mockReturnValueOnce(one.promise).mockReturnValueOnce(two.promise);
  await mount();await click('校验当前列表');await waitCalls(2);const signals=vi.mocked(checkSource).mock.calls.map(call=>call[3].signal!);
  if(action==='close')await click('关闭');else if(action==='escape')await act(async()=>host.querySelector('.source-check')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));else if(action==='back')await act(async()=>host.dispatchEvent(new Event('legado-page-back',{cancelable:true})));else{await act(async()=>root!.unmount());root=undefined;}
  expect(signals.every(signal=>signal.aborted)).toBe(true);await act(async()=>{one.resolve(outcome);two.resolve(outcome);});expect(checkSource).toHaveBeenCalledTimes(2);expect(await storage.all('sources')).toEqual([source,second,third]);expect(notify).not.toHaveBeenCalled();
});
