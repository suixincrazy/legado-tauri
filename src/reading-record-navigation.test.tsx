import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import App from './App';
import {ReadingRecords} from './ReadingRecords';
import {DEFAULT_SETTINGS,newBook,type Book,type ReadingRecord} from './model';
import {readingRecordBook,readingRecordRows} from './reading-records';
import * as storage from './storage';
import {fetchText} from './network';

vi.mock('./network',async original=>({...await original<typeof import('./network')>(),fetchText:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const book=(id:string,author='Harbor',lastRead=1,name='Twin Atlas'):Book=>({...newBook(name,'txt',[{title:'Chapter '+id,content:'Public body '+id}],author),id,lastRead,added:1});
const old=book('older'),recent=book('recent','Harbor',9),other=book('other','Meadow',99);
const record=(id:string,author?:string,bookName='Twin Atlas',bookId='gone'):ReadingRecord=>({id,bookId,bookName,author,seconds:15.25,started:1,chapter:'Saved'});
const records=[record('known','Harbor'),record('off','Away','Off Shelf'),record('unknown')];
const books=[old,recent,other];
const stored=()=>storage.all<ReadingRecord>('records');
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{
  await stored();const db=await openDB('legado-reader');for(const n of db.objectStoreNames)await db.clear(n);db.close();vi.mocked(fetchText).mockReset();
  Object.defineProperty(Range.prototype,'getClientRects',{configurable:true,value:()=>[]});
  Object.defineProperty(Range.prototype,'getBoundingClientRect',{configurable:true,value:()=>new DOMRect()});
  vi.stubGlobal('ResizeObserver',class {observe(){} unobserve(){} disconnect(){}});
  vi.stubGlobal('requestAnimationFrame',(callback:FrameRequestCallback)=>setTimeout(()=>callback(0),0));
  vi.stubGlobal('cancelAnimationFrame',(id:number)=>clearTimeout(id));
  for(const b of books)await storage.saveBook(b);for(const r of records)await storage.put('records',r.id,r);
  await storage.put('settings','reader',{...DEFAULT_SETTINGS,startPage:'my',welcomeShowTime:0,themeMode:'light',readingRecordEnabled:false,readRecordSort:'name',readRecordSimpleLayout:false,pageMode:'scroll'});
});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();vi.unstubAllGlobals();delete (Range.prototype as any).getClientRects;delete (Range.prototype as any).getBoundingClientRect;});

it('selects the most recently read exact title and author without mutating the library',()=>{
  const before=structuredClone(books);expect(readingRecordBook({name:'Twin Atlas',author:'Harbor'},books)).toBe(recent);expect(books).toEqual(before);
});
it('does not guess a book for an unknown, blank or absent author',()=>{
  for(const author of [undefined,'','  ','Absent'])expect(readingRecordBook({name:'Twin Atlas',author},[...books,book('blank','')])).toBeUndefined();
});
it('leaves equal latest timestamps for the user to choose instead of picking an arbitrary copy',()=>{
  expect(readingRecordBook({name:'Twin Atlas',author:'Harbor'},[old,recent,{...recent,id:'tie'}])).toBeUndefined();
  expect(readingRecordBook({name:'Twin Atlas',author:'Harbor'},[old])).toBe(old);
});
it('matches the displayed identity and all three supported book kinds',()=>{
  for(const kind of ['txt','epub','online'] as const){const b={...recent,kind};expect(readingRecordBook({name:'Twin Atlas',author:'Harbor'},[b])).toBe(b);}
  expect(readingRecordBook({name:'Another name',author:'Harbor'},books)).toBeUndefined();
});

