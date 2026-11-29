import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {ReadingRecords} from './ReadingRecords';
import {DEFAULT_SETTINGS,newBook,type ReadingRecord,type Settings} from './model';
import {startReadingRecord} from './reading-records';
import * as storage from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const rec=(id:string,name:string,author:string,seconds:number):ReadingRecord=>({id,bookId:id,bookName:name,author,chapter:'Public chapter',seconds,started:100});
const records=[rec('a','Atlas','Author A',20),rec('a2','Atlas','Author A',100),rec('b','Shared','Author B',90),rec('c','Shared','Author A',90)];
const prefs:Settings={...DEFAULT_SETTINGS,readRecordSort:'name',readRecordSimpleLayout:false};
const stored=()=>storage.all<ReadingRecord>('records');
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await stored();const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();for(const row of records)await storage.put('records',row.id,row);});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();});

it('clears every raw session in one transaction and returns the latest count',async()=>{
  await storage.put('records','new',rec('new','Added later','Author C',2));
  expect(await storage.clearReadingRecords()).toBe(5);expect(await stored()).toEqual([]);
  const reopened=await openDB('legado-reader');expect(await reopened.getAll('records')).toEqual([]);reopened.close();
});
it('performs no clear request for an already empty collection',async()=>{
  await storage.clearReadingRecords();const writes=vi.spyOn(IDBObjectStore.prototype,'clear');
  expect(await storage.clearReadingRecords()).toBe(0);expect(writes).not.toHaveBeenCalled();
});
it('rolls back an aborted clear without removing any sessions',async()=>{
  const before=await stored(),original=IDBObjectStore.prototype.clear;
  const spy=vi.spyOn(IDBObjectStore.prototype,'clear').mockImplementation(function(this:IDBObjectStore){const request=original.call(this);if(this.name==='records')this.transaction.abort();return request;});
  await expect(storage.clearReadingRecords()).rejects.toThrow();spy.mockRestore();expect(await stored()).toEqual(before);
});
it('preserves every other collection and restores cleared records from its own ZIP',async()=>{
  const book=newBook('Public book','txt',[{title:'One',content:'Preserved public body'}]);book.chapter=0;book.offset=0.7;book.bookmarks=[{chapter:0,offset:0.3,title:'Public bookmark',created:1}];await storage.saveBook(book);
  await storage.put('settings','reader',prefs);await storage.put('sources','https://source.example.test',{bookSourceUrl:'https://source.example.test',bookSourceName:'Public source'});
  await storage.put('feeds','public',{id:'public',url:'https://feed.example.test',name:'Public feed'});
  const article={sourceUrl:'https://feed.example.test',sourceName:'Public feed',url:'https://article.example.test',title:'Public article',content:'Saved public body'};await storage.saveRssFavorite(article);await storage.recordRssRead(article);
  const before=await readBackupArchive(await createBackupArchive(defaultContent));await storage.clearReadingRecords();const after=await readBackupArchive(await createBackupArchive(defaultContent));
  expect(after.records).toEqual([]);for(const key of Object.keys(before).filter(k=>!['created','records'].includes(k)))expect(after[key],key).toEqual(before[key]);
  await storage.restore(JSON.stringify(before));const restored=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(before).filter(k=>k!=='created'))expect(restored[key],key).toEqual(before[key]);
});
it('accepts a fresh reading session after clearing without resurrecting old records',async()=>{
  await storage.clearReadingRecords();const book=newBook('Public fresh read','txt',[{title:'One',content:'New reading'}]),row={...startReadingRecord(book,'One'),seconds:5};
  await storage.put('records',row.id,row);expect(await stored()).toEqual([row]);
});

