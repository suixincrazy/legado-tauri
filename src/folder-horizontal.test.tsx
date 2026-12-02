import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,newBook,type Book,type BookGroup,type Settings} from './model';
import {folderCoverCount} from './bookshelf-model';
import {ShelfFolders} from './ShelfFolders';
import {BookshelfSettings} from './Bookshelf';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive} from './backup-archive';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const group:BookGroup={id:'g',name:'Public folder',show:true,order:0,enableRefresh:true,bookSort:2,cover:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='};
const books=['Zulu','Alpha','Beta','Gamma','Delta'].map((name,i)=>({...newBook(name,'txt',[{title:'Chapter',content:'Public body'}],'Author '+i),id:name,groups:['g'],pinned:i===0,lastRead:i}));
const prefs:Settings={...DEFAULT_SETTINGS,shelfGroupStyle:'folder',shelfSmartGroups:false,shelfFolderLayout:'horizontal',shelfFolderCoverCount:4};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(async()=>{host=document.createElement('div');document.body.append(host);root=createRoot(host);const db=await openDB('legado-reader');for(const s of Array.from(db.objectStoreNames))await db.clear(s);db.close();});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();});
const render=async(props:Partial<Parameters<typeof ShelfFolders>[0]>={})=>act(async()=>root.render(<ShelfFolders books={books} groups={[group]} prefs={prefs} filter="" open={()=>{}} read={()=>{}} {...props}/>));
const change=async(label:string,value:string)=>act(async()=>{const n=host.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`)!;n.value=value;n.dispatchEvent(new Event('change',{bubbles:true}));});
it('uses a safe default count for missing, out-of-range or malformed saved settings',()=>{
  for(const value of [undefined,0,11,-1,2.5,NaN,'8',null])expect(folderCoverCount({shelfFolderCoverCount:value as any})).toBe(4);
  expect(folderCoverCount({shelfFolderCoverCount:1})).toBe(1);expect(folderCoverCount({shelfFolderCoverCount:10})).toBe(10);
});
it('renders the current pinned and group-sorted books with a full count and separate actions',async()=>{
  const open=vi.fn(),read=vi.fn();await render({open,read});
  expect(Array.from(host.querySelectorAll<HTMLElement>('[data-folder-book]')).map(n=>n.dataset.folderBook)).toEqual(['Zulu','Alpha','Beta','Delta']);
  expect(host.querySelector('.shelf-folder-heading')!.textContent).toContain('5 本书');
  expect(host.querySelector('button button')).toBeNull();expect(host.querySelector('.group-cover')).toBeNull();
  await act(async()=>host.querySelector<HTMLButtonElement>('[data-folder-book="Beta"]')!.click());expect(read).toHaveBeenCalledWith(books[2],'g');expect(open).not.toHaveBeenCalled();
  await act(async()=>host.querySelector<HTMLButtonElement>('[data-shelf-group]')!.click());expect(open).toHaveBeenCalledWith('g');expect(read).toHaveBeenCalledTimes(1);
});
it('uses name and author filtering for both the preview and its total',async()=>{
  await render({filter:'AUTHOR 3'});expect(host.querySelector('.shelf-folder-heading')!.textContent).toContain('1 本书');expect(host.querySelector<HTMLElement>('[data-folder-book]')!.dataset.folderBook).toBe('Gamma');
  await render({filter:'alpha'});expect(host.querySelector<HTMLElement>('[data-folder-book]')!.dataset.folderBook).toBe('Alpha');
});
it('keeps an empty group navigable without creating empty book buttons',async()=>{
  await render({books:[]});expect(host.querySelector('.shelf-folder-empty')!.textContent).toBe('空分组');expect(host.querySelector('[data-shelf-group]')).not.toBeNull();expect(host.querySelector('[data-folder-book]')).toBeNull();
  await render({filter:'missing'});expect(host.querySelector('.shelf-folder-empty')!.textContent).toBe('无匹配书籍');
});
it.each([1,2,10])('uses %i columns and leaves genuinely empty slots inert',async count=>{
  await render({books:books.slice(0,2),prefs:{...prefs,shelfFolderCoverCount:count}});
  expect(host.querySelectorAll('[data-folder-book]')).toHaveLength(Math.min(count,2));
  expect(host.querySelectorAll('.shelf-folder-books>[aria-hidden]')).toHaveLength(Math.max(0,count-2));
});
it('keeps default composite layout when older settings omit horizontal choices',async()=>{
  await render({prefs:{...prefs,shelfFolderLayout:undefined,shelfFolderCoverCount:undefined}});expect(host.querySelector('.horizontal')).toBeNull();expect(host.querySelector('.group-cover')).not.toBeNull();
});
it('retains a chosen horizontal count when temporarily using tabs or composite folders',async()=>{
  const saved:Settings[]=[];function Harness(){const [p,set]=useState(prefs);return <BookshelfSettings prefs={p} save={n=>{saved.push(n);set(n);}} close={()=>{}}/>;}
  await act(async()=>root.render(<Harness/>));await change('横排封面数量','10');await change('文件夹布局','standard');expect(host.querySelector('[aria-label="横排封面数量"]')).toBeNull();await change('分组样式','tabs');expect(host.querySelector('[aria-label="文件夹布局"]')).toBeNull();await change('分组样式','folder');await change('文件夹布局','horizontal');expect(host.querySelector<HTMLSelectElement>('[aria-label="横排封面数量"]')!.value).toBe('10');
  expect(saved.at(-1)).toEqual({...prefs,shelfFolderCoverCount:10});
});
it('round trips the entire own archive with horizontal choices and book data intact',async()=>{
  await storage.put('settings','reader',prefs);await storage.put('settings','bookGroups',[group]);for(const b of books)await storage.put('books',b.id,b);
  const before=await readBackupArchive(await createBackupArchive());await storage.put('settings','reader',{...prefs,shelfFolderLayout:'standard',shelfFolderCoverCount:1});await storage.restore(JSON.stringify(before));
  const after=await readBackupArchive(await createBackupArchive());expect({...after,created:before.created}).toEqual(before);expect((await storage.settings()).shelfFolderLayout).toBe('horizontal');
});
it('honors ignore-layout restore without losing horizontal preferences or incoming books',async()=>{
  await storage.put('settings','reader',prefs);await storage.put('settings','bookGroups',[group]);await storage.put('books',books[0].id,books[0]);const before=JSON.parse(await storage.backup());
  await storage.put('settings','reader',{...prefs,shelfFolderLayout:'standard',shelfFolderCoverCount:9});await storage.restore(JSON.stringify(before),['layout']);expect(await storage.settings()).toMatchObject({shelfFolderLayout:'standard',shelfFolderCoverCount:9});expect(await storage.all<Book>('books')).toEqual([books[0]]);
});
