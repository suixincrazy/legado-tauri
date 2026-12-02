import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import App from './App';
import {DEFAULT_SETTINGS,newBook,type BookGroup} from './model';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import {backupConfig} from './backup';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const groups:BookGroup[]=[{id:'group-a',name:'Public folder',show:true,order:0,enableRefresh:true,bookSort:2},{id:'empty',name:'Empty folder',show:true,order:1,enableRefresh:true}];
const books=['Alpha','Beta'].map((name,i)=>({...newBook(name,'txt',[{title:'Public chapter',content:'Original text'}],'Public author'),id:name,groups:['group-a'],added:i,lastRead:i,bookmarks:[{chapter:0,offset:0,title:'Keep',created:12}]}));
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(async()=>{
  const db=await openDB('legado-reader');for(const store of Array.from(db.objectStoreNames))await db.clear(store);db.close();
  await storage.put('settings','reader',{...DEFAULT_SETTINGS,themeMode:'light',welcomeShowTime:0,startPage:'books',shelfGroupStyle:'folder',shelfSmartGroups:false,showShelfStatus:true});
  await storage.put('settings','bookGroups',groups);for(const book of books)await storage.put('books',book.id,book);
  await backupConfig();
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();});
const render=async()=>{await act(async()=>root.render(<App/>));await vi.waitFor(async()=>{await act(async()=>{await storage.settings();});expect(host.querySelector('[data-shelf-group]')).not.toBeNull();});};
const click=async(label:string)=>act(async()=>Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(button=>button.getAttribute('aria-label')===label||button.textContent===label)!.click());
const folder=()=>host.querySelector<HTMLButtonElement>('[data-shelf-group="group-a"]')!;
const filter=async(value:string)=>act(async()=>{const input=host.querySelector<HTMLInputElement>('[aria-label="筛选书架"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});

it.each(['toolbar','native','escape'])('returns from a folder via %s with the same filter, focus and scroll and no library writes',async method=>{
  const before=JSON.parse(await storage.backup());await render();await filter('Alpha');
  const main=host.querySelector<HTMLElement>('main')!;main.scrollTop=155;
  await act(async()=>folder().click());expect(host.querySelector('.shelf-folders')).toBeNull();expect(main.scrollTop).toBe(0);
  expect(Array.from(host.querySelectorAll('[data-book-id]')).map(element=>element.getAttribute('data-book-id'))).toEqual(['Alpha']);
  if(method==='toolbar')await click('返回书架文件夹');
  else await act(async()=>{const event=method==='native'?new Event('legado-back',{cancelable:true}):new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});window.dispatchEvent(event);expect(event.defaultPrevented).toBe(true);});
  expect(folder()).not.toBeNull();expect(document.activeElement).toBe(folder());expect(main.scrollTop).toBe(155);
  expect(host.querySelector<HTMLInputElement>('[aria-label="筛选书架"]')!.value).toBe('Alpha');
  expect(folder().textContent).toContain('1 本书');const after=JSON.parse(await storage.backup());expect({...after,created:before.created}).toEqual(before);
});
it('retains the open group while closing a settings modal and while changing main tabs',async()=>{
  await render();await act(async()=>folder().click());await click('更多选项');await click('分组管理');
  await act(async()=>window.dispatchEvent(new Event('legado-back',{cancelable:true})));
  expect(host.querySelector('.shelf-folders')).toBeNull();expect(host.querySelector('[aria-label="返回书架文件夹"]')!.textContent).toContain('Public folder');
  await click('我的');await click('书架');expect(host.querySelector('.shelf-folders')).toBeNull();
});
it('keeps folder root reachable when the all-books tab is hidden',async()=>{
  await storage.put('settings','bookGroups',[...groups,{id:'legado-group--1',name:'All',order:2,show:false,enableRefresh:true}]);
  await render();expect(folder()).not.toBeNull();expect(host.querySelector('.toolbar h1')!.textContent).toBe('书架');
  await act(async()=>folder().click());await click('返回书架文件夹');expect(folder()).not.toBeNull();expect(host.querySelector('.toolbar h1')!.textContent).toBe('书架');
});
it('explains an empty selected group and returns to its own entry',async()=>{
  await render();await click('打开分组 Empty folder，0 本书');expect(host.querySelector('.legado-empty')!.textContent).toBe('此分组暂无书籍');
  await click('返回书架文件夹');expect(document.activeElement?.getAttribute('data-shelf-group')).toBe('empty');
});
it('recomputes compositions and counts from its own persisted archive after restore',async()=>{
  const archive=await createBackupArchive(),before=await readBackupArchive(archive);
  await storage.put('settings','bookGroups',[]);await storage.remove('books',books[0].id);
  await storage.restore(JSON.stringify(before));await render();expect(folder().textContent).toContain('2 本书');
  const after=await readBackupArchive(await createBackupArchive());expect({...after,created:before.created}).toEqual(before);
});

it('opens a horizontal preview directly and restores vertical and horizontal scroll and focus',async()=>{
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
  const createRange=document.createRange.bind(document);vi.spyOn(document,'createRange').mockImplementation(()=>Object.assign(createRange(),{getClientRects:()=>[],getBoundingClientRect:()=>new DOMRect()}));
  await storage.put('settings','reader',{...await storage.settings(),shelfFolderLayout:'horizontal',shelfFolderCoverCount:10,readingRecordEnabled:false,pageMode:'scroll'});
  await render();const main=host.querySelector<HTMLElement>('main')!,row=host.querySelector<HTMLElement>('.shelf-folder-books')!;main.scrollTop=222;row.scrollLeft=92;
  const original=await storage.all('books');await act(async()=>host.querySelector<HTMLButtonElement>('[data-folder-book="Beta"]')!.click());
  await vi.waitFor(async()=>{await act(async()=>{await storage.settings();});expect(host.querySelector('.reader')).not.toBeNull();});expect(host.querySelector('.reader-toolbar')!.textContent).toContain('Beta');
  await click('返回书架');await vi.waitFor(async()=>{await act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});expect(host.querySelector('.reader')).toBeNull();expect(document.activeElement?.getAttribute('data-folder-book')).toBe('Beta');});
  expect(main.scrollTop).toBe(222);expect(row.scrollLeft).toBe(92);expect(host.querySelector('.shelf-folders.horizontal')).not.toBeNull();
  const saved=await storage.all<any>('books');expect(saved.find(b=>b.id==='Alpha')).toEqual(original.find((b:any)=>b.id==='Alpha'));expect(saved.find(b=>b.id==='Beta')).toMatchObject({name:'Beta',groups:['group-a'],chapters:books[1].chapters,bookmarks:books[1].bookmarks});
});
it('keeps a cancelled missing-file restore on the horizontal shelf',async()=>{
  await storage.put('settings','reader',{...await storage.settings(),shelfFolderLayout:'horizontal'});await storage.put('books','Beta',{...books[1],chapters:[]});
  const inputClick=vi.spyOn(HTMLInputElement.prototype,'click').mockImplementation(function(this:HTMLInputElement){if(this.type==='file')this.dispatchEvent(new Event('cancel'));});
  await render();const before=JSON.parse(await storage.backup());await act(async()=>host.querySelector<HTMLButtonElement>('[data-folder-book="Beta"]')!.click());await vi.waitFor(()=>expect(host.querySelector('.busy')).toBeNull());expect(host.querySelector('.reader')).toBeNull();expect(inputClick).toHaveBeenCalled();const after=JSON.parse(await storage.backup());expect({...after,created:before.created}).toEqual(before);
});
