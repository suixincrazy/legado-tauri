import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,newBook,type Book,type BookGroup,type Settings} from './model';
import {Bookshelf,BookshelfSettings} from './Bookshelf';
import {ShelfFolders} from './ShelfFolders';
import App from './App';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import {backupConfig} from './backup';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const books:Book[]=['txt','epub','online'].map((kind,i)=>({...newBook('Public '+kind,kind as Book['kind'],[{title:'Current chapter',content:'Original public body'},{title:'Latest saved '+i,content:'Public final body'}],'Public author'),id:String(i),added:i+1,lastRead:0,chapter:0,offset:.25,groups:['Library'],intro:'Public synopsis',bookmarks:[{chapter:0,offset:.25,title:'Kept mark',created:12}]}));
const groups:BookGroup[]=[{id:'Library',name:'Library',order:0,show:true,enableRefresh:true,bookSort:-1}];
const prefs:Settings={...DEFAULT_SETTINGS,themeMode:'day',welcomeShowTime:0,startPage:'books',shelfGroupStyle:'tabs',shelfSort:'name'};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(async()=>{
  const db=await openDB('legado-reader');for(const name of Array.from(db.objectStoreNames))await db.clear(name);db.close();
  await storage.put('settings','reader',prefs);await storage.put('settings','bookGroups',groups);for(const b of books)await storage.put('books',b.id,b);await backupConfig();
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();});
const latest=()=>Array.from(host.querySelectorAll('.shelf-latest')).map(n=>n.textContent);
const shelf=async(p:Settings,open=vi.fn(),detail=vi.fn(),reorder=vi.fn())=>act(async()=>root.render(<Bookshelf books={books} prefs={p} open={open} detail={detail} reorder={reorder}/>));
const click=async(label:string)=>act(async()=>{const n=Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(n=>n.getAttribute('aria-label')===label||n.textContent===label);expect(n).toBeDefined();n!.click();});
const app=async()=>{await act(async()=>root.render(<App/>));await vi.waitFor(async()=>{await act(async()=>{await storage.settings();});expect(host.querySelector('[aria-label="更多选项"]')).not.toBeNull();});};

