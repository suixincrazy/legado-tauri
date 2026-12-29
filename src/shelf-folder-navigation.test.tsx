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
const swipe=async(dx:number,target:Element=host.querySelector('main')!)=>act(async()=>{
  for(const [type,x] of [['touchstart',180],['touchmove',180+dx/2],['touchend',180+dx]] as const){
    const point={identifier:7,clientX:x,clientY:200};
    target.dispatchEvent(Object.assign(new Event(type,{cancelable:true,bubbles:true}),{
      touches:type==='touchend'?[]:[point],changedTouches:[point],
    }));
  }
});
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
it('swipes between adjacent folders without losing the original return location or writing to the library',async()=>{
  await storage.put('settings','bookGroups',[...groups,{id:'hidden',name:'Hidden',order:.5,enableRefresh:true,show:false}]);
  const before=JSON.parse(await storage.backup());
  await render();await filter('Alpha');
  const main=host.querySelector('main')!,title=()=>host.querySelector('.shelf-folder-back')?.textContent;
  const active=()=>host.querySelector('.bottom-nav [aria-current]')?.getAttribute('aria-label');
  main.scrollTop=135;await act(async()=>folder().click());
  await swipe(100);expect(title()).toBe('Public folder');
  await swipe(-100);expect(title()).toBe('Empty folder');expect(main.textContent).toContain('没有匹配的书籍');
  await swipe(100);expect(title()).toBe('Public folder');expect(main.textContent).toContain('Alpha');expect(main.textContent).not.toContain('Beta');
  await swipe(-100);await swipe(-100);expect(active()).toBe('发现');
  await swipe(100);expect(active()).toBe('书架');expect(title()).toBe('Empty folder');
  await click('返回书架文件夹');expect(main.scrollTop).toBe(135);expect(document.activeElement).toBe(folder());
  await swipe(-100);expect(active()).toBe('发现');
  const after=JSON.parse(await storage.backup());expect({...after,created:before.created}).toEqual(before);
});
it('respects horizontal book previews, hidden empty folders, dialogs and the restored tab order',async()=>{
  const prefs={...await storage.settings(),shelfFolderLayout:'horizontal',shelfHideEmptyGroups:true,
    showDiscovery:false,navigationOrder:['profile','books','discover','subscriptions']};
  await storage.put('settings','reader',prefs);
  const archive=await createBackupArchive();
  await storage.put('settings','reader',DEFAULT_SETTINGS);await storage.put('settings','bookGroups',[]);
  await storage.restoreData(await readBackupArchive(archive));
  await render();
  const active=()=>host.querySelector('.bottom-nav [aria-current]')?.getAttribute('aria-label');
  await swipe(-100,host.querySelector('.shelf-folder-book')!);expect(active()).toBe('书架');
  await act(async()=>folder().click());
  await click('更多选项');await swipe(-100);expect(active()).toBe('书架');
  await click('分组管理');await swipe(-100);expect(active()).toBe('书架');
  await act(async()=>{window.dispatchEvent(new Event('legado-back',{cancelable:true}));});
  await swipe(-100);expect(active()).toBe('订阅');await swipe(-100);expect(active()).toBe('订阅');
  await swipe(100);expect(active()).toBe('书架');await swipe(100);expect(active()).toBe('我的');
  await swipe(100);expect(active()).toBe('我的');await swipe(-100);expect(active()).toBe('书架');
  expect(host.querySelector('.shelf-folder-back')?.textContent).toBe('Public folder');
  expect(await storage.all('books')).toEqual(books);
});
it('keeps a folder reachable by touch and keyboard when the bottom navigation is hidden',async()=>{
  await storage.put('settings','reader',{...await storage.settings(),showBottomNavigation:false,showDiscovery:false,
    navigationOrder:['profile','books','discover','subscriptions']});
  await render();
  const trigger=()=>host.querySelector<HTMLButtonElement>('.main-page-trigger')!;
  const picker=()=>host.querySelector('.main-page-picker');
  const current=()=>host.querySelector('main')?.getAttribute('aria-label');
  expect(host.querySelector('.bottom-nav')).toBeNull();
  await act(async()=>folder().click());await click('切换主页面');
  expect(Array.from(picker()!.querySelectorAll('button'),x=>x.textContent)).toEqual(['我的','书架','订阅']);
  expect(picker()!.querySelector('[aria-current]')?.textContent).toBe('书架');
  await swipe(-100);expect(host.querySelector('.shelf-folder-back')?.textContent).toBe('Public folder');
  await act(async()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));});
  expect(picker()).toBeNull();expect(document.activeElement).toBe(trigger());
  await click('切换主页面');await click('订阅');
  expect(current()).toBe('订阅');expect(document.activeElement).toBe(trigger());
  await swipe(100);expect(current()).toBe('书架');
  expect(host.querySelector('.shelf-folder-back')?.textContent).toBe('Public folder');
  await click('切换主页面');await click('我的');
  await act(async()=>Array.from(host.querySelectorAll<HTMLButtonElement>('.my-page button')).find(b=>b.textContent?.includes('主题设置'))!.click());
  const control=host.querySelector<HTMLInputElement>('[aria-label="显示导航栏"]')!;
  expect(control.checked).toBe(false);
  await act(async()=>control.click());await click('关闭');
  expect(trigger()).toBeNull();
  expect(host.querySelector('.bottom-nav [aria-current]')?.getAttribute('aria-label')).toBe('我的');
  expect((await storage.settings()).showBottomNavigation).toBe(true);
  expect(await storage.all('books')).toEqual(books);
});
it('edits groups inside library management and restores only surviving memberships from the app ZIP',async()=>{
  const original=books.map((book,i)=>({...book,offset:0.4,groups:i===0?['group-a','empty']:['group-a']}));
  for(const book of original)await storage.put('books',book.id,book);
  await render();await act(async()=>folder().click());await click('更多选项');await click('书架管理');
  const field=(name:string)=>host.querySelector<HTMLSelectElement>('[aria-label="'+name+'"]')!;
  const fill=async(name:string,value:string)=>act(async()=>{
    const input=host.querySelector<HTMLInputElement>('[aria-label="'+name+'"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  });
  await fill('搜索书架','Alpha');
  await act(async()=>host.querySelector<HTMLInputElement>('.library-check input')!.click());
  await act(async()=>{const select=field('书籍分组');select.value='empty';select.dispatchEvent(new Event('change',{bubbles:true}));});
  const back=async()=>act(async()=>{window.dispatchEvent(new Event('legado-back',{cancelable:true}));});
  const waitForSave=async()=>vi.waitFor(async()=>{
    await act(async()=>{await storage.preference('bookGroups',[]);});
    expect(host.querySelector('.group-editor input:disabled')).toBeNull();
  });
  await click('分组管理');await click('编辑分组 Public folder');await fill('分组名称','Renamed');await click('保存');
  await waitForSave();await fill('分组名称','New folder');await click('新建');await waitForSave();await back();
  expect(host.querySelector('.group-manager')).toBeNull();
  expect(field('分组筛选').selectedOptions[0].textContent).toBe('Renamed');
  expect(field('书籍分组').value).toBe('empty');
  expect([...field('书籍分组').options].map(o=>o.textContent)).toContain('New folder');
  expect(field('搜索书架').value).toBe('Alpha');
  expect(host.textContent).toContain('已选 1 / 1 本');
  await click('分组管理');
  await act(async()=>host.querySelector<HTMLButtonElement>('.book-group-row button:last-child')!.click());
  await waitForSave();await back();
  expect(field('分组筛选').selectedOptions[0].textContent).toBe('分组已移除');
  expect(host.querySelector('.library-batch')).toBeNull();
  await back();expect(host.querySelector('.shelf-folders')).not.toBeNull();
  const archive=await readBackupArchive(await createBackupArchive());
  await storage.put('settings','bookGroups',groups);
  for(const book of original)await storage.put('books',book.id,book);
  await storage.restore(JSON.stringify(archive));
  expect((await storage.preference<BookGroup[]>('bookGroups',[])).map(g=>g.name)).toEqual(['Empty folder','New folder']);
  expect(await storage.all('books')).toEqual(original.map((book,i)=>({...book,groups:i===0?['empty']:[]})));
});
it('rolls back the group list and earlier membership changes when the second book cannot be saved',async()=>{
  const update=IDBCursor.prototype.update;
  let changes=0;
  vi.spyOn(IDBCursor.prototype,'update').mockImplementation(function(this:IDBCursor,value:unknown){
    if(++changes===2)throw new Error('Group write failed');
    return update.call(this,value);
  });
  await expect(storage.saveBookGroups([groups[1]],groups[0].id)).rejects.toThrow('Group write failed');
  expect(await storage.preference('bookGroups',[])).toEqual(groups);
  expect(await storage.all('books')).toEqual(books);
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
