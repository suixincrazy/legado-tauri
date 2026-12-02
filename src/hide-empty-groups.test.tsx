import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,newBook,type BookGroup,type Settings} from './model';
import {shelfGroupBooks,shelfGroupIds} from './bookshelf-model';
import {ShelfFolders} from './ShelfFolders';
import App from './App';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import {backupConfig} from './backup';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const group=(id:string,order=0):BookGroup=>({id,name:id,order,show:true,enableRefresh:true,bookSort:-1});
const groups=[group('Library'),group('Empty',1),{...group('Hidden',2),show:false}];
const book={...newBook('Public book','txt',[{title:'Kept chapter',content:'Original text'}],'Public author'),id:'public-book',added:1,lastRead:0,groups:['Library'],bookmarks:[{chapter:0,offset:.25,title:'Kept mark',created:12}]};
const prefs:Settings={...DEFAULT_SETTINGS,themeMode:'day',welcomeShowTime:0,startPage:'books',shelfGroupStyle:'folder',showShelfStatus:true,shelfHideEmptyGroups:true};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(async()=>{
  const db=await openDB('legado-reader');for(const name of Array.from(db.objectStoreNames))await db.clear(name);db.close();
  await storage.put('settings','reader',prefs);await storage.put('settings','bookGroups',groups);await storage.put('books',book.id,book);await backupConfig();
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();});
const folders=()=>Array.from(host.querySelectorAll<HTMLElement>('[data-shelf-group]')).map(n=>n.dataset.shelfGroup);
const buttons=()=>Array.from(host.querySelectorAll<HTMLButtonElement>('button'));
const click=async(label:string)=>act(async()=>{const button=buttons().find(n=>n.getAttribute('aria-label')===label||n.textContent===label);expect(button).toBeDefined();button!.click();});
const app=async()=>{await act(async()=>root.render(<App/>));await vi.waitFor(async()=>{await act(async()=>{await storage.settings();});expect(host.querySelector('[aria-label="更多选项"]')).not.toBeNull();});};
const toggle=async()=>{await click('更多选项');await click('书架布局');await act(async()=>host.querySelector<HTMLInputElement>('[aria-label="隐藏空分组"]')!.click());await click('确定');};
const filter=async(value:string)=>act(async()=>{const input=host.querySelector<HTMLInputElement>('[aria-label="筛选书架"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});
const detail=async()=>{await act(async()=>host.querySelector('[data-book-id="public-book"] .book-open')!.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})));expect(host.querySelector('[aria-label="书籍详情"]')).not.toBeNull();};

