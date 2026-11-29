import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {ReadingRecords} from './ReadingRecords';
import {readingRecordGroup} from './reading-records';
import {DEFAULT_SETTINGS,newBook,type ReadingRecord} from './model';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import * as storage from './storage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const book={...newBook('Twin Atlas','txt',[{title:'One',content:'Public chapter'}],'Harbor'),id:'shelf',readingRecordEnabled:false,offset:.3,bookmarks:[{chapter:0,offset:.2,title:'Mark',created:1}]};
const row=(id:string,name:string,author?:string):ReadingRecord=>({id,bookId:'off-'+id,bookName:name,author,chapter:'One',seconds:4.5,started:100});
const original=[{...row('a','Twin Atlas','Harbor'),bookId:'shelf'},row('b','Twin Atlas','Meadow'),{...row('c','Alias','Old'),display:{name:'Twin Atlas',author:'Harbor'}},row('d','Away','Field'),row('u','Twin Atlas'),row('v','Twin Atlas')];
const group=(r:ReadingRecord)=>readingRecordGroup(r,[book]).key,stored=()=>storage.all<ReadingRecord>('records'),put=(r:ReadingRecord)=>storage.put('records',r.id,r);
const zip=async()=>readBackupArchive(await createBackupArchive());
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await stored();const db=await openDB('legado-reader');for(const n of db.objectStoreNames)await db.clear(n);db.close();await storage.saveBook(book);for(const r of original)await put(r);});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();});

it('deletes the union of current display groups once, without merging distinct unknown author identities',async()=>{
  const keys=[group(original[0]),group(original[4])],before=await zip(),result=await storage.deleteSelectedReadingRecords([...keys,keys[0]]);
  expect(result.count).toBe(3);expect(result.records.map(r=>r.id)).toEqual(['b','d','v']);expect(result.books).toEqual([book]);
  const after=await zip();for(const k of Object.keys(before).filter(k=>!['created','records'].includes(k)))expect(after[k],k).toEqual(before[k]);
  expect(after.records).toEqual(before.records.filter((r:ReadingRecord)=>['b','d','v'].includes(r.id)));
  await storage.restore(JSON.stringify(before));const restored=await zip();for(const k of Object.keys(before).filter(k=>k!=='created'))expect(restored[k],k).toEqual(before[k]);
});
it('reads the latest membership: includes new matches but preserves records reassigned out of the selected groups',async()=>{
  const keys=[group(original[0]),group(original[3])];await put({...original[0],display:{name:'Moved',author:'Harbor'}});await put(row('later','Away','Field'));await put(row('keep','Away','Else'));
  const r=await storage.deleteSelectedReadingRecords(keys);expect(r.count).toBe(3);expect(r.records.map(x=>x.id)).toEqual(['a','b','keep','u','v']);expect(r.records[0].display?.name).toBe('Moved');
});
it('rolls back earlier groups if a later cursor delete fails',async()=>{
  const snapshot=await stored(),del=IDBCursor.prototype.delete;let n=0;vi.spyOn(IDBCursor.prototype,'delete').mockImplementation(function(this:IDBCursor){if(++n===3)throw Error('Public failure');return del.call(this);});
  await expect(storage.deleteSelectedReadingRecords([group(original[0]),group(original[1])])).rejects.toThrow('Public failure');expect(n).toBe(3);expect(await stored()).toEqual(snapshot);
});
it('does not issue any deletes when every requested group is gone or the scope is empty',async()=>{
  const del=vi.spyOn(IDBCursor.prototype,'delete');for(const keys of [[],['old','old']])expect((await storage.deleteSelectedReadingRecords(keys)).count).toBe(0);
  expect(del).not.toHaveBeenCalled();expect(await stored()).toEqual(original);
});