it.each([undefined,true,null,0,'false'])('preserves the existing latest row unless explicitly disabled: %s',async value=>{
  expect(DEFAULT_SETTINGS.shelfShowLatestChapter).toBe(true);await shelf({...prefs,shelfShowLatestChapter:value as any});expect(latest()).toEqual(books.map(b=>b.chapters.at(-1)!.title));
});
it.each(['list','compact'] as const)('hides latest in %s while preserving current chapter, author, progress and data',async layout=>{
  const original=structuredClone(books);await shelf({...prefs,layout,shelfShowLatestChapter:true,shelfProgress:2,shelfShowIntro:true});const progress=Array.from(host.querySelectorAll('.book-meta small')).map(n=>n.textContent),bars=Array.from(host.querySelectorAll<HTMLElement>('.shelf-progress span')).map(n=>n.style.width);
  await shelf({...prefs,layout,shelfShowLatestChapter:false,shelfProgress:2,shelfShowIntro:true});expect(latest()).toEqual([]);expect(host.textContent).not.toContain('Latest saved');expect(host.textContent).toContain('Current chapter');expect(host.textContent).toContain('Public author');expect(Array.from(host.querySelectorAll('.book-meta small')).map(n=>n.textContent)).toEqual(progress);expect(Array.from(host.querySelectorAll<HTMLElement>('.shelf-progress span')).map(n=>n.style.width)).toEqual(bars);expect(books).toEqual(original);
  expect(host.querySelectorAll('.shelf-intro')).toHaveLength(layout==='list'?3:0);
});
it('removes the latest row when both its text and progress are hidden',async()=>{
  await shelf({...prefs,shelfShowLatestChapter:false,shelfProgress:0});expect(host.querySelectorAll('.book-meta p')).toHaveLength(6);expect(host.textContent).not.toContain('Latest saved');
});
it('keeps grid cards unchanged while preserving the option for a later list',async()=>{
  await shelf({...prefs,layout:'grid',shelfShowLatestChapter:true});const before=host.innerHTML;await shelf({...prefs,layout:'grid',shelfShowLatestChapter:false});expect(host.innerHTML).toBe(before);expect(latest()).toEqual([]);await shelf({...prefs,shelfShowLatestChapter:false});expect(latest()).toEqual([]);
});
it.each(['standard','horizontal'] as const)('keeps %s folder previews independent of latest chapter display',async shelfFolderLayout=>{
  await act(async()=>root.render(<ShelfFolders books={books} groups={groups} prefs={{...prefs,shelfFolderLayout,shelfShowLatestChapter:false}} filter="" open={()=>{}}/>));expect(latest()).toEqual([]);expect(host.textContent).not.toContain('Latest saved');expect(host.querySelector('[aria-label="打开分组 Library，3 本书"]')).not.toBeNull();
});
it('preserves reading, details and keyboard reorder when latest is hidden',async()=>{
  const open=vi.fn(),detail=vi.fn(),reorder=vi.fn();await shelf({...prefs,shelfShowLatestChapter:false,shelfSort:'manual'},open,detail,reorder);await click('阅读 Public txt');expect(open).toHaveBeenCalledWith(books[0]);await act(async()=>host.querySelector('[aria-label="阅读 Public txt"]')!.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})));expect(detail).toHaveBeenCalledWith(books[0]);await act(async()=>host.querySelector('[aria-label="移动 Public txt"]')!.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true})));expect(reorder).toHaveBeenCalledWith('0','1');
});
it('exposes a labelled default-on switch and only changes this preference',async()=>{
  const save=vi.fn();await act(async()=>root.render(<BookshelfSettings prefs={prefs} save={save} close={()=>{}}/>));const n=host.querySelector<HTMLInputElement>('[aria-label="显示最新章节"]')!;expect(n.checked).toBe(true);await act(async()=>n.click());expect(save).toHaveBeenCalledWith({...prefs,shelfShowLatestChapter:false});
});
it('persists real UI toggles across remount without rewriting books or groups',async()=>{
  await app();const before=JSON.parse(await storage.backup());await click('更多选项');await click('书架布局');await act(async()=>host.querySelector<HTMLInputElement>('[aria-label="显示最新章节"]')!.click());await click('确定');expect(latest()).toEqual([]);const after=JSON.parse(await storage.backup());after.created=before.created;after.settings.shelfShowLatestChapter=true;expect(after).toEqual(before);
  await act(async()=>root.unmount());root=createRoot(host);await app();expect(latest()).toEqual([]);await click('更多选项');await click('书架布局');await act(async()=>host.querySelector<HTMLInputElement>('[aria-label="显示最新章节"]')!.click());await click('确定');expect(latest()).toHaveLength(3);
});
it('applies the same setting after opening the real group list',async()=>{
  await storage.put('settings','reader',{...prefs,shelfGroupStyle:'folder',shelfShowLatestChapter:false});await app();await click('打开分组 Library，3 本书');expect(latest()).toEqual([]);expect(host.textContent).toContain('Current chapter');await click('返回书架文件夹');expect(host.querySelector('.shelf-folders')).not.toBeNull();
});
it('round trips the whole ZIP and preserves the current toggle when layout restore is ignored',async()=>{
  const original=await readBackupArchive(await createBackupArchive());await storage.put('settings','reader',{...prefs,shelfShowLatestChapter:false});await storage.restore(JSON.stringify(original),['layout']);const ignored=await readBackupArchive(await createBackupArchive());expect(ignored.settings.shelfShowLatestChapter).toBe(false);expect({...ignored,created:original.created,settings:{...ignored.settings,shelfShowLatestChapter:true}}).toEqual(original);await storage.restore(JSON.stringify(original));const restored=await readBackupArchive(await createBackupArchive());expect({...restored,created:original.created}).toEqual(original);await app();expect(latest()).toHaveLength(3);
});
it('restores an older own backup with the default enabled',async()=>{
  const old=await readBackupArchive(await createBackupArchive());delete old.settings.shelfShowLatestChapter;await storage.put('settings','reader',{...prefs,shelfShowLatestChapter:false});await storage.restore(JSON.stringify(old));expect((await storage.settings()).shelfShowLatestChapter).toBe(true);await app();expect(latest()).toHaveLength(3);
});