async function view(initial=records,operation=storage.clearReadingRecords){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),clear=vi.fn(operation),close=vi.fn(),save=vi.fn();
  function Host(){const [rows,setRows]=useState(initial);return <ReadingRecords removeSelected={async()=>0} editBook={async()=>({matched:0,count:0})} open={async()=>{}} removeBook={async()=>0} records={rows} books={[]} prefs={prefs} save={save} clear={async()=>{const count=await clear();setRows([]);return count;}} close={close}/>;}
  await act(async()=>root.render(<Host/>));dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const element=(label:string)=>[...host.querySelectorAll<HTMLButtonElement>('button')].find(n=>n.textContent===label||n.getAttribute('aria-label')===label)!;
  const click=async(label:string)=>act(async()=>element(label).click());
  const input=()=>host.querySelector<HTMLInputElement>('[aria-label="搜索阅读记录"]')!;
  const search=async(value:string)=>act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input(),value);input().dispatchEvent(new Event('input',{bubbles:true}));});
  const ask=async()=>{await click('阅读记录菜单');await click('清除全部阅读记录');};
  const wait=async(check:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await stored();});check();});
  return {host,clear,close,save,element,click,input,search,ask,wait};
}
it('disables the empty-library action and does not open confirmation',async()=>{
  const f=await view([]);await f.click('阅读记录菜单');expect(f.element('清除全部阅读记录').disabled).toBe(true);await f.click('清除全部阅读记录');expect(f.element('确认清除全部记录')).toBeUndefined();expect(f.clear).not.toHaveBeenCalled();
});
it('states the all-record scope under search and cancels with query and data intact',async()=>{
  const f=await view();await f.search('Atlas');await f.ask();expect(f.host.textContent).toContain('3 本书、4 段阅读记录');expect(f.host.textContent).toContain('包含搜索未显示的记录和确认前新增的记录');
  await f.click('取消');expect(f.input().value).toBe('Atlas');expect(f.host.querySelectorAll('article')).toHaveLength(1);expect(f.clear).not.toHaveBeenCalled();expect(await stored()).toEqual(records);
});
it('clears all records even with no search matches and resets the list and summary',async()=>{
  const f=await view();await f.search('missing');await f.ask();await f.click('确认清除全部记录');await f.wait(()=>expect(f.host.textContent).toContain('已清除 4 段阅读记录'));
  expect(await stored()).toEqual([]);expect(f.input().value).toBe('');expect(f.host.textContent).toContain('当前 0 / 0 本');expect(f.host.textContent).toContain('总阅读时长 0 秒');expect(f.host.textContent).toContain('还没有阅读记录');expect(f.host.querySelectorAll('article')).toHaveLength(0);expect(f.save).not.toHaveBeenCalled();
});
it('includes newly committed sessions at confirmation and reports the actual count',async()=>{
  const f=await view();await f.ask();await storage.put('records','later',rec('later','Later','Author C',4));await f.click('确认清除全部记录');await f.wait(()=>expect(f.host.textContent).toContain('已清除 5 段阅读记录'));expect(await stored()).toEqual([]);
});
it('reports an already emptied collection without issuing another clear request',async()=>{
  const f=await view();await f.ask();await storage.clearReadingRecords();const writes=vi.spyOn(IDBObjectStore.prototype,'clear');await f.click('确认清除全部记录');await f.wait(()=>expect(f.host.textContent).toContain('当前没有阅读记录，无需清除'));expect(writes).not.toHaveBeenCalled();expect(f.host.querySelectorAll('article')).toHaveLength(0);
});
it('keeps failed confirmation and search for retry without claiming success',async()=>{
  let fail=true;const f=await view(records,async()=>{if(fail)throw Error('Public write failure');return storage.clearReadingRecords();});await f.search('Atlas');await f.ask();await f.click('确认清除全部记录');await f.wait(()=>expect(f.host.textContent).toContain('清除失败：Public write failure'));
  expect(f.host.textContent).not.toContain('已清除');expect(await stored()).toEqual(records);expect(f.input().value).toBe('Atlas');expect(f.element('确认清除全部记录')).toBeDefined();fail=false;await f.click('确认清除全部记录');await f.wait(()=>expect(f.host.textContent).toContain('已清除 4 段阅读记录'));
});
it('guards duplicate confirmation and closing while the clear is pending',async()=>{
  let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});const f=await view(records,async()=>{await gate;return storage.clearReadingRecords();});await f.ask();const confirm=f.element('确认清除全部记录');await act(async()=>{confirm.click();confirm.click();});
  expect(f.clear).toHaveBeenCalledTimes(1);expect(f.element('取消').disabled).toBe(true);await act(async()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});expect(f.host.querySelectorAll('[role=dialog]')).toHaveLength(2);expect(f.close).not.toHaveBeenCalled();await act(async()=>release());await f.wait(()=>expect(f.host.textContent).toContain('已清除 4 段阅读记录'));
});
