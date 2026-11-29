import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {newBook,DEFAULT_SETTINGS,type Book,type ReadingRecord} from './model';
import {BookDetails} from './BookDetails';
import {trackReaderTime} from './reader-time';
import {updatedBook} from './book-update';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const book:Book={...newBook('Twin Atlas','txt',[{title:'First',content:'Public first'},{title:'Second',content:'Public second'}],'Harbor'),id:'a',lastRead:1};
const other:Book={...book,id:'b',kind:'epub',lastRead:2};
const original:ReadingRecord={id:'old',bookId:book.id,bookName:book.name,author:book.author,chapter:'First',started:1,seconds:12.5,display:{name:'Edited title',author:'Display author'}};
const records=()=>storage.all<ReadingRecord>('records');
const backup=async()=>readBackupArchive(await createBackupArchive());
let cleanup:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await records();const db=await openDB('legado-reader');for(const n of db.objectStoreNames)await db.clear(n);db.close();await storage.saveBook(book);await storage.saveBook(other);await storage.put('records',original.id,original);});
afterEach(async()=>{await cleanup?.();cleanup=undefined;vi.restoreAllMocks();vi.useRealTimers();});

it('changes one current shelf copy atomically and preserves newer progress and other archive collections',async()=>{
  await storage.saveBook({...book,chapter:1,offset:.8,note:'Newer note'});const before=await backup();
  const saved=await storage.setBookReadingRecord(book.id,false);expect(saved).toMatchObject({chapter:1,offset:.8,note:'Newer note',readingRecordEnabled:false});
  const after=await backup();expect(after.books).toEqual(before.books.map((b:Book)=>b.id===book.id?{...b,readingRecordEnabled:false}:b));
  for(const k of Object.keys(before).filter(k=>!['created','books'].includes(k)))expect(after[k],k).toEqual(before[k]);
  const reopened=await openDB('legado-reader');expect(await reopened.get('books',book.id)).toEqual(saved);reopened.close();
});
it('avoids a second write for the same state and never resurrects a removed book',async()=>{
  await storage.setBookReadingRecord(book.id,false);const put=vi.spyOn(IDBObjectStore.prototype,'put');
  await storage.setBookReadingRecord(book.id,false);expect(put).not.toHaveBeenCalled();
  await storage.remove('books',book.id);await expect(storage.setBookReadingRecord(book.id,true)).rejects.toThrow('不在书架');expect(await storage.all('books')).toEqual([other]);
});
it('does not persist a changed flag when the transaction aborts',async()=>{
  const before=await backup(),put=IDBObjectStore.prototype.put;
  const spy=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,...args:Parameters<IDBObjectStore['put']>){const req=put.apply(this,args);if(this.name==='books')this.transaction.abort();return req;});
  await expect(storage.setBookReadingRecord(book.id,false)).rejects.toThrow();spy.mockRestore();const after=await backup();expect(after.books).toEqual(before.books);expect(after.records).toEqual(before.records);
});
it.each([[true,true,5],[true,false,0],[false,true,0],[false,false,0]])('combines global=%s and per-book=%s while progress continues', (global,local,seconds)=>{
  vi.useFakeTimers();vi.spyOn(document,'hidden','get').mockReturnValue(false);const write=vi.fn(),progress=vi.fn();
  const stop=trackReaderTime({...book,readingRecordEnabled:local as boolean},'First',global as boolean,write,progress);vi.advanceTimersByTime(5200);stop();
  expect(write.mock.lastCall?.[0].seconds??0).toBe(seconds);expect(progress).toHaveBeenCalledTimes(1);
});
it('defaults to recording, keeps a disabled same-title copy separate and does not backfill when re-enabled',()=>{
  vi.useFakeTimers();vi.spyOn(document,'hidden','get').mockReturnValue(false);
  const write=vi.fn(),progress=vi.fn(),begin=(b:Book)=>trackReaderTime(b,'First',true,write,progress);
  let stop=begin({...book,readingRecordEnabled:false});vi.advanceTimersByTime(30000);stop();expect(write).not.toHaveBeenCalled();
  stop=begin(other);vi.advanceTimersByTime(2400);stop();const first=write.mock.lastCall![0];expect(first).toMatchObject({bookId:other.id,seconds:2});
  stop=begin({...book,readingRecordEnabled:true});vi.advanceTimersByTime(3200);stop();expect(write.mock.lastCall![0]).toMatchObject({bookId:book.id,seconds:3});expect(first.seconds).toBe(2);
});
it('restores the explicit state from its own ZIP while absent flags retain each local choice',async()=>{
  await storage.setBookReadingRecord(book.id,false);await storage.setBookReadingRecord(other.id,true);
  const before=await backup();await storage.setBookReadingRecord(book.id,true);await storage.restore(JSON.stringify(before));const restored=await backup();
  for(const k of Object.keys(before).filter(k=>k!=='created'))expect(restored[k],k).toEqual(before[k]);
  const missing=structuredClone(before);for(const b of missing.books)delete b.readingRecordEnabled;await storage.restore(JSON.stringify(missing));
  expect((await storage.all<Book>('books')).map(b=>b.readingRecordEnabled)).toEqual([false,true]);expect(await records()).toEqual([original]);
});
it('restores a book flag when history is excluded and rejects invalid flags before writing any data',async()=>{
  await storage.setBookReadingRecord(book.id,false);const noHistory=await readBackupArchive(await createBackupArchive({...defaultContent,history:false}));
  await storage.setBookReadingRecord(book.id,true);await storage.restore(JSON.stringify(noHistory));expect((await storage.all<Book>('books'))[0].readingRecordEnabled).toBe(false);expect(await records()).toEqual([original]);
  for(const invalid of [null,0,'false']){const raw=await backup();raw.books[0].readingRecordEnabled=invalid;raw.records[0].seconds=999;await expect(storage.restore(JSON.stringify(raw))).rejects.toThrow('单书阅读记录开关');expect(await records()).toEqual([original]);}
});
it('preserves the choice across a catalog refresh or source change',()=>{
  expect(updatedBook({...book,readingRecordEnabled:false},{...other,readingRecordEnabled:true}).readingRecordEnabled).toBe(false);
  expect(updatedBook({...book,readingRecordEnabled:true},{...other,readingRecordEnabled:false}).readingRecordEnabled).toBe(true);
});

