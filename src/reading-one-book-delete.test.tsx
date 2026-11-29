import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {ReadingRecords} from './ReadingRecords';
import {DEFAULT_SETTINGS,newBook,type ReadingRecord} from './model';
import {readingRecordRows} from './reading-records';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import * as storage from './storage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const book={...newBook('Twin Atlas','txt',[{title:'One',content:'Public text'}],'Harbor'),id:'shelf',offset:.25,bookmarks:[{chapter:0,offset:.5,title:'Mark',created:1}]};
const rec=(id:string,bookId:string,author:string|undefined,seconds:number,bookName='Twin Atlas'):ReadingRecord=>({id,bookId,author,bookName,started:100,seconds,chapter:'Public chapter'});
const rows=[rec('a','shelf',undefined,10.5),rec('b','detached','Harbor',17.25),rec('c','other','Meadow',6.5),rec('d','river','Field',5,'River')];
const stored=()=>storage.all<ReadingRecord>('records'),put=(r:ReadingRecord)=>storage.put('records',r.id,r);
const key=(author:string)=>readingRecordRows(rows,[book]).find(r=>r.author===author)!.key;
const zip=async()=>readBackupArchive(await createBackupArchive(defaultContent));
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await stored();const db=await openDB('legado-reader');for(const n of db.objectStoreNames)await db.clear(n);db.close();await storage.saveBook(book);for(const row of rows)await put(row);});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();});

it('deletes the displayed group across raw book IDs and preserves all other archive fields',async()=>{
  await storage.put('settings','reader',{...DEFAULT_SETTINGS,readingRecordEnabled:false,readRecordSort:'name'});
  const before=await zip(),result=await storage.deleteBookReadingRecords(key('Harbor'));
  expect(result.count).toBe(2);expect(result.records).toEqual(rows.slice(2));expect(result.books).toEqual([book]);
  const after=await zip();expect(after.records).toEqual(before.records.filter((r:ReadingRecord)=>!['a','b'].includes(r.id)));
  for(const k of Object.keys(before).filter(k=>!['created','records'].includes(k)))expect(after[k],k).toEqual(before[k]);
  await storage.restore(JSON.stringify(before));const restored=await zip();for(const k of Object.keys(before).filter(k=>k!=='created'))expect(restored[k],k).toEqual(before[k]);
});
it('rechecks latest sessions and author resolution when confirming, skips moved records and includes new matches',async()=>{
  const selected=key('Harbor');await storage.saveBook({...book,author:'Moved'});await put({...rows[1],author:'Other'});await put(rec('new','other-id','Harbor',2));await put(rec('unrelated','another','Delta',4));
  const result=await storage.deleteBookReadingRecords(selected);expect(result.count).toBe(1);expect(result.records.map(r=>r.id)).toEqual(['a','b','c','d','unrelated']);expect(result.books[0].author).toBe('Moved');expect(await stored()).toEqual(result.records);
});
it('keeps unknown-author groups with the same label distinct, including blank known authors',async()=>{
  const extra=[rec('u1','gone',undefined,3),rec('u2','gone',undefined,4),rec('u3','else',undefined,5),rec('u4','',undefined,6),rec('blank','', '',7)];for(const r of extra)await put(r);
  const group=readingRecordRows(extra,[]).find(r=>r.seconds===7&&r.author===undefined)!;
  expect((await storage.deleteBookReadingRecords(group.key)).count).toBe(2);expect((await stored()).map(r=>r.id)).toEqual(['a','b','blank','c','d','u3','u4']);
});
it('does not delete anything when the selected group is already gone',async()=>{
  const selected=key('Harbor');await storage.deleteBookReadingRecords(selected);
  const del=vi.spyOn(IDBCursor.prototype,'delete');const result=await storage.deleteBookReadingRecords(selected);expect(result.count).toBe(0);expect(del).not.toHaveBeenCalled();expect(result.records).toEqual(rows.slice(2));
});
it('rolls back earlier cursor deletes if a later delete aborts the transaction',async()=>{
  const initial=await stored(),original=IDBCursor.prototype.delete;let calls=0;
  vi.spyOn(IDBCursor.prototype,'delete').mockImplementation(function(this:IDBCursor){const request=original.call(this);if(++calls===2)(this.source as IDBObjectStore).transaction.abort();return request;});
  await expect(storage.deleteBookReadingRecords(key('Harbor'))).rejects.toThrow();expect(calls).toBe(2);expect(await stored()).toEqual(initial);
});

