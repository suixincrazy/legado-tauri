import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {RemoteBooks} from './RemoteBooks';
import App from './App';
import {DEFAULT_SETTINGS,newBook} from './model';
import * as storage from './storage';
import {davRequest,type DavRequest,type DavResponse} from './backup-transport';
import {uploadLocalBook} from './webdav-books';
import type {RemoteBookServer} from './remote-books-model';

vi.mock('./backup-transport',async original=>({...await original<typeof import('./backup-transport')>(),davRequest:vi.fn()}));
vi.mock('./webdav-books',async original=>({...await original<typeof import('./webdav-books')>(),uploadLocalBook:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const a:RemoteBookServer={id:'a',name:'Public A',url:'https://books.test/a/',username:'public',password:'example'};
const b:RemoteBookServer={...a,id:'b',name:'Public B',url:'https://books.test/b/'};
const xml=(names:string[])=>`<multistatus xmlns="DAV:">${names.map(name=>`<response><href>${encodeURI(name)}</href><propstat><prop><resourcetype>${name.endsWith('/')?'<collection/>':''}</resourcetype></prop><status>HTTP/1.1 200 OK</status></propstat></response>`).join('')}</multistatus>`;
const listing=(names:string[]):DavResponse=>({status:207,text:xml(names)});
let host:HTMLDivElement,root:ReturnType<typeof createRoot>,closed=vi.fn<()=>void>(),refresh=vi.fn<()=>Promise<void>>();
const flush=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,0));});
async function until(check:()=>void){for(let i=0;i<50;i++){await flush();try{check();return;}catch(error){if(i===49)throw error;}}}
const buttons=()=>Array.from(host.querySelectorAll<HTMLButtonElement>('button'));
const button=(label:string)=>{const found=buttons().find(item=>item.textContent?.trim()===label||item.getAttribute('aria-label')===label);if(!found)throw new Error('Missing '+label);return found;};
const click=async(label:string)=>{await act(async()=>button(label).click());await flush();};
async function change(selector:string,value:string){await act(async()=>{const el=host.querySelector<HTMLInputElement|HTMLSelectElement>(selector)!;Object.getOwnPropertyDescriptor(el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));});await flush();}
const snapshot=async()=>{const data=JSON.parse(await storage.backup());delete data.created;return data;};
beforeEach(async()=>{
  await storage.all('books');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();
  await storage.put('settings','remoteBookHelpSeen',true);
  await storage.put('settings','remoteBooks',{servers:[a,b],selectedId:'a'});await storage.put('settings','txtTocRules',[]);
  vi.mocked(davRequest).mockReset().mockImplementation(async()=>listing(['中文 空格%/','Same.txt','Empty/','unsupported.rar']));vi.mocked(uploadLocalBook).mockReset();
  host=document.createElement('div');document.body.append(host);root=createRoot(host);closed=vi.fn();refresh=vi.fn(async()=>{});
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
async function render(){await act(async()=>root.render(<RemoteBooks books={await storage.all('books')} close={closed} refresh={refresh} notify={()=>{}}/>));await flush();}

it('navigates encoded directories, filters/sorts locally, handles empty lists and leaves the entire library unchanged',async()=>{
  const before=await snapshot();await render();expect(host.textContent).toContain('unsupported.rar');expect(button('unsupported.rar暂不支持此格式').disabled).toBe(true);
  await change('[aria-label="筛选远程文件"]','Same');expect(host.querySelectorAll('.remote-entry')).toHaveLength(1);expect(davRequest).toHaveBeenCalledTimes(1);
  await change('[aria-label="远程文件排序"]','newest');expect(davRequest).toHaveBeenCalledTimes(1);await change('[aria-label="筛选远程文件"]','');
  vi.mocked(davRequest).mockResolvedValueOnce(listing([]));await click('中文 空格%文件夹');expect(host.textContent).toContain('此目录为空');expect(vi.mocked(davRequest).mock.lastCall?.[0].url).toBe(a.url+'%E4%B8%AD%E6%96%87%20%E7%A9%BA%E6%A0%BC%25/');
  await click('返回上级目录');expect(button('返回上级目录').disabled).toBe(true);expect(await snapshot()).toEqual(before);expect(uploadLocalBook).not.toHaveBeenCalled();
});
it('aborts previous directories and servers and ignores late lists even when the transport ignores abort',async()=>{
  await render();let finish!:(value:DavResponse)=>void;let pending!:DavRequest;
  vi.mocked(davRequest).mockImplementationOnce(request=>{pending=request;return new Promise(resolve=>{finish=resolve;});});
  await click('中文 空格%文件夹');expect(host.textContent).toContain('正在读取目录');await click('返回根目录');expect(pending.signal?.aborted).toBe(true);
  await act(async()=>finish(listing(['Obsolete.txt'])));expect(host.textContent).not.toContain('Obsolete');
  vi.mocked(davRequest).mockImplementationOnce(request=>{pending=request;return new Promise(resolve=>{finish=resolve;});});await click('刷新目录');await change('[aria-label="远程书籍服务器"]','b');
  expect(pending.signal?.aborted).toBe(true);await act(async()=>finish(listing(['Wrong server.txt'])));expect(host.textContent).not.toContain('Wrong server');expect(vi.mocked(davRequest).mock.lastCall?.[0].url).toBe(b.url);
});
it('cancels listing on close and on unmount',async()=>{
  let pending!:DavRequest;vi.mocked(davRequest).mockImplementation(request=>{pending=request;return new Promise(()=>{});});await render();await click('关闭');expect(closed).toHaveBeenCalledOnce();expect(pending.signal?.aborted).toBe(true);
});
it('saves real form values, persists edits and selection, and confirms deletion of configuration only',async()=>{
  const book=newBook('Kept','txt',[{title:'One',content:'Body'}]);await storage.put('books',book.id,book);await render();await click('添加服务器');
  await change('[name="name"]','Public C');await change('[name="url"]','https://third.test/中文%25');await change('[name="username"]','reader');await change('[name="password"]','example');
  await act(async()=>host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await flush();
  let config=await storage.preference<any>('remoteBooks',{});expect(config.servers).toHaveLength(3);expect(config.servers[2]).toMatchObject({name:'Public C',url:'https://third.test/%E4%B8%AD%E6%96%87%25/',username:'reader',password:'example'});
  await click('编辑服务器');await change('[name="name"]','Edited C');await act(async()=>host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));await flush();
  expect(host.textContent).toContain('Edited C');await click('删除服务器');await click('取消');expect((await storage.preference<any>('remoteBooks',{})).servers).toHaveLength(3);
  await click('删除服务器');await click('删除配置');config=await storage.preference<any>('remoteBooks',{});expect(config).toEqual({servers:[a,b],selectedId:'a'});expect(await storage.all('books')).toEqual([book]);
});
it('requires explicit download confirmation, protects same-name books and never calls automatic upload',async()=>{
  const existing={...newBook('Same','txt',[{title:'One',content:'Protected'}]),localFileName:'Same.txt',offset:.5};await storage.put('books',existing.id,existing);await render();
  const same=Array.from(host.querySelectorAll<HTMLButtonElement>('.remote-entry')).find(node=>node.textContent?.startsWith('Same.txt'))!;
  await act(async()=>same.click());expect(host.textContent).toContain('已有 1 本');expect(vi.mocked(davRequest).mock.calls.every(([request])=>request.method==='PROPFIND')).toBe(true);
  vi.mocked(davRequest).mockResolvedValueOnce({status:200,text:'',bytes:new TextEncoder().encode('正文公开样本')});await click('下载并导入副本');
  const books=await storage.all<any>('books');expect(books).toHaveLength(2);expect(books.find(item=>item.id===existing.id)).toEqual(existing);expect(refresh).toHaveBeenCalledOnce();expect(uploadLocalBook).not.toHaveBeenCalled();await vi.waitFor(async()=>{await flush();expect(host.textContent).toContain('已导入《Same》的新副本');});
});
it('cancels pending downloads and leaves failed downloads retryable without partial books',async()=>{
  await render();const pick=async()=>{await act(async()=>Array.from(host.querySelectorAll<HTMLButtonElement>('.remote-entry')).find(node=>node.textContent?.startsWith('Same.txt'))!.click());};
  await pick();let finish!:(response:DavResponse)=>void,pending!:DavRequest;vi.mocked(davRequest).mockImplementationOnce(request=>{pending=request;return new Promise(resolve=>{finish=resolve;});});
  await click('下载并导入副本');await click('取消导入');expect(pending.signal?.aborted).toBe(true);await act(async()=>finish({status:200,text:'',bytes:new TextEncoder().encode('Discard me')}));expect(await storage.all('books')).toEqual([]);
  await pick();vi.mocked(davRequest).mockResolvedValueOnce({status:404,text:''});await click('下载并导入副本');expect(host.textContent).toContain('404');expect(await storage.all('books')).toEqual([]);
  vi.mocked(davRequest).mockResolvedValueOnce({status:200,text:'',bytes:new TextEncoder().encode('Retry body')});await click('重试导入副本');expect(await storage.all('books')).toHaveLength(1);
});
it('exposes the remote books entry from the actual shelf menu and returns with keyboard Escape',async()=>{
  vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener(){},removeEventListener(){}}));
  await storage.put('settings','reader',{...DEFAULT_SETTINGS,welcomeShowTime:0});await act(async()=>root.render(<App/>));await flush();await click('更多选项');await click('远程书籍');expect(host.querySelector('[role="dialog"][aria-label="远程书籍"]')).not.toBeNull();
  await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));expect(host.querySelector('[aria-label="远程书籍"]')).toBeNull();
});