async function view(inShelf=true,initial=book,write=storage.setBookReadingRecord){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),notify=vi.fn(),save=vi.fn(),set=vi.fn(write);
  function Host(){const [value,setValue]=useState(initial);return <BookDetails records={[]} prefs={DEFAULT_SETTINGS} book={value} inShelf={inShelf} sources={[]} groups={[]} close={()=>{}} save={save} setRecording={async on=>setValue(await set(value.id,on))} open={()=>{}} add={()=>{}} remove={()=>{}} cache={()=>{}} login={()=>{}} notify={notify}/>;}
  await act(async()=>root.render(<Host/>));cleanup=async()=>{await act(async()=>root.unmount());host.remove();};
  const menu=()=>host.querySelector<HTMLButtonElement>('[aria-label="书籍详情菜单"]')!;
  await act(async()=>menu().click());const toggle=()=>host.querySelector<HTMLInputElement>('[aria-label="记录本书阅读时长"]')!;
  const click=()=>act(async()=>toggle().click());
  const wait=(check:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await records();});check();});
  return {host,notify,save,set,toggle,click,wait};
}
it('offers the state only for an existing shelf book, never an unshelved preview',async()=>{
  const v=await view(false);expect(v.toggle()).toBeNull();expect(v.set).not.toHaveBeenCalled();
});
it('defaults checked and shows each successful persisted state without rewriting the whole book',async()=>{
  const v=await view();expect(v.toggle().checked).toBe(true);await v.click();await v.wait(()=>expect(v.toggle().checked).toBe(false));expect(v.set).toHaveBeenLastCalledWith(book.id,false);expect(v.notify).toHaveBeenLastCalledWith('已关闭本书阅读记录');
  await v.click();await v.wait(()=>expect(v.toggle().checked).toBe(true));expect(v.set).toHaveBeenLastCalledWith(book.id,true);expect(v.save).not.toHaveBeenCalled();expect(await records()).toEqual([original]);
});
it('keeps the old checkbox on failure and guards duplicate clicks until retry completes',async()=>{
  let resume!:()=>void,fail=true;const gate=new Promise<void>(r=>resume=r);
  const v=await view(true,book,async(id,on)=>{if(fail)throw Error('Public save failure');await gate;return storage.setBookReadingRecord(id,on);});
  await v.click();await v.wait(()=>expect(v.notify).toHaveBeenCalledWith('Error: Public save failure'));expect(v.toggle().checked).toBe(true);fail=false;
  await act(async()=>{v.toggle().click();v.toggle().click();});expect(v.set).toHaveBeenCalledTimes(2);expect(v.toggle().disabled).toBe(true);await act(async()=>resume());await v.wait(()=>expect(v.toggle().checked).toBe(false));
});
