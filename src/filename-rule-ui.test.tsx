import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {FilenameRuleSettings} from './FilenameRuleSettings';
import {LocalFolderImport} from './LocalFolderImport';
import {FILENAME_RULE_KEY} from './filename-rule';
import * as storage from './storage';
import {pickFiles} from './files';
import App from './App';
import {DEFAULT_SETTINGS} from './model';

vi.mock('./files',async original=>({...await original<typeof import('./files')>(),pickFiles:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
const close=vi.fn(),notify=vi.fn();
const flush=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,0));});
const settled=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,120));});
const button=(label:string)=>{const buttons=Array.from(host.querySelectorAll<HTMLButtonElement>('button'));const found=buttons.find(el=>el.textContent?.trim()===label||el.getAttribute('aria-label')===label);if(!found)throw new Error('Missing '+label);return found;};
const click=async(label:string)=>{await act(async()=>button(label).click());await flush();};
async function change(label:string,value:string){await act(async()=>{const el=host.querySelector<HTMLInputElement|HTMLTextAreaElement>(`[aria-label="${label}"]`)!;Object.getOwnPropertyDescriptor(el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));});await flush();}
async function render(){await act(async()=>root.render(<FilenameRuleSettings close={close} notify={notify}/>));await flush();}
beforeEach(async()=>{await storage.all('books');const db=await openDB('legado-reader');for(const key of db.objectStoreNames)await db.clear(key);db.close();await storage.put('settings','txtTocRules',[]);await storage.put('settings','reader',{...DEFAULT_SETTINGS,welcomeShowTime:0});close.mockReset();notify.mockReset();host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();});

it('loads saved code, previews edited code without writes and cancels without changing settings',async()=>{
  const saved='var name="Saved";var author="Writer";';await storage.put('settings',FILENAME_RULE_KEY,saved);await render();expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe(saved);await click('填入示例');await click('预览解析结果');await settled();await vi.waitFor(()=>expect(host.textContent).toContain('书名：公开样例'));expect(host.textContent).toContain('作者：示例作者');expect(await storage.preference(FILENAME_RULE_KEY,'')).toBe(saved);await click('取消');expect(close).toHaveBeenCalledOnce();expect(await storage.all('books')).toEqual([]);
});
it('saves and reopens exact text, and only clears stored rules after Save',async()=>{
  await render();await click('填入示例');const text=host.querySelector<HTMLTextAreaElement>('textarea')!.value;await click('保存规则');expect(await storage.preference(FILENAME_RULE_KEY,'')).toBe(text);await act(async()=>root.render(<div/>));await render();expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe(text);await click('清空规则');expect(await storage.preference(FILENAME_RULE_KEY,'')).toBe(text);await click('保存规则');expect(await storage.preference(FILENAME_RULE_KEY,'missing')).toBe('');expect(notify).toHaveBeenLastCalledWith('已恢复默认文件名解析');
});
it('shows fallback results for invalid scripts and does not silently save during preview',async()=>{
  await render();await change('文件名脚本','throw new Error("broken")');await change('预览文件名','《Fallback》作者：Writer.txt');await click('预览解析结果');await settled();await vi.waitFor(()=>expect(host.textContent).toContain('书名：Fallback'));expect(host.textContent).toContain('作者：Writer');expect(host.textContent).toContain('脚本执行失败');expect(await storage.preference(FILENAME_RULE_KEY,'missing')).toBe('missing');
});
it('keeps an editable draft after storage failure and makes no duplicate writes on rapid Save',async()=>{
  await render();await click('填入示例');const put=vi.spyOn(storage,'put').mockRejectedValueOnce(new Error('Public storage failure'));await click('保存规则');expect(host.textContent).toContain('Public storage failure');expect(close).not.toHaveBeenCalled();put.mockRestore();const calls=vi.spyOn(storage,'put');await act(async()=>{button('保存规则').click();button('保存规则').click();});await settled();expect(calls).toHaveBeenCalledTimes(1);expect(close).toHaveBeenCalledOnce();
});
it('cancels preview on edit and rejects late results from the previous input',async()=>{
  let worker:BlockedWorker;
  class BlockedWorker {onmessage:(event:any)=>void=()=>{};onerror=()=>{};terminate=vi.fn();constructor(){worker=this;}postMessage(){}}
  vi.stubGlobal('Worker',BlockedWorker);await render();await change('文件名脚本','while(true){}');await click('预览解析结果');expect(host.textContent).toContain('正在预览');await change('预览文件名','Changed.txt');expect(worker!.terminate).toHaveBeenCalledOnce();await act(async()=>worker!.onmessage({data:{value:{name:'Late title',author:''}}}));expect(host.textContent).not.toContain('Late title');expect(host.querySelector('[aria-label="文件名预览结果"]')).toBeNull();
});
it('opens from the directory page and returns without discarding its parent page',async()=>{
  await act(async()=>root.render(<LocalFolderImport books={[]} close={close} refresh={async()=>{}} notify={notify}/>));await click('文件名规则');expect(host.querySelector('[aria-label="文件名解析规则"]')).not.toBeNull();await click('取消');expect(host.querySelector('[aria-label="文件名解析规则"]')).toBeNull();expect(host.querySelector('[aria-label="本地目录导入"]')).not.toBeNull();expect(close).not.toHaveBeenCalled();
});
it('applies the saved rule to the actual bookshelf single-file import entry',async()=>{
  await storage.put('settings',FILENAME_RULE_KEY,'var name="Menu title";var author="Menu writer";');vi.mocked(pickFiles).mockResolvedValueOnce([{name:'Public.txt',bytes:new TextEncoder().encode('Public body')}]);await act(async()=>root.render(<App/>));await flush();await click('更多选项');await click('添加本地');await settled();await vi.waitFor(async()=>expect((await storage.all<any>('books'))[0]).toMatchObject({name:'Menu title',author:'Menu writer',localFileName:'Public.txt'}));await click('更多选项');await click('文件名解析规则');expect(host.querySelector<HTMLTextAreaElement>('textarea')!.value).toContain('Menu title');
});