async function batchList(){vi.mocked(davRequest).mockResolvedValue(listing(['Folder/','A.txt','B.txt','C.epub','archive.zip']));await render();await click('多选文件');}
async function pick(name:string){await act(async()=>Array.from(host.querySelectorAll<HTMLButtonElement>('.remote-entry')).find(node=>node.querySelector('strong')?.textContent===name)!.click());await flush();}
const states=()=>Array.from(host.querySelectorAll<HTMLElement>('.remote-batch-list li')).map(el=>({name:el.querySelector('strong')!.textContent,status:el.dataset.status}));
it('selects only supported visible files, clears selection on query and navigation, and does not download before confirmation',async()=>{
  await batchList();expect(host.querySelectorAll('[role="checkbox"]')).toHaveLength(3);await click('全选可见');expect(host.querySelectorAll('[aria-checked="true"]')).toHaveLength(3);expect(button('导入所选（3）').disabled).toBe(false);
  await click('反选可见');expect(host.querySelectorAll('[aria-checked="true"]')).toHaveLength(0);await pick('A.txt');await change('[aria-label="远程文件排序"]','newest');expect(host.querySelectorAll('[aria-checked="true"]')).toHaveLength(1);
  await change('[aria-label="筛选远程文件"]','B.txt');expect(host.querySelectorAll('[aria-checked="true"]')).toHaveLength(0);await click('全选可见');await click('导入所选（1）');expect(states()).toEqual([{name:'B.txt',status:'pending'}]);expect(vi.mocked(davRequest).mock.calls.every(([request])=>request.method==='PROPFIND')).toBe(true);
  await click('返回选择');await change('[aria-label="筛选远程文件"]','');await click('全选可见');await click('刷新目录');expect(host.querySelectorAll('[aria-checked="true"]')).toHaveLength(0);
  await click('全选可见');await pick('Folder');expect(host.querySelectorAll('[aria-checked="true"]')).toHaveLength(0);expect(await storage.all('books')).toEqual([]);
});
it('resets current selection when changing servers and when leaving multiple-selection mode',async()=>{
  await batchList();await click('全选可见');await change('[aria-label="远程书籍服务器"]','b');expect(host.querySelectorAll('[aria-checked="true"]')).toHaveLength(0);await click('全选可见');await click('结束多选');expect(host.querySelector('[role="checkbox"]')).toBeNull();await click('多选文件');expect(button('导入所选（0）').disabled).toBe(true);
});
it('lists per-item failures and retries only failed downloads without duplicating successful books',async()=>{
  await batchList();await pick('A.txt');await pick('B.txt');await click('导入所选（2）');let fail=true;
  vi.mocked(davRequest).mockImplementation(async request=>request.method==='GET'&&fail&&request.url.endsWith('B.txt')?{status:404,text:''}:{status:200,text:'',bytes:new TextEncoder().encode('Public batch body')});
  await click('开始批量导入');await until(()=>expect(states()).toEqual([{name:'A.txt',status:'success'},{name:'B.txt',status:'failed'}]));expect(await storage.all('books')).toHaveLength(1);const first=(await storage.all<any>('books'))[0];
  fail=false;await click('重试失败项（1）');await until(()=>expect(states().map(s=>s.status)).toEqual(['success','success']));expect(await storage.all('books')).toHaveLength(2);expect((await storage.all<any>('books')).find(b=>b.id===first.id)).toEqual(first);
  expect(vi.mocked(davRequest).mock.calls.filter(([r])=>r.method==='GET').map(([r])=>r.url)).toEqual(['A.txt','B.txt','B.txt'].map(name=>a.url+name));expect(uploadLocalBook).not.toHaveBeenCalled();
});
it('cancels remaining downloads, retains success results, then continues only the cancelled entries',async()=>{
  await batchList();await pick('A.txt');await pick('B.txt');await click('导入所选（2）');let finish!:(response:DavResponse)=>void,slow!:DavRequest;let delay=true;
  vi.mocked(davRequest).mockImplementation(async request=>{if(delay&&request.url.endsWith('B.txt')){slow=request;return new Promise(resolve=>{finish=resolve;});}return{status:200,text:'',bytes:new TextEncoder().encode('Public body')};});
  await click('开始批量导入');await until(()=>expect(states().map(s=>s.status)).toEqual(['success','downloading']));await click('取消剩余导入');expect(slow.signal?.aborted).toBe(true);await act(async()=>finish({status:200,text:'',bytes:new TextEncoder().encode('Late body')}));await flush();expect(states().map(s=>s.status)).toEqual(['success','cancelled']);expect(await storage.all('books')).toHaveLength(1);
  delay=false;await click('继续已取消项（1）');await until(()=>expect(states().map(s=>s.status)).toEqual(['success','success']));expect(await storage.all('books')).toHaveLength(2);expect(refresh).toHaveBeenCalledTimes(2);
});
it('asks to stop on Escape during a batch, supports staying, and keeps cancelled results visible before returning',async()=>{
  await batchList();await pick('A.txt');await click('导入所选（1）');let finish!:(response:DavResponse)=>void,request!:DavRequest;
  vi.mocked(davRequest).mockImplementation(r=>{request=r;return new Promise(resolve=>{finish=resolve;});});await click('开始批量导入');
  const escape=()=>act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
  await escape();expect(host.querySelector('[aria-label="停止批量导入？"]')).not.toBeNull();await click('继续导入');expect(request.signal?.aborted).toBe(false);
  await escape();await click('停止并查看结果');expect(request.signal?.aborted).toBe(true);await act(async()=>finish({status:200,text:'',bytes:new TextEncoder().encode('Late body')}));await flush();expect(states()[0].status).toBe('cancelled');expect(closed).not.toHaveBeenCalled();await click('完成');expect(host.querySelector('.remote-batch-list')).toBeNull();expect(host.querySelector('[aria-label="远程书籍"]')).not.toBeNull();expect(await storage.all('books')).toEqual([]);
});
it('unmount cancels an active batch and late replies do not add books',async()=>{
  await batchList();await pick('A.txt');await click('导入所选（1）');let finish!:(response:DavResponse)=>void,request!:DavRequest;
  vi.mocked(davRequest).mockImplementation(r=>{request=r;return new Promise(resolve=>{finish=resolve;});});await click('开始批量导入');await act(async()=>root.render(<div>Closed</div>));expect(request.signal?.aborted).toBe(true);
  await act(async()=>finish({status:200,text:'',bytes:new TextEncoder().encode('Late body')}));await flush();expect(await storage.all('books')).toEqual([]);expect(host.textContent).toBe('Closed');
});
it('does not turn a committed success into a retry after bookshelf refresh fails',async()=>{
  await batchList();await pick('A.txt');await click('导入所选（1）');refresh.mockRejectedValueOnce(new Error('Public refresh fixture'));vi.mocked(davRequest).mockResolvedValue({status:200,text:'',bytes:new TextEncoder().encode('Saved body')});
  await click('开始批量导入');await until(()=>expect(states()[0].status).toBe('success'));expect(await storage.all('books')).toHaveLength(1);expect(host.textContent).not.toContain('重试失败项');
});

it('keeps retry disabled while a previous batch is refreshing the bookshelf, then makes it available',async()=>{
  await batchList();await pick('A.txt');await pick('B.txt');await click('导入所选（2）');let finish!:()=>void;
  refresh.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  vi.mocked(davRequest).mockImplementation(async request=>request.url.endsWith('B.txt')?{status:404,text:''}:{status:200,text:'',bytes:new TextEncoder().encode('Saved body')});
  await click('开始批量导入');await until(()=>expect(states().map(s=>s.status)).toEqual(['success','failed']));expect(button('重试失败项（1）').disabled).toBe(true);expect(host.textContent).toContain('正在更新书架');
  await act(async()=>finish());await flush();expect(button('重试失败项（1）').disabled).toBe(false);
  vi.mocked(davRequest).mockResolvedValue({status:200,text:'',bytes:new TextEncoder().encode('Recovered body')});await click('重试失败项（1）');
  await until(()=>expect(states().map(s=>s.status)).toEqual(['success','success']));expect(await storage.all('books')).toHaveLength(2);
});