async function page(render:React.ReactNode){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  await act(async()=>root.render(render));dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const wait=(check:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await stored();});check();});
  const button=(label:string)=>[...host.querySelectorAll<HTMLButtonElement>('button')].find(n=>n.getAttribute('aria-label')===label||n.textContent===label)!;
  const click=async(label:string)=>act(async()=>button(label).click());
  const fill=async(label:string,value:string)=>act(async()=>{const input=host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});
  const close=async()=>act(async()=>[...host.querySelectorAll<HTMLButtonElement>('[aria-label="关闭"]')].at(-1)!.click());
  return {host,root,wait,button,click,fill,close};
}
async function app(){
  const f=await page(<App/>);await f.wait(()=>expect(f.button('我的')).toBeDefined());await f.click('我的');await f.click('阅读记录记录阅读时长');return f;
}
it.each([true,false])('gives opening and deletion separate buttons and keeps cancellation inert (simple=%s)',async simple=>{
  const open=vi.fn(async()=>{}),remove=vi.fn(async()=>0),save=vi.fn();
  const f=await page(<ReadingRecords removeSelected={async()=>0} editBook={async()=>({matched:0,count:0})} records={records} books={books} prefs={{...DEFAULT_SETTINGS,readRecordSimpleLayout:simple}} open={open} removeBook={remove} clear={async()=>0} save={save} close={()=>{}}/>);
  await f.fill('搜索阅读记录','Harbor');const list=f.host.querySelector<HTMLElement>('.record-list-scroll')!;list.scrollTop=147;
  await f.click('删除《Twin Atlas》 · Harbor的阅读记录');expect(open).not.toHaveBeenCalled();await f.click('取消');expect(remove).not.toHaveBeenCalled();expect(save).not.toHaveBeenCalled();
  await f.click('打开《Twin Atlas》 · Harbor');expect(open).toHaveBeenCalledWith({key:'["Twin Atlas","Harbor"]',name:'Twin Atlas',author:'Harbor'},{key:'["Twin Atlas","Harbor"]',query:'Harbor',scrollTop:147});
});
it('restores search, list offset and keyboard focus on the originating row',async()=>{
  const key=readingRecordRows(records,books).find(r=>r.author==='Harbor')!.key;
  const f=await page(<ReadingRecords removeSelected={async()=>0} editBook={async()=>({matched:0,count:0})} records={records} books={books} prefs={DEFAULT_SETTINGS} returnView={{key,query:'Harbor',scrollTop:93}} open={async()=>{}} removeBook={async()=>0} clear={async()=>0} save={()=>{}} close={()=>{}}/>);
  expect((f.host.querySelector('input') as HTMLInputElement).value).toBe('Harbor');expect(f.host.querySelector('.record-list-scroll')!.scrollTop).toBe(93);expect(document.activeElement).toBe(f.button('打开《Twin Atlas》 · Harbor'));
});
it('reports lookup failure without leaving the list and guards duplicate row activation',async()=>{
  let resume!:()=>void,fail=true;const gate=new Promise<void>(r=>resume=r),open=vi.fn(async()=>{if(fail)throw Error('Public lookup failed');await gate;});
  const f=await page(<ReadingRecords removeSelected={async()=>0} editBook={async()=>({matched:0,count:0})} records={records} books={books} prefs={DEFAULT_SETTINGS} open={open} removeBook={async()=>0} clear={async()=>0} save={()=>{}} close={()=>{}}/>);
  await f.click('打开《Twin Atlas》 · Harbor');await f.wait(()=>expect(f.host.textContent).toContain('打开失败：Public lookup failed'));
  fail=false;const b=f.button('打开《Twin Atlas》 · Harbor');await act(async()=>{b.click();b.click();});expect(open).toHaveBeenCalledTimes(2);expect(f.button('删除《Twin Atlas》 · Harbor的阅读记录').disabled).toBe(true);await act(async()=>resume());
});
it('prefills off-shelf search without a request or history write, then restores the list',async()=>{
  const f=await app();await f.fill('搜索阅读记录','Off');const list=f.host.querySelector('.record-list-scroll')!;list.scrollTop=100;
  const before=JSON.parse(await storage.backup());await f.click('打开《Off Shelf》 · Away');await f.wait(()=>expect(f.host.querySelector<HTMLInputElement>('[aria-label="书名或作者"]')?.value).toBe('Off Shelf'));
  expect(fetchText).not.toHaveBeenCalled();expect(await storage.preference('searchHistory',[])).toEqual([]);await f.close();
  expect(f.host.querySelector<HTMLInputElement>('[aria-label="搜索阅读记录"]')?.value).toBe('Off');expect(f.host.querySelector('.record-list-scroll')!.scrollTop).toBe(100);
  await f.close();await f.click('书架');await f.click('搜索书籍');expect(f.host.querySelector<HTMLInputElement>('[aria-label="书名或作者"]')?.value).toBe('');
  const after=JSON.parse(await storage.backup());for(const k of Object.keys(before).filter(k=>k!=='created'))expect(after[k],k).toEqual(before[k]);
});
it('rechecks current books at activation, so a removed match goes to search without resurrection',async()=>{
  const f=await app();await storage.remove('books',old.id);await storage.remove('books',recent.id);await f.click('打开《Twin Atlas》 · Harbor');
  await f.wait(()=>expect(f.host.querySelector<HTMLInputElement>('[aria-label="书名或作者"]')?.value).toBe('Twin Atlas'));expect(await storage.all('books')).toEqual([other]);expect(await stored()).toEqual(records);expect(f.host.querySelector('.reader')).toBeNull();
});
it('does not use a same-title book for an unknown record or tied latest copy',async()=>{
  const f=await app();await f.click('打开《Twin Atlas》 · 未知作者');await f.wait(()=>expect(f.host.querySelector<HTMLInputElement>('[aria-label="书名或作者"]')?.value).toBe('Twin Atlas'));await f.close();
  await storage.saveBook({...recent,id:'tied'});await f.click('打开《Twin Atlas》 · Harbor');await f.wait(()=>expect(f.host.querySelector<HTMLInputElement>('[aria-label="书名或作者"]')?.value).toBe('Twin Atlas'));expect(f.host.querySelector('.reader')).toBeNull();expect(fetchText).not.toHaveBeenCalled();
});
it('opens the current matching text reader and returns via native back without writing records when disabled',async()=>{
  const f=await app();await f.fill('搜索阅读记录','Harbor');const before=await stored();await f.click('打开《Twin Atlas》 · Harbor');
  await f.wait(()=>expect(f.host.querySelector('.reader')?.textContent).toContain('Public body recent'));expect(f.host.querySelector('.reader')?.textContent).not.toContain('Public body other');expect(f.button('返回阅读记录')).toBeDefined();
  await act(async()=>window.dispatchEvent(new Event('legado-back',{cancelable:true})));await f.wait(()=>expect(f.host.querySelector('[aria-label="阅读记录"]')).not.toBeNull());
  expect(f.host.querySelector<HTMLInputElement>('[aria-label="搜索阅读记录"]')?.value).toBe('Harbor');expect(await stored()).toEqual(before);
});
it('returns from a ranking search to its overview, then preserves the underlying query and multi-selection',async()=>{
  const f=await app();await f.fill('搜索阅读记录','Harbor');await f.click('阅读记录菜单');await f.click('多选记录');
  await f.click('选择《Twin Atlas》 · Harbor');const list=f.host.querySelector<HTMLElement>('.record-list-scroll')!;list.scrollTop=123;
  await f.click('阅读统计概览');await f.click('总');
  const rank=[...f.host.querySelectorAll<HTMLButtonElement>('[data-ranking-key]')].find(b=>b.textContent?.includes('Off Shelf'))!;
  const overview=f.host.querySelector<HTMLElement>('.reading-period-body')!;overview.scrollTop=321;const label=rank.getAttribute('aria-label')!;
  const before=JSON.parse(await storage.backup());await f.click(label);await f.wait(()=>expect(f.host.querySelector<HTMLInputElement>('[aria-label="书名或作者"]')?.value).toBe('Off Shelf'));
  expect(fetchText).not.toHaveBeenCalled();await f.close();await f.wait(()=>expect(f.host.querySelector('.reading-period-nav h3')?.textContent).toBe('全部时间'));
  expect(f.host.querySelector('.reading-period-body')!.scrollTop).toBe(321);expect(document.activeElement?.getAttribute('aria-label')).toBe(label);
  await f.close();expect(f.host.querySelector<HTMLInputElement>('[aria-label="搜索阅读记录"]')?.value).toBe('Harbor');
  expect(f.host.querySelector('.record-list-scroll')!.scrollTop).toBe(123);expect(f.host.querySelector('[data-record-key][aria-checked=true]')).not.toBeNull();
  expect(document.activeElement).toBe(f.button('阅读统计概览'));
  const after=JSON.parse(await storage.backup());for(const k of Object.keys(before).filter(k=>k!=='created'))expect(after[k],k).toEqual(before[k]);
});
it('opens the newest matching text copy from the ranking and restores the active overview through native Back',async()=>{
  const f=await app();await f.click('阅读统计概览');await f.click('总');
  const row=[...f.host.querySelectorAll<HTMLButtonElement>('[data-ranking-key]')].find(b=>b.getAttribute('aria-label')?.includes('Twin Atlas，Harbor'))!;
  const before=await stored();await f.click(row.getAttribute('aria-label')!);
  await f.wait(()=>expect(f.host.querySelector('.reader')?.textContent).toContain('Public body recent'));
  await act(async()=>window.dispatchEvent(new Event('legado-back',{cancelable:true})));
  await f.wait(()=>expect(f.host.querySelector('.reading-period-nav h3')?.textContent).toBe('全部时间'));
  expect(document.activeElement?.getAttribute('aria-label')).toContain('Twin Atlas，Harbor');expect(await stored()).toEqual(before);
});
