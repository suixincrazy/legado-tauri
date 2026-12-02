import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,newBook,type Book,type BookGroup,type Settings} from './model';
import {Bookshelf,BookshelfSettings} from './Bookshelf';
import {ShelfFolders} from './ShelfFolders';
import {shelfBookType} from './bookshelf-model';
import App from './App';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import {backupConfig} from './backup';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const books:Book[]=(['txt','epub','online'] as const).map((kind,i)=>({...newBook(`Public ${kind}`,kind,[{title:'Kept chapter',content:'Original text'},{title:'Next chapter',content:'More text'}],'Public author'),id:kind,added:i+1,lastRead:0,groups:['Library'],bookmarks:[{chapter:0,offset:.25,title:'Kept mark',created:12}],legacy:{type:8},category:'Audio'}));
const groups:BookGroup[]=[{id:'Library',name:'Library',order:0,show:true,enableRefresh:true,bookSort:-1}];
const prefs:Settings={...DEFAULT_SETTINGS,themeMode:'day',welcomeShowTime:0,startPage:'books',shelfGroupStyle:'tabs',shelfSort:'name'};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(async()=>{
  const db=await openDB('legado-reader');for(const name of Array.from(db.objectStoreNames))await db.clear(name);db.close();
  await storage.put('settings','reader',prefs);await storage.put('settings','bookGroups',groups);for(const b of books)await storage.put('books',b.id,b);await backupConfig();
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();});
const labels=()=>Array.from(host.querySelectorAll('.shelf-book-type')).map(n=>n.textContent);
const shelf=async(p:Settings,open=vi.fn(),detail=vi.fn(),reorder=vi.fn())=>act(async()=>root.render(<Bookshelf books={books} prefs={p} open={open} detail={detail} reorder={reorder}/>));
const click=async(label:string)=>act(async()=>{const n=Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(n=>n.getAttribute('aria-label')===label||n.textContent===label);expect(n).toBeDefined();n!.click();});
const app=async()=>{await act(async()=>root.render(<App/>));await vi.waitFor(async()=>{await act(async()=>{await storage.settings();});expect(host.querySelector('[aria-label="更多选项"]')).not.toBeNull();});};

