import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {BookDetails} from './BookDetails';
import {RemoteBooks} from './RemoteBooks';
import {RemoteBookUploadDialog} from './RemoteBookUpload';
import {DEFAULT_SETTINGS,newBook,type Book} from './model';
import {importLocalBook} from './local-books';
import * as storage from './storage';
import {davRequest,type DavRequest,type DavResponse} from './backup-transport';

vi.mock('./backup-transport',async original=>({...await original<typeof import('./backup-transport')>(),davRequest:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const server={id:'public',name:'Public library',url:'https://books.test/public/',username:'reader',password:'example'};
const bytes=new TextEncoder().encode('第一章 开始\r\n公开原始书籍');
const xml=(names:string[],etag='"v1"')=>`<multistatus xmlns="DAV:">${names.map(name=>`<response><href>${encodeURI(name)}</href><propstat><prop><resourcetype>${name.endsWith('/')?'<collection/>':''}</resourcetype><getetag>${etag}</getetag><getcontentlength>48</getcontentlength></prop><status>HTTP/1.1 200 OK</status></propstat></response>`).join('')}</multistatus>`;
let host:HTMLDivElement,root:ReturnType<typeof createRoot>,close=vi.fn<()=>void>(),book:Book,files:Map<string,Uint8Array>,version:string;
const flush=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,0));});
const button=(label:string)=>{const node=Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(item=>item.textContent?.trim()===label||item.getAttribute('aria-label')===label);if(!node)throw new Error('Missing '+label);return node;};
const click=async(label:string)=>{await act(async()=>button(label).click());await flush();};
const writes=()=>vi.mocked(davRequest).mock.calls.map(([request])=>request).filter(request=>['PUT','DELETE'].includes(request.method));
async function change(label:string,value:string){await act(async()=>{const el=host.querySelector<HTMLInputElement|HTMLSelectElement>(`[aria-label="${label}"]`)!;Object.getOwnPropertyDescriptor(el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));});await flush();}
const snapshot=async()=>{const data=JSON.parse(await storage.backup());delete data.created;return data;};
const transport=async(request:DavRequest):Promise<DavResponse>=>{
  if(request.method==='PROPFIND')return request.headers.Depth==='1'?{status:207,text:xml(['Folder/',...Array.from(files.keys()).map(url=>url.slice(server.url.length))])}:files.has(request.url)?{status:207,text:xml([request.url],version)}:{status:404,text:''};
  if(request.method==='GET')return files.has(request.url)?{status:200,text:'',bytes:files.get(request.url)}:{status:404,text:''};
  if(request.headers['If-None-Match']==='*'&&files.has(request.url)||request.headers['If-Match']&&request.headers['If-Match']!==version)return {status:412,text:''};
  if(request.method==='PUT'){files.set(request.url,request.body as Uint8Array);return {status:201,text:''};}
  files.delete(request.url);return {status:204,text:''};
};
beforeEach(async()=>{
  await storage.all('books');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();
  await storage.put('settings','remoteBookHelpSeen',true);
  await storage.put('settings','remoteBooks',{servers:[server,{...server,id:'b',name:'Other',url:'https://other.test/public/'}],selectedId:server.id});
  book={...await importLocalBook(bytes,'Public.txt',[]),offset:.625,bookmarks:[{chapter:0,offset:.3,title:'Keep',created:1}]};await storage.put('books',book.id,book);
  files=new Map([[server.url+'Public.txt',bytes],[server.url+'Second.txt',bytes]]);version='"v1"';vi.mocked(davRequest).mockReset().mockImplementation(transport);
  host=document.createElement('div');document.body.append(host);root=createRoot(host);close=vi.fn();
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();});
const renderUpload=async(value=book)=>{await act(async()=>root.render(<RemoteBookUploadDialog book={value} close={close}/>));await flush();};
const renderRemote=async()=>{await act(async()=>root.render(<RemoteBooks books={[book]} close={close} refresh={async()=>{}} notify={()=>{}}/>));await flush();};

