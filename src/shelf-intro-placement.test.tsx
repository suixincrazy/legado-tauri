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
const books:Book[]=['<p>First &amp; safe</p><p>Next<br>line</p>','   ','A long introduction. '.repeat(150)].map((intro,i)=>({...newBook(`Public ${i}`,'txt',[{title:'Kept chapter',content:'Original text'}],'Public author'),id:String(i),intro,added:i+1,lastRead:0,groups:['Library'],bookmarks:[{chapter:0,offset:.25,title:'Kept mark',created:12}]}));
const groups:BookGroup[]=[{id:'Library',name:'Library',order:0,show:true,enableRefresh:true,bookSort:-1}];
const prefs:Settings={...DEFAULT_SETTINGS,themeMode:'day',welcomeShowTime:0,startPage:'books',shelfGroupStyle:'tabs',shelfSort:'name'};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(async()=>{
  const db=await openDB('legado-reader');for(const name of Array.from(db.objectStoreNames))await db.clear(name);db.close();
  await storage.put('settings','reader',prefs);await storage.put('settings','bookGroups',groups);for(const b of books)await storage.put('books',b.id,b);await backupConfig();
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();});
const intros=()=>Array.from(host.querySelectorAll<HTMLElement>('.shelf-intro'));
const shelf=async(p:Settings,open=vi.fn(),detail=vi.fn(),reorder=vi.fn())=>act(async()=>root.render(<Bookshelf books={books} prefs={p} open={open} detail={detail} reorder={reorder}/>));
const click=async(label:string)=>act(async()=>{const n=Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(n=>n.getAttribute('aria-label')===label||n.textContent===label);expect(n).toBeDefined();n!.click();});
const app=async()=>{await act(async()=>root.render(<App/>));await vi.waitFor(async()=>{await act(async()=>{await storage.settings();});expect(host.querySelector('[aria-label="更多选项"]')).not.toBeNull();});};
const placement=async()=>act(async()=>host.querySelector<HTMLInputElement>('[aria-label="简介显示在书卡下方"]')!.click());

it.each([undefined,false,0,'true',null])('preserves column placement for absent or invalid value %s',async value=>{
  await shelf({...prefs,shelfShowIntro:true,shelfIntroBelow:value as any});expect(host.querySelectorAll('.book-meta .shelf-intro')).toHaveLength(2);expect(host.querySelector('.shelf-intro-below')).toBeNull();expect(DEFAULT_SETTINGS.shelfIntroBelow).toBe(false);
});
it.each([0,1,3,10])('places one safe introduction below each card with limit %s',async shelfIntroLines=>{
  const original=structuredClone(books);await shelf({...prefs,shelfShowIntro:true,shelfIntroBelow:true,shelfIntroLines});expect(host.querySelectorAll('.book-open>.shelf-intro')).toHaveLength(2);expect(host.querySelector('.book-meta .shelf-intro')).toBeNull();expect(intros()[0].textContent).toBe('First & safe\nNext\nline');expect(intros().every(n=>n.children.length===0)).toBe(true);expect(books).toEqual(original);
  const button=host.querySelector('[aria-label="阅读 Public 0"]')!;expect(button.getAttribute('aria-describedby')).toBe(intros()[0].id);expect(host.querySelector('[data-book-id="1"]')!.classList.contains('shelf-intro-below')).toBe(false);
});
it.each(['compact','grid'] as const)('keeps %s unchanged with below placement enabled',async layout=>{await shelf({...prefs,layout,shelfShowIntro:true,shelfIntroBelow:true});expect(intros()).toEqual([]);expect(host.querySelector('.shelf-intro-below')).toBeNull();});
it('keeps reading/detail/reorder reachable through the whole card',async()=>{
  const open=vi.fn(),detail=vi.fn(),reorder=vi.fn();await shelf({...prefs,shelfShowIntro:true,shelfIntroBelow:true,shelfSort:'manual'},open,detail,reorder);
  await act(async()=>intros()[0].click());expect(open).toHaveBeenCalledWith(books[0]);
  await act(async()=>intros()[0].dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})));expect(detail).toHaveBeenCalledWith(books[0]);
  await act(async()=>host.querySelector('[aria-label="移动 Public 0"]')!.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true})));expect(reorder).toHaveBeenCalledWith('0','1');
});
it('hides placement while synopsis is disabled without clearing it',async()=>{
  const save=vi.fn();await act(async()=>root.render(<BookshelfSettings prefs={{...prefs,shelfShowIntro:false,shelfIntroBelow:true}} save={save} close={()=>{}}/>));expect(host.querySelector('[aria-label="简介显示在书卡下方"]')).toBeNull();
  await act(async()=>host.querySelector<HTMLInputElement>('[aria-label="显示书籍简介"]')!.click());expect(save).toHaveBeenCalledWith({...prefs,shelfShowIntro:true,shelfIntroBelow:true});
});
it('persists the actual placement option with no other payload changes',async()=>{
  await storage.put('settings','reader',{...prefs,shelfShowIntro:true});await app();const before=JSON.parse(await storage.backup());await click('更多选项');await click('书架布局');await placement();await click('确定');expect(host.querySelectorAll('.book-open>.shelf-intro')).toHaveLength(2);
  const after=JSON.parse(await storage.backup());after.created=before.created;after.settings.shelfIntroBelow=false;expect(after).toEqual(before);
  await act(async()=>root.unmount());root=createRoot(host);await app();expect(host.querySelectorAll('.book-open>.shelf-intro')).toHaveLength(2);
  await click('更多选项');await click('书架布局');await placement();await click('确定');expect(host.querySelectorAll('.book-meta .shelf-intro')).toHaveLength(2);
});
it('uses below placement in the real group list but excludes folder previews',async()=>{
  await storage.put('settings','reader',{...prefs,shelfGroupStyle:'folder',shelfFolderLayout:'horizontal',shelfShowIntro:true,shelfIntroBelow:true});await app();expect(host.querySelector('.shelf-folders .shelf-intro')).toBeNull();await click('打开分组 Library，3 本书');expect(host.querySelectorAll('.book-open>.shelf-intro')).toHaveLength(2);await click('返回书架文件夹');expect(host.querySelector('.shelf-folders .shelf-intro')).toBeNull();
});
it('includes placement in own ZIP and preserves local placement when layout is ignored',async()=>{
  await storage.put('settings','reader',{...prefs,shelfShowIntro:true,shelfIntroBelow:true});const original=await readBackupArchive(await createBackupArchive());await storage.put('settings','reader',{...prefs,shelfShowIntro:true,shelfIntroBelow:false});
  await storage.restore(JSON.stringify(original),['layout']);const ignored=await readBackupArchive(await createBackupArchive());expect(ignored.settings.shelfIntroBelow).toBe(false);expect({...ignored,created:original.created,settings:{...ignored.settings,shelfIntroBelow:true}}).toEqual(original);
  await storage.restore(JSON.stringify(original));const restored=await readBackupArchive(await createBackupArchive());expect({...restored,created:original.created}).toEqual(original);await app();expect(host.querySelectorAll('.book-open>.shelf-intro')).toHaveLength(2);
});