it('keeps old empty groups visible for missing, false and invalid settings',()=>{
  expect(DEFAULT_SETTINGS.shelfHideEmptyGroups).toBe(false);
  for(const value of [undefined,false,0,'true',null] as any[])expect(shelfGroupIds(groups,{...prefs,shelfHideEmptyGroups:value},[])).toEqual(['全部','Library','Empty']);
});
it('hides only truly empty visible groups and preserves group ordering and data',()=>{
  const before=structuredClone(groups),books=[book,{...book,id:'hidden-book',groups:['Hidden']}];
  expect(shelfGroupIds(groups,prefs,books)).toEqual(['全部','Library']);expect(groups).toEqual(before);expect(books[0]).toEqual(book);
  expect(shelfGroupIds(groups,prefs,[...books,{...book,id:'added',groups:['Empty']}])).toEqual(['全部','Library','Empty']);
});
it('keeps a stable all-books fallback with an empty library and manually hidden all group',()=>{
  expect(shelfGroupIds(groups,prefs,[])).toEqual(['全部']);
  const hiddenAll=[{...group('legado-group--1'),show:false},...groups];
  expect(shelfGroupIds(hiddenAll,prefs,[])).toEqual(['全部']);
  expect(shelfGroupIds(hiddenAll,prefs,[book])).toEqual(['Library']);
});
it('counts smart groups by reading status and retains a custom group with a matching display name',()=>{
  const custom={...group('custom'),name:'未读'},p={...prefs,shelfSmartGroups:true};
  expect(shelfGroupIds([custom],p,[{...book,groups:['custom']}])).toEqual(['全部','未读','custom']);
  expect(shelfGroupIds([custom],p,[{...book,lastRead:3,groups:[]}])).toEqual(['全部','在读']);
  expect(shelfGroupIds([custom],p,[{...book,finished:true,groups:[]}])).toEqual(['全部','已读']);
});
it('uses existing system-group membership for local, network and ungrouped counts',()=>{
  const system=[group('legado-group--2'),group('legado-group--4'),group('legado-group--5'),group('legado-group--100')];
  expect(shelfGroupIds(system,prefs,[{...book,groups:[]}])).toEqual(['全部','legado-group--2','legado-group--5']);
  expect(shelfGroupIds(system,prefs,[{...book,kind:'online',groups:[]}])).toEqual(['全部','legado-group--4']);
});
it.each(['standard','horizontal'] as const)('keeps nonempty %s groups visible when a search matches nothing',async layout=>{
  await act(async()=>root.render(<ShelfFolders books={[book]} groups={groups} prefs={{...prefs,shelfFolderLayout:layout}} filter="absent" open={()=>{}}/>));
  expect(folders()).toEqual(['Library']);expect(host.textContent).toContain('无匹配书籍');expect(host.textContent).toContain('0 本书');
  expect(shelfGroupBooks([book],'Library',groups,prefs,'PUBLIC AUTHOR')).toEqual([book]);
});
it.each(['standard','horizontal'] as const)('recomputes %s groups after addition, regrouping and deletion',async layout=>{
  const render=async(books:typeof book[])=>act(async()=>root.render(<ShelfFolders books={books} groups={groups} prefs={{...prefs,shelfFolderLayout:layout}} filter="" open={()=>{}}/>));
  await render([book]);expect(folders()).toEqual(['Library']);
  await render([book,{...book,id:'added',groups:['Empty']}]);expect(folders()).toEqual(['Library','Empty']);
  await render([{...book,groups:['Empty']}]);expect(folders()).toEqual(['Empty']);
  await render([]);expect(folders()).toEqual([]);
});
it('toggles the real setting without rewriting books, groups or other settings',async()=>{
  await app();const before=JSON.parse(await storage.backup());expect(folders()).toEqual(['Library']);await toggle();expect(folders()).toEqual(['Library','Empty']);
  const after=JSON.parse(await storage.backup());after.created=before.created;after.settings.shelfHideEmptyGroups=true;expect(after).toEqual(before);
  await toggle();expect(folders()).toEqual(['Library']);
});
it.each(['folder','tabs'] as const)('falls back from a newly hidden active %s group and does not reopen it on disabling',async style=>{
  await storage.put('settings','reader',{...prefs,shelfGroupStyle:style,shelfHideEmptyGroups:false});await app();
  await click(style==='folder'?'打开分组 Empty，0 本书':'Empty');expect(host.textContent).toContain('此分组暂无书籍');await toggle();
  if(style==='folder')expect(folders()).toEqual(['Library']);else expect(host.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe('全部');
  await toggle();if(style==='folder')expect(folders()).toEqual(['Library','Empty']);else expect(host.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toBe('全部');
});
it('keeps the current nonempty group while filtering to no results',async()=>{
  await app();await click('打开分组 Library，1 本书');await filter('missing');expect(host.textContent).toContain('没有匹配的书籍');expect(host.querySelector('[aria-label="返回书架文件夹"]')!.textContent).toBe('Library');
  await click('返回书架文件夹');expect(folders()).toEqual(['Library']);
});
it('updates both groups and falls back when the last book is reassigned through its real editor',async()=>{
  await app();await click('打开分组 Library，1 本书');await detail();await click('修改分组');
  const panel=host.querySelector('[aria-label="修改分组"]')!;
  for(const label of ['Library','Empty'])await act(async()=>Array.from(panel.querySelectorAll('label')).find(n=>n.textContent===label)!.querySelector('input')!.click());
  await click('确定');await vi.waitFor(async()=>{await act(async()=>{expect(await storage.all('books')).toEqual([{...book,groups:['Empty']}]);});});
  await click('关闭');expect(folders()).toEqual(['Empty']);
  expect(await storage.all('books')).toEqual([{...book,groups:['Empty']}]);expect(await storage.preference('bookGroups',[])).toEqual(groups);
});
it('hides the current group after deleting its last book while keeping the group and detached bookmark',async()=>{
  await app();await click('打开分组 Library，1 本书');await detail();await click('移出书架');await click('确定');
  await vi.waitFor(async()=>{await act(async()=>{await storage.all('books');});expect(host.querySelector('[aria-label="书籍详情"]')).toBeNull();});
  expect(folders()).toEqual([]);expect(host.textContent).toContain('书架还空着');expect(await storage.preference('bookGroups',[])).toEqual(groups);
  expect(await storage.preference<any[]>('detachedBookmarks',[])).toHaveLength(1);
});
it('round trips the full own ZIP and preserves the current hide-empty setting when layout is ignored',async()=>{
  const original=await readBackupArchive(await createBackupArchive());await storage.put('settings','reader',{...prefs,shelfHideEmptyGroups:false});
  await storage.restore(JSON.stringify(original),['layout']);expect((await storage.settings()).shelfHideEmptyGroups).toBe(false);expect(await storage.all('books')).toEqual(original.books);
  await storage.restore(JSON.stringify(original));const restored=await readBackupArchive(await createBackupArchive());expect({...restored,created:original.created}).toEqual(original);
  await app();expect(folders()).toEqual(['Library']);
});
