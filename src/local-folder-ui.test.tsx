import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {LocalFolderImport} from './LocalFolderImport';
import App from './App';
import * as storage from './storage';
import {pickLocalFolder,LOCAL_BOOK_LIMIT,type LocalFolder,type LocalFolderEntry} from './local-folder';
import {uploadLocalBook} from './webdav-books';
import {newBook,DEFAULT_SETTINGS} from './model';

vi.mock('./local-folder',async original=>({...await original<typeof import('./local-folder')>(),pickLocalFolder:vi.fn()}));
vi.mock('./webdav-books',async original=>({...await original<typeof import('./webdav-books')>(),uploadLocalBook:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const body=new TextEncoder().encode('Public body');
const entry=(path:string,directory=false,size=body.length):LocalFolderEntry=>({path:path.split('/'),name:path.split('/').pop()!,directory,size,modified:1000});
let host:HTMLDivElement,root:ReturnType<typeof createRoot>,closed=vi.fn<()=>void>(),refresh=vi.fn<()=>Promise<void>>(),source:LocalFolder;
const flush=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,0));});
async function until(check:()=>void){for(let i=0;i<50;i++){await flush();try{check();return;}catch(error){if(i===49)throw error;}}}
const button=(label:string)=>{const value=Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(node=>node.textContent?.trim()===label||node.getAttribute('aria-label')===label);if(!value)throw new Error('Missing '+label);return value;};
const click=async(label:string)=>{await act(async()=>button(label).click());await flush();};
async function change(label:string,value:string){await act(async()=>{const el=host.querySelector<HTMLInputElement|HTMLSelectElement>(`[aria-label="${label}"]`)!;Object.getOwnPropertyDescriptor(el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));});await flush();}
const states=()=>Array.from(host.querySelectorAll<HTMLElement>('.local-batch-list li')).map(node=>node.dataset.status);
const pickEntry=async(name:string)=>{await act(async()=>Array.from(host.querySelectorAll<HTMLButtonElement>('.local-folder-entry')).find(node=>node.querySelector('strong')?.textContent===name)!.click());await flush();};
beforeEach(async()=>{
  await storage.all('books');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();await storage.put('settings','txtTocRules',[]);
  source={name:'Public 中文%',note:'Browser snapshot fixture',list:vi.fn(async path=>path.length?[entry('Folder/Same.txt')]:[entry('Folder',true),entry('Same.txt'),entry('Retry.txt'),entry('Unsupported.zip'),entry('Large.txt',false,LOCAL_BOOK_LIMIT+1)]),read:vi.fn(async()=>body),close:vi.fn(async()=>{})};
  vi.mocked(pickLocalFolder).mockReset().mockResolvedValue(source);vi.mocked(uploadLocalBook).mockReset();closed=vi.fn();refresh=vi.fn(async()=>{});host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();});
async function render(){await act(async()=>root.render(<LocalFolderImport books={await storage.all('books')} close={closed} refresh={refresh} notify={()=>{}}/>));await flush();}
async function chosen(){await render();await click('选择本地目录');}

