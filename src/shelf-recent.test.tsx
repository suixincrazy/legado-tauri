import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import App from './App';
import {ShelfHeader} from './Bookshelf';
import {DEFAULT_SETTINGS,newBook,type Book} from './model';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import * as storage from './storage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const prefs={...DEFAULT_SETTINGS,shelfShowRecentReading:true,welcomeShowTime:0,readingRecordEnabled:false};
const first:Book={...newBook('同一本书','txt',[{title:'甲章',content:'甲本正文'}],'同一作者'),id:'a',lastRead:80,pinned:true,groups:['a']};
const second:Book={...first,id:'b',groups:[],pinned:false,chapter:1,lastRead:40,chapters:[first.chapters[0],{title:'乙章',content:'乙本正文'},{title:'尾章'}]};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
const node=(q:string)=>host.querySelector<HTMLElement>(q)!;
const recent=()=>node('.shelf-recent');
const open=vi.fn(),detail=vi.fn();
const header=async(books:Book[],settings=prefs)=>act(async()=>root.render(
  <ShelfHeader books={books} prefs={settings} filter="" setFilter={()=>{}} open={open} detail={detail}/>
));
beforeEach(async()=>{
  const db=await openDB('legado-reader');for(const name of Array.from(db.objectStoreNames))await db.clear(name);db.close();
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();vi.clearAllMocks();});

it('keeps the two switches independent, including empty and blank chapter states',async()=>{
  const books=[first,second];
  await header(books,{...prefs,shelfShowRecentReading:false});expect(node('.shelf-header')).toBeNull();
  await header(books,{...prefs,shelfShowRecentReading:false,showShelfStatus:true});
  expect(recent()).toBeNull();expect(node('.shelf-tools span').textContent).toBe('共 2 本 · 在读 1 本');
  await header(books);expect(node('.shelf-tools')).toBeNull();
  expect(recent().getAttribute('aria-label')).toBe('继续阅读 同一本书，乙章，50%');
  await header([{...first,chapters:[{title:'  '}]}]);expect(recent().textContent).toContain('尚未开始阅读');
  await header([]);expect(node('.shelf-header')).toBeNull();
  await header([],{...prefs,showShelfStatus:true});
  expect(node('.shelf-tools span').textContent).toBe('共 0 本 · 在读 0 本');
  expect(recent()).toBeNull();expect(node('input')).toBeNull();
});

it('keeps the exact copy for both actions, cancels slides and drops a pending hold when the book changes',async()=>{
  vi.useFakeTimers();await header([first,second]);
  const pointer=(type:string,y=20)=>recent().dispatchEvent(Object.assign(new Event(type,{bubbles:true}),{pointerId:1,button:0,isPrimary:true,clientX:20,clientY:y}));
  const mouse=(type:string)=>recent().dispatchEvent(new MouseEvent(type,{bubbles:true,detail:1,cancelable:true}));
  pointer('pointerdown');pointer('pointerup',66);mouse('click');
  pointer('pointerdown');vi.advanceTimersByTime(550);mouse('contextmenu');pointer('pointerup');mouse('click');
  expect(detail).toHaveBeenCalledExactlyOnceWith(second);expect(open).not.toHaveBeenCalled();
  recent().click();expect(open).toHaveBeenCalledExactlyOnceWith(second);
  pointer('pointerdown');await header([first]);vi.advanceTimersByTime(600);
  expect(detail).toHaveBeenCalledTimes(1);
  recent().click();expect(open).toHaveBeenLastCalledWith(first);
});

it('refreshes the header when positions, pending catalogs and titles change',async()=>{
  await header([first,second]);
  const changed={...first,offset:.4};
  await header([changed,second]);expect(recent().textContent).toContain('甲章100%');
  await header([{...changed,chapters:[],legacy:{durChapterTitle:'保留的章节'}}]);
  expect(recent().textContent).toContain('保留的章节');
  await header([{...changed,chapters:[{title:'更正'}],legacy:{durChapterTitle:'旧章'}}]);
  expect(recent().textContent).toContain('更正');
});

it('keeps the full shelf in a filtered folder and switches to the next copy after removal',async()=>{
  await storage.put('settings','reader',{...prefs,showShelfStatus:true,shelfGroupStyle:'folder'});
  await storage.put('settings','bookGroups',[{id:'a',name:'甲组',show:true,enableRefresh:true,order:0}]);
  for(const book of [first,second])await storage.put('books',book.id,book);
  await storage.put('records','gone',{id:'gone',bookId:'removed',bookName:'离架',chapter:'无',started:100,seconds:5});
  await act(async()=>root.render(<App/>));
  const ready=async(check:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await storage.settings();});check();});
  await ready(()=>expect(node('[data-shelf-group="a"]')).toBeTruthy());
  await act(async()=>node('[data-shelf-group="a"]').click());
  const input=node('[aria-label="筛选书架"]') as HTMLInputElement;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'无匹配');input.dispatchEvent(new Event('input',{bubbles:true}));});
  expect(node('.book')).toBeNull();expect(recent().textContent).toContain('乙章');
  await act(async()=>recent().dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})));
  expect(node('.detail-metadata').textContent).toContain('乙章');
  expect(node('.reader')).toBeNull();
  await act(async()=>node('.detail-bottom button').click());
  await act(async()=>node('[aria-label="移出书架"] footer button:last-child').click());
  await ready(()=>expect(recent().textContent).toContain('甲章'));
  expect(await storage.get('books','a')).toEqual(first);expect(await storage.get('books','b')).toBeUndefined();
  expect(node('.shelf-tools span').textContent).toBe('共 1 本 · 在读 0 本');
  expect(input.value).toBe('无匹配');expect(node('[aria-label="返回书架文件夹"]')).toBeTruthy();
});

it('round-trips the switches independently with the app ZIP and respects ignored layout',async()=>{
  await storage.put('settings','reader',prefs);
  for(const book of [first,second])await storage.put('books',book.id,book);
  const snapshot=await readBackupArchive(await createBackupArchive());
  const local={shelfShowRecentReading:false,showShelfStatus:true};
  await storage.put('settings','reader',{...prefs,...local});await storage.remove('books','b');
  await storage.restoreData(snapshot,['layout']);
  expect(await storage.settings()).toMatchObject(local);expect(await storage.get('books','b')).toEqual(second);
  await storage.restoreData(snapshot);
  expect(await storage.settings()).toMatchObject({shelfShowRecentReading:true,showShelfStatus:false});
  expect(await storage.all('books')).toEqual([first,second]);
});

it('defaults older layouts to off and rejects malformed switches before changing books',async()=>{
  await storage.put('settings','reader',{showShelfStatus:true});await storage.put('books','a',first);
  expect((await storage.settings()).shelfShowRecentReading).toBe(false);
  const snapshot=await storage.backupData();
  for(const key of ['shelfShowRecentReading','showShelfStatus']){
    await expect(storage.restoreData({...snapshot,books:[],settings:{[key]:'false'}})).rejects.toThrow('书架顶部设置损坏');
  }
  expect(await storage.get('books','a')).toEqual(first);
  expect((await storage.settings()).showShelfStatus).toBe(true);
});
