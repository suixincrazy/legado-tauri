import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {RemoteBooks} from './RemoteBooks';
import {RemoteBookLog} from './RemoteBookLog';
import {RemoteBookHelp} from './RemoteBookHelp';
import * as storage from './storage';
import {saveFile} from './files';
import {recordRemoteBookEvent,remoteBookLog,clearRemoteBookLog} from './remote-book-log';
import {davRequest} from './backup-transport';
vi.mock('./files',()=>({saveFile:vi.fn(async()=>true)}));
vi.mock('./backup-transport',async original=>({...await original<typeof import('./backup-transport')>(),davRequest:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const server={id:'public',name:'Public library',url:'https://books.test/library/',username:'account-fixture',password:'secret-fixture'};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
const flush=()=>act(async()=>{await remoteBookLog();await new Promise(resolve=>setTimeout(resolve,0));});
const button=(label:string)=>{const buttons=Array.from(host.querySelectorAll<HTMLButtonElement>('button'));const found=buttons.find(node=>node.getAttribute('aria-label')===label||node.textContent?.trim()===label);if(!found)throw new Error('Missing '+label);return found;};
const click=async(label:string)=>{await act(async()=>button(label).click());await flush();};
const escape=async()=>{await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));await flush();};
async function change(selector:string,value:string){await act(async()=>{const node=host.querySelector<HTMLInputElement|HTMLSelectElement>(selector)!;Object.getOwnPropertyDescriptor(node.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value')!.set!.call(node,value);node.dispatchEvent(new Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}));});await flush();}
beforeEach(async()=>{await remoteBookLog();const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();await clearRemoteBookLog();vi.mocked(saveFile).mockReset().mockResolvedValue(true);vi.mocked(davRequest).mockReset().mockResolvedValue({status:207,text:'<multistatus xmlns="DAV:"/>'});host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();await remoteBookLog();vi.restoreAllMocks();});
async function logs(){await act(async()=>root.render(<RemoteBookLog close={()=>{}}/>));await flush();}
async function remote(){await act(async()=>root.render(<RemoteBooks books={[]} refresh={async()=>{}} notify={()=>{}} close={()=>{}}/>));await flush();}
it('opens help on first visit, remembers acknowledgement and keeps manual help and log entries available without a server',async()=>{
  await remote();expect(host.querySelector('[aria-label="远程书籍帮助"][role="dialog"]')).not.toBeNull();expect(host.textContent).toContain('独立配置');await click('知道了');expect(await storage.preference('remoteBookHelpSeen',false)).toBe(true);
  await act(async()=>root.render(<div/>));await remote();expect(host.querySelector('[aria-label="远程书籍帮助"][role="dialog"]')).toBeNull();await click('远程书籍帮助');await escape();expect(host.querySelector('[aria-label="远程书籍帮助"][role="dialog"]')).toBeNull();await click('远程书籍日志');expect(host.textContent).toContain('暂无远程书籍日志');
});
it('shows a help persistence failure and permits retry without claiming acknowledgement',async()=>{
  const close=vi.fn();await act(async()=>root.render(<RemoteBookHelp close={close}/>));vi.spyOn(storage,'put').mockRejectedValueOnce(new Error('Full'));await click('知道了');expect(host.textContent).toContain('未能保存');expect(close).not.toHaveBeenCalled();await click('知道了');expect(close).toHaveBeenCalledOnce();
});
it('updates a live list, filters results, opens detail and exports the selected snapshot',async()=>{
  await logs();await act(async()=>{await recordRemoteBookEvent('directory','success',server,'Folder','读取 2 项');await recordRemoteBookEvent('import','error',server,'Fail.txt','',new Error('HTTP 503'));});await flush();expect(host.querySelectorAll('.remote-log-list button')).toHaveLength(2);
  await change('[aria-label="日志结果筛选"]','error');expect(host.querySelectorAll('.remote-log-list button')).toHaveLength(1);await act(async()=>host.querySelector<HTMLButtonElement>('.remote-log-list button')!.click());expect(host.textContent).toContain('HTTP 503');await escape();expect(host.querySelector('[aria-label="操作日志详情"]')).toBeNull();
  await click('导出当前日志');expect(saveFile).toHaveBeenCalledOnce();expect(vi.mocked(saveFile).mock.lastCall![1]).toContain('Fail.txt');expect(vi.mocked(saveFile).mock.lastCall![1]).not.toContain('Folder');expect(host.textContent).toContain('已发起导出 1 条');expect(host.textContent).toContain('浏览器下载列表确认保存');
  await change('[aria-label="筛选操作日志"]','no match');expect(host.textContent).toContain('没有匹配的日志');expect(button('导出当前日志').disabled).toBe(true);
});
it('cancels clear without writes and confirms clearing all rows even under a filter',async()=>{
  await recordRemoteBookEvent('directory','success',server,'Folder');await recordRemoteBookEvent('import','error',server,'Fail.txt');await logs();await change('[aria-label="日志结果筛选"]','error');await click('清空远程书籍日志');expect(host.textContent).toContain('全部 2 条');await escape();expect(await remoteBookLog()).toHaveLength(2);
  await click('清空远程书籍日志');await click('取消');expect(await remoteBookLog()).toHaveLength(2);await click('清空远程书籍日志');await click('清空全部日志');expect(await remoteBookLog()).toEqual([]);expect(host.textContent).toContain('暂无远程书籍日志');
});
it('shows export cancellation and failure without mutating saved rows',async()=>{
  await recordRemoteBookEvent('import','success',server,'Keep.txt');const before=await remoteBookLog();await logs();vi.mocked(saveFile).mockResolvedValueOnce(false);await click('导出当前日志');expect(host.textContent).toContain('已取消导出');vi.mocked(saveFile).mockRejectedValueOnce(new Error('Public failure'));await click('导出当前日志');expect(host.textContent).toContain('导出失败');expect(await remoteBookLog()).toEqual(before);
});
it('keeps the clear dialog and existing rows after a storage failure and allows retry',async()=>{
  await recordRemoteBookEvent('import','success');await logs();await click('清空远程书籍日志');vi.spyOn(storage,'remove').mockRejectedValueOnce(new Error('Full'));await click('清空全部日志');expect(await remoteBookLog()).toHaveLength(1);expect(host.querySelector('[aria-label="清空远程书籍日志？"]')).not.toBeNull();await click('清空全部日志');expect(await remoteBookLog()).toEqual([]);
});
it('records real directory errors and retries with redacted diagnostics while logs stay open',async()=>{
  await storage.put('settings','remoteBookHelpSeen',true);await storage.put('settings','remoteBooks',{servers:[server],selectedId:server.id});vi.mocked(davRequest).mockResolvedValueOnce({status:503,text:'private response body'});await remote();expect((await remoteBookLog())[0].status).toBe('error');await click('重试目录');expect((await remoteBookLog()).map(row=>row.status)).toEqual(['success','error']);await click('远程书籍日志');expect(host.querySelectorAll('.remote-log-list button')).toHaveLength(2);expect(JSON.stringify(await remoteBookLog())).not.toContain('private response body');
});
it('keeps long lists independently scrollable and traps keyboard focus inside detail',async()=>{
  await Promise.all(Array.from({length:50},(_,i)=>recordRemoteBookEvent('directory','success',server,'Public '+i)));await logs();expect(host.querySelectorAll('.remote-log-list button')).toHaveLength(50);await act(async()=>{const row=host.querySelector<HTMLButtonElement>('.remote-log-list button')!;row.focus();row.click();});
  await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true})));expect(document.activeElement?.textContent).toBe('返回日志');await escape();expect(document.activeElement?.closest('.remote-log-list')).not.toBeNull();
});