it('keeps all data on chooser cancellation or permission error and closes its own session on unmount',async()=>{
  const saved=newBook('Kept','txt',[{title:'One',content:'Body'}]);await storage.put('books',saved.id,saved);vi.mocked(pickLocalFolder).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('目录权限失效'));await render();await click('选择本地目录');expect(host.textContent).toContain('已取消选择');await click('选择本地目录');expect(host.textContent).toContain('目录权限失效');expect(await storage.all('books')).toEqual([saved]);
  await click('选择本地目录');await act(async()=>root.render(<div>Closed</div>));expect(source.close).toHaveBeenCalledOnce();
});
it('shows paths, metadata, existing copies and unsupported limits without reading content',async()=>{
  const kept={...newBook('Same','txt',[]),localFileName:'Same.txt'};await storage.put('books',kept.id,kept);await chosen();expect(host.textContent).toContain('书架已有 1 本');expect(host.textContent).toContain('超过 50 MB');expect(host.textContent).toContain('暂不支持此格式');expect(host.querySelectorAll('[role="checkbox"]')).toHaveLength(2);expect(source.read).not.toHaveBeenCalled();await pickEntry('Folder');expect(host.textContent).toContain('Folder/Same.txt');await click('返回上级目录');expect(button('返回上级目录').disabled).toBe(true);
});
it('selects visible supported entries, clears on filtering/scanning but retains selection on sorting, and confirms before read',async()=>{
  await chosen();await click('全选可见');expect(host.querySelectorAll('[aria-checked=true]')).toHaveLength(2);await click('反选可见');expect(host.querySelectorAll('[aria-checked=true]')).toHaveLength(0);await pickEntry('Same.txt');await change('本地文件排序','size');expect(host.querySelectorAll('[aria-checked=true]')).toHaveLength(1);
  await change('筛选本地文件','Retry');expect(host.querySelectorAll('[aria-checked=true]')).toHaveLength(0);await click('全选可见');await click('导入所选（1）');expect(states()).toEqual(['pending']);expect(source.read).not.toHaveBeenCalled();await click('返回选择');await change('筛选本地文件','');await click('全选可见');await click('重新扫描目录');expect(host.querySelectorAll('[aria-checked=true]')).toHaveLength(0);
  await change('扫描范围','recursive');expect(host.textContent).toContain('Folder/Same.txt');expect(host.querySelectorAll('[role=checkbox]')).toHaveLength(3);expect(source.read).not.toHaveBeenCalled();
});
it('imports after confirmation, retries only failed files and never automatically uploads',async()=>{
  let fail=true;vi.mocked(source.read).mockImplementation(async item=>{if(fail&&item.name==='Retry.txt')throw new Error('权限失效');return body;});await storage.put('settings','bookAutoUpload',true);await chosen();await click('全选可见');await click('导入所选（2）');await click('开始批量导入');await until(()=>expect(states().sort()).toEqual(['failed','success']));expect(await storage.all('books')).toHaveLength(1);
  fail=false;await click('重试失败项（1）');await until(()=>expect(states()).toEqual(['success','success']));expect(source.read).toHaveBeenCalledTimes(3);expect(await storage.all('books')).toHaveLength(2);expect(uploadLocalBook).not.toHaveBeenCalled();
});
it('cancels scans, discards late lists, and can retry without leaving a partial selectable list',async()=>{
  let finish!:(items:LocalFolderEntry[])=>void,signal:AbortSignal|undefined;vi.mocked(source.list).mockImplementationOnce(async(_path,current)=>{signal=current;return new Promise(resolve=>{finish=resolve;});});await chosen();await click('取消扫描');expect(signal?.aborted).toBe(true);await act(async()=>finish([entry('Late.txt')]));expect(host.textContent).not.toContain('Late.txt');expect(host.querySelectorAll('[role=checkbox]')).toHaveLength(0);await click('重新扫描目录');expect(host.querySelectorAll('[role=checkbox]')).toHaveLength(2);
});
it('confirms Escape during active import and keeps completed results while continuing cancelled items',async()=>{
  let finish!:(bytes:Uint8Array)=>void,signal:AbortSignal|undefined,slow=true;vi.mocked(source.read).mockImplementation(async(item,current)=>{if(item.name==='Same.txt'&&slow){signal=current;return new Promise(resolve=>{finish=resolve;});}return body;});await chosen();await click('全选可见');await click('导入所选（2）');await click('开始批量导入');await until(()=>expect(states()).toEqual(['success','reading']));
  await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));await click('继续导入');expect(signal?.aborted).toBe(false);await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));await click('停止并查看结果');expect(signal?.aborted).toBe(true);await act(async()=>finish(body));await flush();expect(states()).toEqual(['success','cancelled']);slow=false;await click('继续已取消项（1）');await until(()=>expect(states()).toEqual(['success','success']));expect(await storage.all('books')).toHaveLength(2);
});
it('keeps successful copies after refresh failure, releases a late picked folder and cancels on unmount',async()=>{
  refresh.mockRejectedValueOnce(new Error('Refresh fixture'));await chosen();await pickEntry('Same.txt');await click('导入所选（1）');await click('开始批量导入');await until(()=>expect(states()).toEqual(['success']));expect(host.textContent).not.toContain('重试失败');await click('完成');
  let finish!:(folder:LocalFolder)=>void;vi.mocked(pickLocalFolder).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));await click('选择目录');await act(async()=>root.render(<div>Closed</div>));const late={...source,close:vi.fn(async()=>{})};await act(async()=>finish(late));expect(late.close).toHaveBeenCalledOnce();
});
it('opens the complete directory page from the bookshelf menu',async()=>{
  await storage.put('settings','reader',{...DEFAULT_SETTINGS,welcomeShowTime:0});await act(async()=>root.render(<App/>));await flush();await click('更多选项');await click('本地目录导入');expect(host.querySelector('[role=dialog][aria-label="本地目录导入"]')).not.toBeNull();
});
