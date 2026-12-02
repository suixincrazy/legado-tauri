import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,newBook,type Book,type BookGroup,type Settings} from './model';
import {shelfSortDirection,sortBooks,shelfGroupBooks} from './bookshelf-model';
import {ShelfFolders} from './ShelfFolders';
import App from './App';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import {backupConfig} from './backup';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const group:BookGroup={id:'g',name:'Public group',show:true,order:0,enableRefresh:true,bookSort:-1};
const make=(id:string,n:number,pinned=false):Book=>({...newBook('Title '+n,'txt',[{title:'Keep',content:'Original body '+id}],'Author '+n),id,added:n,lastRead:n,latestChapterTime:n,order:n,pinned,groups:['g'],bookmarks:[{chapter:0,offset:.25,title:'Keep',created:12}]});
const books=[make('high',30),make('low',10),make('mid',20),make('pin-high',50,true),make('pin-low',40,true)].map(b=>({...b,cover:'https://public.example/'+b.id+'.png'}));
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(async()=>{
  const db=await openDB('legado-reader');for(const name of Array.from(db.objectStoreNames))await db.clear(name);db.close();
  await storage.put('settings','reader',{...DEFAULT_SETTINGS,themeMode:'light',welcomeShowTime:0,showShelfStatus:true,shelfGroupStyle:'folder',shelfFolderLayout:'horizontal',shelfFolderCoverCount:4});
  await storage.put('settings','bookGroups',[group]);for(const b of books)await storage.put('books',b.id,b);await backupConfig();
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();});
const ids=(b:Book[])=>b.map(b=>b.id);
const modes:Settings['shelfSort'][]=['recent','updated','name','manual','combined','author'];
it.each(modes)('orders %s in both directions inside each pinned group without mutating data',sort=>{
  const before=structuredClone(books);
  expect(ids(sortBooks(books,sort,'asc'))).toEqual(['pin-low','pin-high','low','mid','high']);
  expect(ids(sortBooks(books,sort,'desc'))).toEqual(['pin-high','pin-low','high','mid','low']);
  expect(books).toEqual(before);
});
it('preserves each previous default for missing, automatic and invalid directions',()=>{
  for(const mode of modes)for(const direction of [undefined,'auto','bad',null,1] as any[]){
    const asc=['name','author','manual'].includes(mode);
    expect(shelfSortDirection(mode,direction)).toBe(asc?'asc':'desc');
    expect(ids(sortBooks(books,mode,direction))).toEqual(asc?['pin-low','pin-high','low','mid','high']:['pin-high','pin-low','high','mid','low']);
  }
});
it.each(modes)('keeps equal %s values stable in either direction',sort=>{
  const tied=[{...make('first',1)},{...make('second',1)}];
  expect(ids(sortBooks(tied,sort,'asc'))).toEqual(['first','second']);
  expect(ids(sortBooks(tied,sort,'desc'))).toEqual(['first','second']);
});
it('uses numeric name order, recent added-time ties and missing update-time values',()=>{
  const ten={...make('ten',10),lastRead:0,latestChapterTime:undefined},two={...make('two',2),lastRead:0,latestChapterTime:5};
  expect(ids(sortBooks([ten,two],'name','asc'))).toEqual(['two','ten']);
  expect(ids(sortBooks([ten,two],'recent','desc'))).toEqual(['ten','two']);
  expect(ids(sortBooks([ten,two],'recent','asc'))).toEqual(['two','ten']);
  expect(ids(sortBooks([ten,two],'updated','asc'))).toEqual(['ten','two']);
});
it('applies a group sort override and the shared direction before filtering',()=>{
  const input=[{...make('z',1),name:'Zulu',author:'Public A'},{...make('a',9),name:'Alpha',author:'Public B'}];
  const prefs={...DEFAULT_SETTINGS,shelfSort:'recent' as const,shelfSortDirection:'desc' as const};
  expect(ids(shelfGroupBooks(input,'g',[{...group,bookSort:2}],prefs))).toEqual(['z','a']);
  expect(ids(shelfGroupBooks(input,'g',[{...group,bookSort:2}],prefs,'PUBLIC B'))).toEqual(['a']);
  expect(ids(shelfGroupBooks(input,'g',[group],prefs))).toEqual(['a','z']);
});
it('uses the same direction for composite and horizontal previews and the selected group',async()=>{
  const prefs={...await storage.settings(),shelfSort:'name' as const,shelfSortDirection:'desc' as const};
  await act(async()=>root.render(<ShelfFolders books={books} groups={[group]} prefs={prefs} filter="" open={()=>{}} read={()=>{}}/>));
  const expected=ids(shelfGroupBooks(books,'g',[group],prefs)).slice(0,4);
  expect(Array.from(host.querySelectorAll<HTMLElement>('[data-folder-book]')).map(n=>n.dataset.folderBook)).toEqual(expected);
  await act(async()=>root.render(<ShelfFolders books={books} groups={[group]} prefs={{...prefs,shelfFolderLayout:'standard'}} filter="" open={()=>{}}/>));
  expect(Array.from(host.querySelectorAll<HTMLImageElement>('.group-cover-composite .cover img')).map(n=>n.src)).toEqual(expected.map(id=>'https://public.example/'+id+'.png'));
  expect(host.querySelector('.shelf-folder-count')!.textContent).toBe('5 本书');
});
it('keeps canonical hidden positions and latest book contents when saving descending manual order',async()=>{
  const initial=[make('p1',1,true),make('p2',2,true),make('hidden',3),make('a',4),make('outside',5),make('b',6)];
  for(const b of await storage.all<Book>('books'))await storage.remove('books',b.id);
  for(const b of initial)await storage.put('books',b.id,b);
  await storage.put('books','b',{...initial[5],note:'Latest edit'});
  await storage.saveShelfOrder(['p2','p1','a','b'],'desc');
  const saved=await storage.all<Book>('books');
  expect(ids(sortBooks(saved,'manual','asc'))).toEqual(['p1','p2','hidden','b','outside','a']);
  expect(ids(sortBooks(saved.filter(b=>['p1','p2','a','b'].includes(b.id)),'manual','desc'))).toEqual(['p2','p1','a','b']);
  for(const b of saved)expect({...b,order:undefined}).toEqual({...initial.find(x=>x.id===b.id),note:b.id==='b'?'Latest edit':'',order:undefined});
  expect((await storage.saveShelfOrder(['p2','p1','a','b'],'desc')).size).toBe(0);
});
it('round trips the complete own archive and honors ignored layout preferences',async()=>{
  await storage.put('settings','reader',{...await storage.settings(),shelfSort:'manual',shelfSortDirection:'desc'});
  const original=await readBackupArchive(await createBackupArchive());
  await storage.put('settings','reader',{...await storage.settings(),shelfSortDirection:'asc'});
  await storage.restore(JSON.stringify(original),['layout']);expect((await storage.settings()).shelfSortDirection).toBe('asc');expect(await storage.all<Book>('books')).toEqual(original.books);
  await storage.restore(JSON.stringify(original));const after=await readBackupArchive(await createBackupArchive());expect({...after,created:original.created}).toEqual(original);
});
const app=async()=>{await act(async()=>root.render(<App/>));await vi.waitFor(async()=>{await act(async()=>{await storage.settings();});expect(host.querySelector('[data-shelf-group]')).not.toBeNull();});};
const click=async(label:string)=>act(async()=>Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(n=>n.getAttribute('aria-label')===label||n.textContent===label)!.click());
const setDirection=async(value:string)=>{
  await click('更多选项');await click('书架布局');
  await act(async()=>{const n=host.querySelector<HTMLSelectElement>('[aria-label="排序方向"]')!;n.value=value;n.dispatchEvent(new Event('change',{bubbles:true}));});await click('确定');
};
it('changes direction through settings without rewriting books or group preferences',async()=>{
  await storage.put('settings','reader',{...await storage.settings(),shelfSort:'manual'});
  await app();const before=JSON.parse(await storage.backup());await setDirection('desc');
  await vi.waitFor(()=>expect(host.querySelector<HTMLElement>('[data-folder-book]')!.dataset.folderBook).toBe('pin-high'));
  await click('打开分组 Public group，5 本书');expect(Array.from(host.querySelectorAll<HTMLElement>('[data-book-id]')).map(n=>n.dataset.bookId)).toEqual(['pin-high','pin-low','high','mid','low']);
  const after=JSON.parse(await storage.backup());after.created=before.created;after.settings.shelfSortDirection=before.settings.shelfSortDirection;expect(after).toEqual(before);
});
it('moves down in descending manual view, persists the visible order and rejects crossing pinned groups',async()=>{
  await storage.put('settings','reader',{...await storage.settings(),shelfSort:'manual',shelfSortDirection:'desc'});
  await app();await click('打开分组 Public group，5 本书');
  await act(async()=>host.querySelector('[aria-label="移动 Title 30"]')!.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true})));
  await vi.waitFor(async()=>{await act(async()=>{await storage.all('books');});expect(Array.from(host.querySelectorAll<HTMLElement>('[data-book-id]')).map(n=>n.dataset.bookId)).toEqual(['pin-high','pin-low','mid','high','low']);});
  expect(ids(sortBooks(await storage.all<Book>('books'),'manual','desc'))).toEqual(['pin-high','pin-low','mid','high','low']);
  const before=await storage.all<Book>('books');await act(async()=>host.querySelector('[aria-label="移动 Title 20"]')!.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true})));expect(await storage.all<Book>('books')).toEqual(before);
  await setDirection('asc');expect(Array.from(host.querySelectorAll<HTMLElement>('[data-book-id]')).map(n=>n.dataset.bookId)).toEqual(['pin-low','pin-high','low','high','mid']);
});