async function view(simple:boolean,operation=storage.deleteBookReadingRecords){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),remove=vi.fn(operation),save=vi.fn(),clear=vi.fn(async()=>0);
  function Host(){const [records,setRecords]=useState(rows);return <ReadingRecords removeSelected={async()=>0} editBook={async()=>({matched:0,count:0})} open={async()=>{}} books={[book]} records={records} prefs={{...DEFAULT_SETTINGS,readRecordSort:'duration',readRecordSimpleLayout:simple}} clear={clear} save={save} close={()=>{}} removeBook={async k=>{const r=await remove(k);setRecords(r.records);return r.count;}}/>;}
  await act(async()=>root.render(<Host/>));dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const button=(label:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.getAttribute('aria-label')===label||b.textContent===label)!;
  const click=(label:string)=>act(async()=>button(label).click());
  const input=()=>host.querySelector('input')!;
  const search=async(value:string)=>act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input(),value);input().dispatchEvent(new Event('input',{bubbles:true}));});
  const ask=()=>click('删除《Twin Atlas》 · Harbor的阅读记录');
  const wait=(text:string)=>vi.waitFor(async()=>{await act(async()=>{await stored();});expect(host.textContent).toContain(text);});
  return {host,button,click,input,search,ask,wait,remove,clear,save};
}
it.each([true,false])('names the exact row and cancels without changing search, preferences or records (simple=%s)',async simple=>{
  const v=await view(simple);await v.search('Twin');await v.ask();const dialog=v.host.querySelector('[aria-label="删除本书阅读记录"]')!;
  expect(dialog.textContent).toContain('《Twin Atlas》 · Harbor');expect(dialog.textContent).toContain('确认时仍属于这本书');await v.click('取消');
  expect(v.input().value).toBe('Twin');expect(v.host.querySelectorAll('article')).toHaveLength(2);expect(v.remove).not.toHaveBeenCalled();expect(v.save).not.toHaveBeenCalled();expect(await stored()).toEqual(rows);
});
it('preserves a search after deletion, updates the global time and covers, and still shows the other author',async()=>{
  const v=await view(false);await v.search('Harbor');await v.ask();await v.click('确认删除本书记录');await v.wait('已删除《Twin Atlas》的 2 段阅读记录');
  expect(v.input().value).toBe('Harbor');expect(v.host.textContent).toContain('当前 0 / 2 本');expect(v.host.textContent).toContain('总阅读时长 11 秒');expect(v.host.querySelectorAll('.record-cover-stack [role=img]')).toHaveLength(2);
  await v.search('Twin');expect(v.host.querySelector('article')?.textContent).toContain('Meadow');expect(v.clear).not.toHaveBeenCalled();expect(v.save).not.toHaveBeenCalled();
});
it('allows retry after failure and blocks duplicate submissions and dismissal during a pending delete',async()=>{
  let resume!:()=>void,attempt=0;const gate=new Promise<void>(resolve=>resume=resolve);
  const v=await view(true,async k=>{if(++attempt===1)throw Error('Public write failure');await gate;return storage.deleteBookReadingRecords(k);});
  await v.ask();await v.click('确认删除本书记录');await v.wait('删除失败：Public write failure');expect(await stored()).toEqual(rows);
  const confirm=v.button('确认删除本书记录');await act(async()=>{confirm.click();confirm.click();document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});
  expect(v.remove).toHaveBeenCalledTimes(2);expect(v.button('取消').disabled).toBe(true);expect(v.host.querySelectorAll('[role=dialog]')).toHaveLength(2);await act(async()=>resume());await v.wait('已删除《Twin Atlas》的 2 段阅读记录');
});
it('refreshes a stale list and gives an accurate result when the book no longer has sessions',async()=>{
  const v=await view(false);await v.ask();await storage.deleteBookReadingRecords(key('Harbor'));await v.click('确认删除本书记录');await v.wait('这本书已没有阅读记录');
  expect(v.host.textContent).toContain('当前 2 / 2 本');expect(v.host.querySelectorAll('article')).toHaveLength(2);
});