it('uses current supported kinds rather than category or legacy media flags',()=>{
  expect(books.map(shelfBookType)).toEqual(['TXT','EPUB','在线']);expect(shelfBookType({kind:'audio'} as any)).toBe('');expect(DEFAULT_SETTINGS.shelfShowBookType).toBe(false);
});
it.each([undefined,false,0,'true',null])('preserves the existing shelf for disabled or absent preference %s',async value=>{
  await shelf({...prefs,shelfShowBookType:value as any});expect(labels()).toEqual([]);expect(host.querySelector('button')!.getAttribute('aria-label')).toBe('阅读 Public txt');
});
it.each(['list','compact','grid'] as const)('shows accurate accessible labels in %s without changing data or reading/detail actions',async layout=>{
  const original=structuredClone(books),open=vi.fn(),detail=vi.fn();await shelf({...prefs,layout,shelfShowBookType:true},open,detail);
  expect(labels()).toEqual(['TXT','EPUB','在线']);const button=host.querySelector<HTMLButtonElement>('[aria-label="阅读 Public epub，类型：EPUB"]')!;
  await act(async()=>button.click());expect(open).toHaveBeenCalledWith(books[1]);
  await act(async()=>button.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})));expect(detail).toHaveBeenCalledWith(books[1]);
  expect(books).toEqual(original);expect(host.querySelectorAll('.shelf-unread')).toHaveLength(3);
});
it.each(['hide','overlay'] as const)('keeps the type available with %s book titles',async shelfName=>{
  await shelf({...prefs,layout:'grid',shelfName,shelfShowBookType:true});expect(labels()).toEqual(['TXT','EPUB','在线']);expect(host.querySelector('[aria-label="阅读 Public txt，类型：TXT"]')).not.toBeNull();
});
it('retains keyboard reorder and book identity while labels are visible',async()=>{
  const reorder=vi.fn();await shelf({...prefs,shelfSort:'manual',shelfShowBookType:true},vi.fn(),vi.fn(),reorder);
  await act(async()=>host.querySelector('[aria-label="移动 Public txt"]')!.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true})));expect(reorder).toHaveBeenCalledWith('txt','epub');
});
it('shows types on horizontal book previews with unchanged group reading callbacks',async()=>{
  const read=vi.fn();await act(async()=>root.render(<ShelfFolders books={books} groups={groups} prefs={{...prefs,shelfFolderLayout:'horizontal',shelfShowBookType:true}} filter="" open={()=>{}} read={read}/>));
  expect(labels()).toEqual(['EPUB','在线','TXT']);await click('阅读 Public online，Public author，类型：在线');expect(read).toHaveBeenCalledWith(books[2],'Library');
  expect(host.querySelector('[aria-label="打开分组 Library，3 本书"]')).not.toBeNull();
});
it('does not assign a single book type to a mixed group composite',async()=>{
  await act(async()=>root.render(<ShelfFolders books={books} groups={groups} prefs={{...prefs,shelfFolderLayout:'standard',shelfShowBookType:true}} filter="" open={()=>{}}/>));expect(labels()).toEqual([]);expect(host.querySelectorAll('.cover')).toHaveLength(3);
});
it('changes only the new setting through its controlled accessible option',async()=>{
  const save=vi.fn();await act(async()=>root.render(<BookshelfSettings prefs={prefs} save={save} close={()=>{}}/>));const n=host.querySelector<HTMLInputElement>('[aria-label="显示书籍类型"]')!;expect(n.checked).toBe(false);await act(async()=>n.click());expect(save).toHaveBeenCalledWith({...prefs,shelfShowBookType:true});
});
it('persists real UI toggles across remount without changing books or groups',async()=>{
  await app();const before=JSON.parse(await storage.backup());await click('更多选项');await click('书架布局');await act(async()=>host.querySelector<HTMLInputElement>('[aria-label="显示书籍类型"]')!.click());await click('确定');expect(labels()).toHaveLength(3);
  const after=JSON.parse(await storage.backup());after.created=before.created;after.settings.shelfShowBookType=false;expect(after).toEqual(before);
  await act(async()=>root.unmount());root=createRoot(host);await app();expect(labels()).toHaveLength(3);
  await click('更多选项');await click('书架布局');await act(async()=>host.querySelector<HTMLInputElement>('[aria-label="显示书籍类型"]')!.click());await click('确定');expect(labels()).toEqual([]);
});
it('keeps the same labels after entering a real folder and returning to its preview',async()=>{
  await storage.put('settings','reader',{...prefs,shelfGroupStyle:'folder',shelfFolderLayout:'horizontal',shelfShowBookType:true});await app();const preview=()=>Array.from(host.querySelectorAll('.shelf-folder-books .shelf-book-type')).map(n=>n.textContent),before=preview();await click('打开分组 Library，3 本书');expect(labels()).toEqual(before);await click('返回书架文件夹');expect(preview()).toEqual(before);
});
it('restores a complete own ZIP and preserves the current type option when layout is ignored',async()=>{
  await storage.put('settings','reader',{...prefs,shelfShowBookType:true});const original=await readBackupArchive(await createBackupArchive());await storage.put('settings','reader',{...prefs,shelfShowBookType:false});
  await storage.restore(JSON.stringify(original),['layout']);const ignored=await readBackupArchive(await createBackupArchive());expect(ignored.settings.shelfShowBookType).toBe(false);expect({...ignored,created:original.created,settings:{...ignored.settings,shelfShowBookType:true}}).toEqual(original);
  await storage.restore(JSON.stringify(original));const restored=await readBackupArchive(await createBackupArchive());expect({...restored,created:original.created}).toEqual(original);await app();expect(labels()).toHaveLength(3);
});
