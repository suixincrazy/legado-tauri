import 'fake-indexeddb/auto';
import {act,StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {SourceCheckConfig} from './SourceCheckConfig';
import {defaultSourceCheckOptions} from './source-check-options';
import * as storage from './storage';

vi.mock('./storage',()=>({saveSourceCheckOptions:vi.fn()}));
let host:HTMLElement,root:ReturnType<typeof createRoot>;const close=vi.fn(),saved=vi.fn();
beforeEach(async()=>{(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;host=document.createElement('div');document.body.append(host);root=createRoot(host);await act(async()=>root.render(<StrictMode><SourceCheckConfig options={defaultSourceCheckOptions} close={close} saved={saved}/></StrictMode>));});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.resetAllMocks();delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;});
async function click(label:string){const node=[...host.querySelectorAll<HTMLElement>('button,input')].find(e=>e.getAttribute('aria-label')===label||e.textContent===label)!;expect(node).toBeDefined();await act(async()=>node.click());}
async function timeout(value:string){await act(async()=>{const input=host.querySelector<HTMLInputElement>('[aria-label="校验超时秒数"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});}
async function concurrency(value:string){await act(async()=>{const input=host.querySelector<HTMLInputElement>('[aria-label="同时校验书源数"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});}
it('keeps unsaved changes local and cancels without writes',async()=>{await click('校验正文');await timeout('2');await click('取消');expect(close).toHaveBeenCalledOnce();expect(storage.saveSourceCheckOptions).not.toHaveBeenCalled();expect(saved).not.toHaveBeenCalled();});
it('disables dependent stages when info or both branches are unchecked',async()=>{await click('校验详情');for(const label of ['校验目录','校验正文']){const el=host.querySelector<HTMLInputElement>('[aria-label="'+label+'"]')!;expect(el.checked).toBe(false);expect(el.disabled).toBe(true);}await click('校验搜索');await click('校验发现');expect(host.querySelector<HTMLInputElement>('[aria-label="校验详情"]')!.disabled).toBe(true);await click('保存设置');expect(host.textContent).toContain('请至少选择');expect(storage.saveSourceCheckOptions).not.toHaveBeenCalled();});
it('rejects blank, fractional and excessive timeouts while preserving the draft',async()=>{for(const value of ['', '1.5','301']){await timeout(value);await click('保存设置');expect(host.textContent).toContain('1–300');}expect(storage.saveSourceCheckOptions).not.toHaveBeenCalled();});
it('saves exact selected options only after confirmation',async()=>{vi.mocked(storage.saveSourceCheckOptions).mockResolvedValue(true);await click('校验正文');await timeout('12');await click('保存设置');expect(storage.saveSourceCheckOptions).toHaveBeenCalledWith({...defaultSourceCheckOptions,timeoutSeconds:12,content:false},expect.any(AbortSignal));expect(saved).toHaveBeenCalledWith({...defaultSourceCheckOptions,timeoutSeconds:12,content:false},true);});
it('uses Escape to abort an unfinished save and suppress late success',async()=>{let resolve!:(value:boolean)=>void;vi.mocked(storage.saveSourceCheckOptions).mockReturnValue(new Promise(done=>{resolve=done;}));await click('保存设置');const signal=vi.mocked(storage.saveSourceCheckOptions).mock.calls[0][1]!;await act(async()=>host.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));expect(signal.aborted).toBe(true);await act(async()=>resolve(true));expect(close).toHaveBeenCalledOnce();expect(saved).not.toHaveBeenCalled();});
it('validates concurrency before saving and preserves the chosen bound',async()=>{
  for(const value of ['','0','5','1.5','text']){await concurrency(value);await click('保存设置');expect(host.textContent).toContain('1–4');}expect(storage.saveSourceCheckOptions).not.toHaveBeenCalled();
  vi.mocked(storage.saveSourceCheckOptions).mockResolvedValue(true);await concurrency('4');await click('保存设置');expect(saved).toHaveBeenCalledWith({...defaultSourceCheckOptions,concurrency:4},true);
});
it('discards concurrency edits on cancel',async()=>{await concurrency('3');await click('取消');expect(close).toHaveBeenCalledOnce();expect(storage.saveSourceCheckOptions).not.toHaveBeenCalled();});
it('keeps fast mode opt-in and saves it independently from branch selection',async()=>{expect(host.querySelector<HTMLInputElement>('[aria-label="快速校验"]')!.checked).toBe(false);await click('快速校验');await click('校验发现');vi.mocked(storage.saveSourceCheckOptions).mockResolvedValue(true);await click('保存设置');expect(saved).toHaveBeenCalledWith({...defaultSourceCheckOptions,quickMode:true,discovery:false},true);});
it('discards fast mode edits on Escape without writing',async()=>{await click('快速校验');await act(async()=>host.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));expect(close).toHaveBeenCalledOnce();expect(storage.saveSourceCheckOptions).not.toHaveBeenCalled();});