async function screen(simple=false,remove=storage.deleteSelectedReadingRecords){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),open=vi.fn(async()=>{}),close=vi.fn(),onRemove=vi.fn(remove),single=vi.fn(async()=>0),clear=vi.fn(async()=>0);
  function Host(){const [data,setData]=useState(original);return <ReadingRecords books={[book]} records={data} prefs={{...DEFAULT_SETTINGS,readRecordSimpleLayout:simple,readRecordSort:'name'}} removeSelected={async keys=>{const result=await onRemove(keys);setData(result.records);return result.count;}} open={open} clear={clear} removeBook={single} editBook={async()=>({matched:0,count:0})} close={close} save={()=>{}}/>;}
  await act(async()=>root.render(<Host/>));dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const btn=(label:string)=>[...host.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label)!;
  const click=(label:string)=>act(async()=>btn(label).click());
  const input=()=>host.querySelector<HTMLInputElement>('[aria-label="搜索阅读记录"]')!;
  const search=(value:string)=>act(async()=>{const el=input();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));});
  const esc=()=>act(async()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});
  const enter=async()=>{await click('阅读记录菜单');await click('多选记录');};
  const wait=(text:string)=>vi.waitFor(async()=>{await act(async()=>{await stored();});expect(host.textContent).toContain(text);});
  return {host,btn,click,search,esc,enter,wait,onRemove,open,close,single,clear,input};
}
const away='选择《Away》 · Field',harbor='选择《Twin Atlas》 · Harbor',confirm='确认删除所选记录';
it.each([true,false])('selects only filtered rows, preserves hidden choices and reviews them explicitly (simple=%s)',async simple=>{
  const v=await screen(simple);await v.enter();expect(v.btn('删除所选').disabled).toBe(true);await v.click(away);await v.search('Harbor');await v.click('全选当前');
  expect(v.host.textContent).toContain('已选 2 本，其中 1 本不在当前结果');await v.click('反选当前');expect(v.btn(harbor).getAttribute('aria-checked')).toBe('false');expect(v.host.textContent).toContain('已选 1 本，其中 1 本不在当前结果');
  await v.click('全选当前');await v.click('删除所选');const dialog=v.host.querySelector('[aria-label="删除所选阅读记录"]')!;expect(dialog.querySelectorAll('li')).toHaveLength(2);expect(dialog.textContent).toContain('Away');expect(dialog.textContent).toContain('Harbor');
  await v.click('取消');expect(v.onRemove).not.toHaveBeenCalled();expect(v.input().value).toBe('Harbor');expect(v.btn(harbor).getAttribute('aria-checked')).toBe('true');expect(v.open).not.toHaveBeenCalled();expect(v.single).not.toHaveBeenCalled();expect(v.clear).not.toHaveBeenCalled();
});
it('backs out of confirmation and then selection without navigation or writes',async()=>{
  const v=await screen();await v.enter();await v.click(harbor);await v.click('删除所选');await v.esc();expect(v.btn(harbor).getAttribute('aria-checked')).toBe('true');
  await v.esc();expect(v.btn('打开《Twin Atlas》 · Harbor')).toBeDefined();expect(v.close).not.toHaveBeenCalled();expect(v.onRemove).not.toHaveBeenCalled();expect(await stored()).toEqual(original);await v.esc();expect(v.close).toHaveBeenCalledOnce();
});
it('keeps the confirmed scope on failure, prevents duplicate submissions, and reports actual deleted sessions',async()=>{
  let release!:()=>void,fail=true;const gate=new Promise<void>(r=>release=r);
  const v=await screen(false,async keys=>{if(fail)throw Error('Public failure');await gate;return storage.deleteSelectedReadingRecords(keys);});
  await v.enter();await v.click(harbor);await v.click(away);await v.click('删除所选');await v.click(confirm);await v.wait('删除失败：Public failure');
  fail=false;const b=v.btn(confirm);await act(async()=>{b.click();b.click();});expect(v.onRemove).toHaveBeenCalledTimes(2);expect(v.btn('取消').disabled).toBe(true);await v.esc();expect(v.host.querySelectorAll('[role=dialog]')).toHaveLength(2);
  await put(row('later','Away','Field'));await act(async()=>release());await v.wait('已删除所选的 4 段阅读记录');expect(await stored()).toEqual([original[1],original[4],original[5]]);expect(v.open).not.toHaveBeenCalled();
});
it('enters selection from a held row without opening it and restores its keyboard focus on exit',async()=>{
  const v=await screen(),b=v.btn('打开《Twin Atlas》 · Harbor'),list=v.host.querySelector<HTMLElement>('.record-list-scroll')!;list.scrollTop=87;
  await act(async()=>{b.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));b.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));});
  expect(v.btn(harbor).getAttribute('aria-checked')).toBe('true');expect(v.open).not.toHaveBeenCalled();await v.esc();expect(list.scrollTop).toBe(87);expect(document.activeElement).toBe(v.btn('打开《Twin Atlas》 · Harbor'));
});
it('leaves navigation and the query intact if the confirmed groups disappear before submission',async()=>{
  const v=await screen();await v.search('Harbor');await v.enter();await v.click('全选当前');await v.click('删除所选');await storage.deleteSelectedReadingRecords([group(original[0])]);
  await v.click(confirm);await v.wait('所选书籍已没有阅读记录');expect(v.input().value).toBe('Harbor');expect(v.host.querySelectorAll('article')).toHaveLength(0);expect(v.open).not.toHaveBeenCalled();
});
