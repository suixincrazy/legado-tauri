import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,newBook,type Book,type BookGroup,type Settings} from './model';
import {Bookshelf,BookshelfSettings} from './Bookshelf';
import {ShelfFolders} from './ShelfFolders';
import {shelfIntroLines,shelfIntroText} from './shelf-intro';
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
const lines=async(value:number)=>act(async()=>{const n=host.querySelector<HTMLSelectElement>('[aria-label="简介行数"]')!;n.value=String(value);n.dispatchEvent(new Event('change',{bubbles:true}));});

it('formats paragraphs and entities as text without executable markup or remote elements',()=>{
  const source='<p>First &amp; safe</p><script>throw 1</script><style>body{display:none}</style><iframe src="https://example.invalid"></iframe><img src="https://example.invalid/a" onerror="throw 2"><p>Next<br>line</p>';
  expect(shelfIntroText(source)).toBe('First & safe\nNext\nline');expect(shelfIntroText('&lt;img src=x onerror=alert(1)&gt;')).toBe('<img src=x onerror=alert(1)>');
  for(const value of [undefined,null,13,{},' \n ','<p>&nbsp;</p>'])expect(shelfIntroText(value)).toBe('');
});
it('uses three lines for missing or invalid limits and accepts only explicit integer 0-10',()=>{
  expect(DEFAULT_SETTINGS.shelfShowIntro).toBe(false);expect(DEFAULT_SETTINGS.shelfIntroLines).toBe(3);
  for(const value of [undefined,null,-1,11,2.5,Infinity,NaN,'0','10',false])expect(shelfIntroLines({shelfIntroLines:value as any})).toBe(3);
  for(const value of [0,1,3,10])expect(shelfIntroLines({shelfIntroLines:value})).toBe(value);
});
it.each([undefined,false,0,'true',null])('keeps the default shelf for disabled or invalid preference %s',async value=>{
  await shelf({...prefs,shelfShowIntro:value as any});expect(intros()).toEqual([]);expect(host.querySelector('[aria-describedby]')).toBeNull();
});
it.each(['compact','grid'] as const)('keeps introductions out of %s cards',async layout=>{
  await shelf({...prefs,layout,shelfShowIntro:true});expect(intros()).toEqual([]);
});
it.each([undefined,0,1,10,99])('limits the list preview with preference %s without changing the saved introduction',async value=>{
  const original=structuredClone(books);await shelf({...prefs,shelfShowIntro:true,shelfIntroLines:value});expect(intros()).toHaveLength(2);
  expect(intros()[0].textContent).toBe('First & safe\nNext\nline');expect(intros()[1].textContent).toBe(books[2].intro!.trim());
  for(const n of intros()){expect(n.style.webkitLineClamp).toBe(value===0?'':String(value===1||value===10?value:3));expect(n.classList.contains('shelf-intro-all')).toBe(value===0);expect(n.querySelector('*')).toBeNull();}
  expect(books).toEqual(original);const button=host.querySelector('[aria-label="阅读 Public 0"]')!;expect(button.getAttribute('aria-describedby')).toBe(intros()[0].id);
});
it('preserves reading, detail and keyboard reorder actions when a preview is shown',async()=>{
  const open=vi.fn(),detail=vi.fn(),reorder=vi.fn();await shelf({...prefs,shelfShowIntro:true,shelfSort:'manual'},open,detail,reorder);
  await click('阅读 Public 0');expect(open).toHaveBeenCalledWith(books[0]);
  await act(async()=>host.querySelector('[aria-label="阅读 Public 0"]')!.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})));expect(detail).toHaveBeenCalledWith(books[0]);
  await act(async()=>host.querySelector('[aria-label="移动 Public 0"]')!.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true})));expect(reorder).toHaveBeenCalledWith('0','1');
});
it.each(['standard','horizontal'] as const)('keeps %s group previews unchanged',async shelfFolderLayout=>{
  await act(async()=>root.render(<ShelfFolders books={books} groups={groups} prefs={{...prefs,shelfShowIntro:true,shelfFolderLayout}} filter="" open={()=>{}}/>));expect(intros()).toEqual([]);
});
it('exposes an accessible opt-in and retains its limit while disabled',async()=>{
  const save=vi.fn();await act(async()=>root.render(<BookshelfSettings prefs={prefs} save={save} close={()=>{}}/>));expect(host.querySelector('[aria-label="简介行数"]')).toBeNull();
  await act(async()=>host.querySelector<HTMLInputElement>('[aria-label="显示书籍简介"]')!.click());expect(save).toHaveBeenLastCalledWith({...prefs,shelfShowIntro:true});
  await act(async()=>root.render(<BookshelfSettings prefs={{...prefs,shelfShowIntro:true}} save={save} close={()=>{}}/>));await lines(0);expect(save).toHaveBeenLastCalledWith({...prefs,shelfShowIntro:true,shelfIntroLines:0});
});
it('persists actual UI options across remount and changes only the two preferences',async()=>{
  await app();const before=JSON.parse(await storage.backup());await click('更多选项');await click('书架布局');await act(async()=>host.querySelector<HTMLInputElement>('[aria-label="显示书籍简介"]')!.click());await lines(0);await click('确定');expect(intros()).toHaveLength(2);
  const after=JSON.parse(await storage.backup());after.created=before.created;after.settings.shelfShowIntro=false;after.settings.shelfIntroLines=3;expect(after).toEqual(before);
  await act(async()=>root.unmount());root=createRoot(host);await app();expect(intros().every(n=>n.classList.contains('shelf-intro-all'))).toBe(true);
  await click('更多选项');await click('书架布局');await act(async()=>host.querySelector<HTMLInputElement>('[aria-label="显示书籍简介"]')!.click());await click('确定');expect(intros()).toEqual([]);expect((await storage.settings()).shelfIntroLines).toBe(0);
});
it('shows previews only after opening the real ordinary group list',async()=>{
  await storage.put('settings','reader',{...prefs,shelfGroupStyle:'folder',shelfFolderLayout:'horizontal',shelfShowIntro:true});await app();expect(host.querySelector('.shelf-folders .shelf-intro')).toBeNull();
  await click('打开分组 Library，3 本书');expect(intros()).toHaveLength(2);await click('返回书架文件夹');expect(host.querySelector('.shelf-folders .shelf-intro')).toBeNull();
});
it('round trips a complete ZIP and ignores both preferences when layout restore is excluded',async()=>{
  await storage.put('settings','reader',{...prefs,shelfShowIntro:true,shelfIntroLines:0});const original=await readBackupArchive(await createBackupArchive());await storage.put('settings','reader',{...prefs,shelfShowIntro:false,shelfIntroLines:1});
  await storage.restore(JSON.stringify(original),['layout']);const ignored=await readBackupArchive(await createBackupArchive());expect(ignored.settings.shelfShowIntro).toBe(false);expect(ignored.settings.shelfIntroLines).toBe(1);expect({...ignored,created:original.created,settings:{...ignored.settings,shelfShowIntro:true,shelfIntroLines:0}}).toEqual(original);
  await storage.restore(JSON.stringify(original));const restored=await readBackupArchive(await createBackupArchive());expect({...restored,created:original.created}).toEqual(original);await app();expect(intros()).toHaveLength(2);expect(intros().every(n=>n.classList.contains('shelf-intro-all'))).toBe(true);
});