it('opens upload from the actual details menu and preserves its parent on Escape',async()=>{
  await act(async()=>root.render(<BookDetails book={book} records={[]} prefs={DEFAULT_SETTINGS} sources={[]} groups={[]} inShelf close={close} save={async()=>{}} setRecording={async()=>{}} open={()=>{}} add={()=>{}} remove={()=>{}} cache={()=>{}} login={()=>{}} notify={()=>{}}/>));await flush();
  await click('书籍详情菜单');await click('上传原始书籍');expect(host.querySelector('[aria-label="上传原始书籍"][role="dialog"]')).not.toBeNull();expect(writes()).toEqual([]);
  await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));expect(host.querySelector('[aria-label="上传原始书籍"][role="dialog"]')).toBeNull();expect(host.querySelector('[aria-label="书籍详情"][role="dialog"]')).not.toBeNull();expect(close).not.toHaveBeenCalled();
});
it('selects a directory and name, checks without writes, then confirms a non-overwriting upload',async()=>{
  const before=await snapshot();await renderUpload();await click('Folder');await change('上传文件名','中文.txt');await click('检查上传目标');expect(writes()).toEqual([]);expect(host.textContent).toContain('文件不存在');
  await click('确认上传新文件');expect(writes()).toHaveLength(1);expect(writes()[0]).toMatchObject({url:server.url+'Folder/%E4%B8%AD%E6%96%87.txt',headers:{'If-None-Match':'*'}});expect(host.textContent).toContain('上传完成');expect(await snapshot()).toEqual(before);
});
it('leaves overwrite untouched on close and requires new confirmation after remote version changes',async()=>{
  await renderUpload();await click('检查上传目标');expect(host.textContent).toContain('确认覆盖文件');expect(writes()).toEqual([]);await click('关闭');expect(close).toHaveBeenCalledOnce();expect(writes()).toEqual([]);
  version='"v2"';await click('确认覆盖此版本');expect(host.textContent).toContain('远端文件已变化');expect(writes()).toHaveLength(1);await click('重新检查目标');expect(writes()).toHaveLength(1);await click('确认覆盖此版本');expect(writes()[1].headers['If-Match']).toBe('"v2"');expect(host.textContent).toContain('上传完成');
});
it('explains unavailable original files for old local and online books without making network writes',async()=>{
  await renderUpload(newBook('Old','epub',[{title:'One',content:'Body'}]));expect(host.textContent).toContain('未保存原始文件');expect(host.querySelector('[aria-label="上传文件名"]')).toBeNull();
  await renderUpload(newBook('Online','online',[]));expect(host.textContent).toContain('在线书籍没有');expect(writes()).toEqual([]);
});
it('asks before stopping an active upload and verifies already-written content before returning',async()=>{
  await renderUpload();await change('上传文件名','Slow.txt');await click('检查上传目标');let active!:DavRequest;
  vi.mocked(davRequest).mockImplementation(async request=>{if(request.method!=='PUT')return transport(request);files.set(request.url,request.body as Uint8Array);active=request;return new Promise((_,reject)=>request.signal!.addEventListener('abort',()=>reject(new Error('Stopped')),{once:true}));});
  await click('确认上传新文件');await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));expect(host.querySelector('[aria-label="停止上传？"]')).not.toBeNull();await click('继续等待');expect(active.signal?.aborted).toBe(false);
  await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));await click('停止并查看结果');expect(active.signal?.aborted).toBe(true);expect(host.textContent).toContain('读取复核');expect(host.textContent).toContain('上传完成');expect(close).not.toHaveBeenCalled();
});
it('requires separate inspection and deletion confirmation and refreshes the directory while retaining local data',async()=>{
  const before=await snapshot();await renderRemote();await click('删除远程文件 Public.txt');expect(writes()).toEqual([]);expect(host.textContent).toContain('本地已导入副本');await click('取消');expect(writes()).toEqual([]);
  await click('删除远程文件 Public.txt');await click('检查待删除文件');expect(writes()).toEqual([]);await click('确认删除远程文件（1）');expect(writes()).toHaveLength(1);expect(writes()[0].method).toBe('DELETE');await click('完成并刷新目录');
  expect(host.querySelector('[aria-label="删除远程文件 Public.txt"]')).toBeNull();expect(host.querySelector('[aria-label="删除远程文件 Second.txt"]')).not.toBeNull();expect(await snapshot()).toEqual(before);
});
it('shows partial batch deletion and rechecks only failed items before retry confirmation',async()=>{
  let denied=true;vi.mocked(davRequest).mockImplementation(async request=>request.method==='DELETE'&&request.url.endsWith('Second.txt')&&denied?{status:403,text:''}:transport(request));
  await renderRemote();await click('多选文件');await click('全选可见');await click('删除所选（2）');expect(writes()).toEqual([]);await click('检查待删除文件');await click('确认删除远程文件（2）');expect(host.textContent).toContain('403');expect(host.textContent).toContain('1 / 2');
  denied=false;await click('重新检查未完成项');expect(writes()).toHaveLength(2);await click('确认删除远程文件（1）');expect(writes().map(request=>request.url)).toEqual([server.url+'Public.txt',server.url+'Second.txt',server.url+'Second.txt']);expect(host.textContent).toContain('2 / 2');
});
