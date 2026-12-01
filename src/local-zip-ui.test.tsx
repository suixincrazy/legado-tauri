import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {strToU8,zipSync} from 'fflate';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {LocalZipImport} from './LocalZipImport';
import App from './App';
import * as storage from './storage';
import {pickZipSource,type ZipSource} from './local-zip-picker';
import {newBook,DEFAULT_SETTINGS} from './model';

vi.mock('./local-zip-picker',()=>({pickZipSource:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const body=strToU8('Public body'),bytes=()=>zipSync({'A/Same.txt':body,'B/Same.txt':body,'Bad.epub':body,'Empty.txt':new Uint8Array(),'Nested.zip':body,'../bad.txt':body});
let host:HTMLDivElement,root:ReturnType<typeof createRoot>,refresh:ReturnType<typeof vi.fn<()=>Promise<void>>>,source:ZipSource;
const flush=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,0));});
async function until(check:()=>void){for(let i=0;i<70;i++){await flush();try{check();return;}catch(error){if(i===69)throw error;}}}
const button=(label:string)=>{const value=Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(node=>node.textContent?.trim()===label||node.getAttribute('aria-label')===label);if(!value)throw new Error('Missing '+label);return value;};
const click=async(label:string)=>{await act(async()=>button(label).click());await flush();};
async function change(label:string,value:string){await act(async()=>{const el=host.querySelector<HTMLInputElement|HTMLSelectElement>(`[aria-label="${label}"]`)!;Object.getOwnPropertyDescriptor(el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));});await flush();}
const states=()=>Array.from(host.querySelectorAll<HTMLElement>('.local-batch-list li')).map(node=>node.dataset.status);
beforeEach(async()=>{await storage.all('books');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();await storage.put('settings','txtTocRules',[]);source={name:'Public %.zip',read:vi.fn(async()=>bytes())};vi.mocked(pickZipSource).mockReset().mockResolvedValue(source);refresh=vi.fn(async()=>{});host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();});
async function render(){await act(async()=>root.render(<LocalZipImport books={await storage.all('books')} close={()=>{}} refresh={refresh} notify={()=>{}}/>));await flush();}
async function chosen(){await render();await click('选择本地 ZIP');await until(()=>expect(host.querySelectorAll('[role=checkbox]')).toHaveLength(4));}

it('shows blocked paths, compressed sizes, literal source names and duplicate-copy hints before confirmation',async()=>{
  const kept={...newBook('Same','txt',[]),localFileName:'Same.txt'};await storage.put('books',kept.id,kept);await chosen();expect(host.textContent).toContain('Public %.zip');expect(host.textContent).toContain('A/Same.txt');expect(host.textContent).toContain('压缩后');expect(host.textContent).toContain('不递归');expect(host.textContent).toContain('成员路径无效');expect(host.textContent).toContain('书架已有 1 本');expect(await storage.all('books')).toEqual([kept]);
});
it('clears selection on name/type filters, keeps sorting selection and confirms before creating any copy',async()=>{
  await chosen();await click('全选可见');expect(host.querySelectorAll('[aria-checked=true]')).toHaveLength(4);await click('反选可见');expect(host.querySelectorAll('[aria-checked=true]')).toHaveLength(0);
  await change('筛选 ZIP 成员','Same');await click('全选可见');await change('ZIP 成员排序','size');expect(host.querySelectorAll('[aria-checked=true]')).toHaveLength(2);await change('ZIP 成员类型','txt');expect(host.querySelectorAll('[aria-checked=true]')).toHaveLength(0);
  await click('全选可见');await click('导入所选（2）');expect(host.querySelector('[aria-label="确认ZIP导入"]')).not.toBeNull();expect(host.querySelector('[aria-label="创建目录分组"]')).toBeNull();expect(await storage.all('books')).toEqual([]);await click('返回选择');expect(await storage.all('books')).toEqual([]);
});
it('keeps successful copies after malformed/empty members, only retries failed items and survives refresh failure',async()=>{
  await chosen();await click('全选可见');await click('导入所选（4）');refresh.mockRejectedValueOnce(new Error('Refresh fixture'));await click('开始批量导入');await until(()=>expect(states()).toEqual(['success','success','failed','failed']));const saved=await storage.all('books');expect(saved).toHaveLength(2);await click('重试失败项（2）');await until(()=>expect(states()).toEqual(['success','success','failed','failed']));expect(await storage.all('books')).toEqual(saved);
});
it('keeps an existing list on picker cancellation, invalid ZIP or stopped reads, ignores late bytes',async()=>{
  await chosen();await click('全选可见');vi.mocked(pickZipSource).mockResolvedValueOnce(null);await click('选择 ZIP');expect(host.textContent).toContain('已取消选择');expect(host.querySelectorAll('[aria-checked=true]')).toHaveLength(4);
  vi.mocked(pickZipSource).mockResolvedValueOnce({name:'Bad.zip',read:async()=>body});await click('选择 ZIP');expect(host.querySelector('[role=alert]')).not.toBeNull();expect(host.querySelectorAll('[aria-checked=true]')).toHaveLength(4);
  let finish!:(value:Uint8Array)=>void,signal:AbortSignal|undefined;vi.mocked(pickZipSource).mockResolvedValueOnce({name:'Slow.zip',read:async current=>{signal=current;return new Promise(resolve=>{finish=resolve;});}});await click('选择 ZIP');await click('取消读取');expect(signal?.aborted).toBe(true);await act(async()=>finish(zipSync({'Late.txt':body})));await flush();expect(host.textContent).not.toContain('Late.txt');expect(host.textContent).toContain('Public %.zip');
});
it('confirms Escape while importing, cancels the current member and continues only pending copies',async()=>{
  await chosen();await change('筛选 ZIP 成员','Same');await click('全选可见');await click('导入所选（2）');const original=storage.addBookCopy;let finish!:(value:void)=>void,second=true;
  vi.spyOn(storage,'addBookCopy').mockImplementation(async(book,signal,group)=>{if(second&&book.archiveOrigin?.path[0]==='B'){await new Promise<void>(resolve=>{finish=resolve;});}return original(book,signal,group);});await click('开始批量导入');await until(()=>expect(states()).toEqual(['success','saving']));
  await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));expect(host.querySelector('[aria-label="停止ZIP导入？"]')).not.toBeNull();await click('继续导入');await click('取消剩余导入');await act(async()=>finish());await until(()=>expect(states()).toEqual(['success','cancelled']));second=false;await click('继续已取消项（1）');await until(()=>expect(states()).toEqual(['success','success']));expect(await storage.all('books')).toHaveLength(2);
});
it('opens filename rules, cleans a late picker on unmount and exposes the bookshelf entry',async()=>{
  await chosen();await click('文件名规则');expect(host.querySelector('[aria-label="文件名解析规则"]')).not.toBeNull();await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
  let finish!:(s:ZipSource)=>void;vi.mocked(pickZipSource).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));await click('选择 ZIP');await act(async()=>root.render(<div>Closed</div>));const late={name:'Late.zip',read:vi.fn(async()=>bytes())};await act(async()=>finish(late));expect(late.read).not.toHaveBeenCalled();
  await storage.put('settings','reader',{...DEFAULT_SETTINGS,welcomeShowTime:0});await act(async()=>root.render(<App/>));await flush();await click('更多选项');await click('本地 ZIP 导入');expect(host.querySelector('[aria-label="本地 ZIP 导入"]')).not.toBeNull();
});
