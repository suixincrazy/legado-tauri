import 'fake-indexeddb/auto';
import {act,StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {strToU8,zipSync} from 'fflate';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {RemoteBooks} from './RemoteBooks';
import {davRequest,type DavRequest,type DavResponse} from './backup-transport';
import {newBook,type Book} from './model';
import * as storage from './storage';
import {defaultContent,createBackupArchive,readBackupArchive} from './backup-archive';
import {openLocalZip} from './local-zip';
import {remoteBookLog} from './remote-book-log';

vi.mock('./backup-transport',async original=>({...await original<typeof import('./backup-transport')>(),davRequest:vi.fn()}));
vi.mock('./local-zip',async original=>({...await original<typeof import('./local-zip')>(),openLocalZip:vi.fn(async(name:string,bytes:Uint8Array,signal?:AbortSignal)=>(await original<typeof import('./local-zip')>()).openLocalZip(name,bytes,signal))}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const server={id:'public',name:'Public DAV',url:'https://dav.test/library/',username:'public',password:'example'};
const body=strToU8('Public member body'),archive=()=>zipSync({'A/Same.txt':body,'B/Same.txt':body,'Bad.epub':body,'Empty.txt':new Uint8Array(),'Nested.zip':body});
const listing:DavResponse={status:207,text:'<multistatus xmlns="DAV:">'+['Public %.zip','Plain.txt','Other.rar','Folder/'].map(name=>`<response><href>${encodeURI(name)}</href><propstat><prop><resourcetype>${name.endsWith('/')?'<collection/>':''}</resourcetype></prop><status>HTTP/1.1 200 OK</status></propstat></response>`).join('')+'</multistatus>'};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>,refresh:ReturnType<typeof vi.fn<()=>Promise<void>>>;
const flush=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,0));});
async function until(check:()=>void){for(let i=0;i<70;i++){await flush();try{check();return;}catch(error){if(i===69)throw error;}}}
const button=(label:string)=>{const el=Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(node=>node.textContent?.trim()===label||node.getAttribute('aria-label')===label);if(!el)throw new Error('Missing '+label);return el;};
const click=async(label:string)=>{await act(async()=>button(label).click());await flush();};
async function selectZip(){await act(async()=>Array.from(host.querySelectorAll<HTMLButtonElement>('.remote-entry')).find(node=>node.querySelector('strong')?.textContent==='Public %.zip')!.click());await flush();}
async function input(label:string,value:string){await act(async()=>{const el=host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));});await flush();}
const states=()=>Array.from(host.querySelectorAll<HTMLElement>('.local-batch-list li')).map(node=>node.dataset.status);
const payload=async()=>{const value=JSON.parse(await storage.backup());delete value.created;return value;};
beforeEach(async()=>{
  await storage.all('books');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();
  await storage.put('settings','remoteBookHelpSeen',true);
  await storage.put('settings','remoteBooks',{servers:[server],selectedId:server.id});await storage.put('settings','txtTocRules',[]);
  vi.mocked(davRequest).mockReset().mockImplementation(async request=>request.method==='PROPFIND'?listing:{status:200,text:'',bytes:archive()});
  host=document.createElement('div');document.body.append(host);root=createRoot(host);refresh=vi.fn(async()=>{});
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.clearAllMocks();vi.restoreAllMocks();});
async function render(){await act(async()=>root.render(<StrictMode><RemoteBooks books={await storage.all('books')} close={()=>{}} refresh={refresh} notify={()=>{}}/></StrictMode>));await flush();}
async function members(){await render();await selectZip();await click('下载并查看成员');await until(()=>expect(host.querySelector('[aria-label="远程 ZIP 成员"]')).not.toBeNull());}
it('requires a download confirmation and a second member confirmation, keeps ZIP outside ordinary multi-select',async()=>{
  await render();await click('多选文件');expect(host.querySelectorAll('[role=checkbox]')).toHaveLength(1);await selectZip();expect(host.querySelector('[aria-label="下载远程 ZIP"]')).toBeNull();
  await click('结束多选');await selectZip();expect(host.textContent).toContain('大小未知');expect(vi.mocked(davRequest).mock.calls.every(([r])=>r.method==='PROPFIND')).toBe(true);
  await click('下载并查看成员');await until(()=>expect(host.querySelector('[aria-label="远程 ZIP 成员"]')).not.toBeNull());expect(host.textContent).not.toContain('选择 ZIP');
  expect(host.textContent).toContain('Public %.zip');await input('筛选 ZIP 成员','Same');await click('全选可见');await click('导入所选（2）');expect(host.querySelector('[aria-label="确认ZIP导入"]')).not.toBeNull();expect(await storage.all('books')).toEqual([]);
});
it('shows progress, cancels, immediately retries with a new signal and discards old bytes and progress',async()=>{
  await render();await selectZip();let finish!:(value:DavResponse)=>void,old!:DavRequest;
  vi.mocked(davRequest).mockImplementationOnce(request=>{old=request;request.onProgress?.({received:2048,total:8192});return new Promise(resolve=>{finish=resolve;});});
  await click('下载并查看成员');expect(host.textContent).toContain('2.0 KB / 8.0 KB');await click('取消下载');expect(old.signal?.aborted).toBe(true);expect(host.textContent).toContain('尚未导入');
  await click('重新下载');await until(()=>expect(host.querySelector('[aria-label="远程 ZIP 成员"]')).not.toBeNull());const current=vi.mocked(davRequest).mock.lastCall![0];expect(current.signal).not.toBe(old.signal);
  await act(async()=>{old.onProgress?.({received:777,total:777});finish({status:200,text:'',bytes:zipSync({'Late.txt':body})});});expect(host.textContent).not.toContain('Late.txt');expect(await storage.all('books')).toEqual([]);
});
it('keeps HTTP and malformed ZIP failures retryable without adding books',async()=>{
  await render();await selectZip();vi.mocked(davRequest).mockResolvedValueOnce({status:401,text:''});await click('下载并查看成员');expect(host.textContent).toContain('401');
  vi.mocked(davRequest).mockResolvedValueOnce({status:200,text:'',bytes:body});await click('重试下载');await until(()=>expect(host.querySelector('[role=alert]')).not.toBeNull());expect(await storage.all('books')).toEqual([]);
  await click('重试下载');await until(()=>expect(host.querySelector('[aria-label="远程 ZIP 成员"]')).not.toBeNull());
});
it('aborts on Escape/unmount and rejects late results',async()=>{
  await render();await selectZip();let finish!:(value:DavResponse)=>void,slow!:DavRequest;
  const delay=()=>vi.mocked(davRequest).mockImplementationOnce(request=>{slow=request;return new Promise(resolve=>{finish=resolve;});});
  delay();await click('下载并查看成员');await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));expect(slow.signal?.aborted).toBe(true);expect(host.querySelector('[aria-label="下载远程 ZIP"]')).toBeNull();
  await act(async()=>finish({status:200,text:'',bytes:archive()}));expect(await storage.all('books')).toEqual([]);
  await selectZip();delay();await click('下载并查看成员');await act(async()=>root.render(<div>Closed</div>));expect(slow.signal?.aborted).toBe(true);await act(async()=>finish({status:200,text:'',bytes:archive()}));expect(host.textContent).toBe('Closed');expect(await storage.all('books')).toEqual([]);
});
it('keeps copies and credential-free archive origin through own backup, retries only failures and protects previous data',async()=>{
  const kept={...newBook('Same','txt',[{title:'Protected',content:'Keep'}]),localFileName:'Same.txt',offset:.45,bookmarks:[{chapter:0,offset:.2,title:'Mark',created:1}]};await storage.put('books',kept.id,kept);await storage.put('records','record',{id:'record',bookId:kept.id,bookName:kept.name,chapter:'Protected',started:1,seconds:17.25});
  await members();await click('全选可见');await click('导入所选（4）');await click('开始批量导入');await until(()=>expect(states()).toEqual(['success','success','failed','failed']));
  const before=await payload();expect(before.books).toHaveLength(3);expect(before.books.find((b:Book)=>b.id===kept.id)).toEqual(kept);
  for(const book of before.books.filter((b:Book)=>b.id!==kept.id)){expect(Object.keys(book.archiveOrigin).sort()).toEqual(['name','path','sha256','size']);expect(JSON.stringify(book)).not.toContain('dav.test');expect(book.archiveOrigin.name).toBe('Public %.zip');}
  await click('重试失败项（2）');await until(()=>expect(states()).toEqual(['success','success','failed','failed']));expect(await payload()).toEqual(before);
  const logs=await remoteBookLog();expect(logs.filter(row=>row.operation==='zipDownload'&&row.status==='success')).toHaveLength(1);expect(logs.filter(row=>row.operation==='zipImport'&&row.status==='success')).toHaveLength(2);expect(logs.filter(row=>row.operation==='zipImport'&&row.status==='error')).toHaveLength(4);expect(JSON.stringify(logs)).not.toContain('Public member body');
  const backup=await readBackupArchive(await createBackupArchive(defaultContent));await storage.put('books',kept.id,{...kept,name:'Changed'});await storage.restoreData(backup);expect(await payload()).toEqual(before);
  expect(vi.mocked(davRequest).mock.calls.every(([r])=>['GET','PROPFIND'].includes(r.method))).toBe(true);
});
it('cancels and continues member import without repeating saved copies',async()=>{
  await members();await input('筛选 ZIP 成员','Same');await click('全选可见');await click('导入所选（2）');
  const original=storage.addBookCopy;let finish!:()=>void,slow=true;vi.spyOn(storage,'addBookCopy').mockImplementation(async(book,signal,group)=>{if(slow&&book.archiveOrigin?.path[0]==='B')await new Promise<void>(resolve=>{finish=resolve;});return original(book,signal,group);});
  await click('开始批量导入');await until(()=>expect(states()).toEqual(['success','saving']));await click('取消剩余导入');await act(async()=>finish());await until(()=>expect(states()).toEqual(['success','cancelled']));
  slow=false;await click('继续已取消项（1）');await until(()=>expect(states()).toEqual(['success','success']));expect(await storage.all('books')).toHaveLength(2);
  expect((await remoteBookLog()).filter(row=>row.operation==='zipImport').map(row=>row.status)).toEqual(['success','cancelled','success']);
});
it('cancels ZIP inspection, closes a late opened archive and permits a fresh retry',async()=>{
  await render();await selectZip();let finish!:(value:Awaited<ReturnType<typeof openLocalZip>>)=>void,signal:AbortSignal|undefined;const close=vi.fn(async()=>{});
  vi.mocked(openLocalZip).mockImplementationOnce(async(_name,_bytes,current)=>{signal=current;return new Promise(resolve=>{finish=resolve;});});
  await click('下载并查看成员');await until(()=>expect(host.textContent).toContain('正在检查'));await click('取消下载');expect(signal?.aborted).toBe(true);
  await act(async()=>finish({close} as unknown as Awaited<ReturnType<typeof openLocalZip>>));expect(close).toHaveBeenCalledOnce();expect(host.querySelector('[aria-label="远程 ZIP 成员"]')).toBeNull();
  await click('重新下载');await until(()=>expect(host.querySelector('[aria-label="远程 ZIP 成员"]')).not.toBeNull());
});
