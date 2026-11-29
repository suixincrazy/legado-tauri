import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,newBook,type ReadingRecord,type RecordDisplay} from './model';
import {filterReadingRecordRows,readingRecordBook,readingRecordGroup,readingRecordRows,sortReadingRecordRows} from './reading-records';
import {ReadingRecords} from './ReadingRecords';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import * as storage from './storage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const book={...newBook('Twin Atlas','txt',[{title:'Public chapter',content:'Public text'}],'Harbor'),id:'book',offset:.4,bookmarks:[{chapter:0,offset:.2,title:'Public mark',created:1}]};
const target={...book,id:'other',name:'Field Guide',author:'Meadow'};
const session=(id:string,name:string,author?:string,seconds=5.5):ReadingRecord=>({id,bookId:id==='a'?book.id:'off-'+id,bookName:name,author,started:10,seconds,chapter:'Saved chapter'});
const initial=[session('a','Twin Atlas','Harbor'),session('b','Twin Atlas','Harbor',2.25),session('c','Field Guide','Meadow',4),session('d','Twin Atlas','Meadow'),session('u','Twin Atlas')];
const key=readingRecordGroup(initial[0],[book]).key,merged={name:'Field Guide',author:'Meadow'};
const stored=()=>storage.all<ReadingRecord>('records');
const save=(r:ReadingRecord)=>storage.put('records',r.id,r);
const archive=async()=>readBackupArchive(await createBackupArchive());
let cleanup:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await stored();const db=await openDB('legado-reader');for(const n of db.objectStoreNames)await db.clear(n);db.close();await storage.saveBook(book);await storage.saveBook(target);for(const r of initial)await save(r);});
afterEach(async()=>{await cleanup?.();cleanup=undefined;vi.restoreAllMocks();});

it('edits only current matching sessions and keeps original snapshots, books and every other archive collection',async()=>{
  const before=await archive();const result=await storage.editBookReadingRecords(key,{name:'  Field Guide ',author:' Meadow '});
  expect(result.count).toBe(2);const after=await archive();
  expect(after.records).toEqual(before.records.map((r:ReadingRecord)=>['a','b'].includes(r.id)?{...r,display:merged}:r));
  for(const k of Object.keys(before).filter(k=>!['created','records'].includes(k)))expect(after[k],k).toEqual(before[k]);
  await storage.editBookReadingRecords(readingRecordGroup(result.records[0],result.books).key,{name:'Elsewhere',author:''});
  await storage.restore(JSON.stringify(after));const restored=await archive();
  for(const k of Object.keys(after).filter(k=>k!=='created'))expect(restored[k],k).toEqual(after[k]);
});
it('merges displayed groups for totals, sorting, search, navigation and deletion without mutating unrelated records',async()=>{
  const result=await storage.editBookReadingRecords(key,merged),rows=readingRecordRows(result.records,result.books);
  const group=filterReadingRecordRows(rows,'field')[0];expect(group.seconds).toBe(11.75);expect(sortReadingRecordRows(rows,'duration')[0]).toBe(group);
  expect(readingRecordBook(group,result.books)?.id).toBe(target.id);expect(filterReadingRecordRows(rows,'Harbor')).toEqual([]);
  const deleted=await storage.deleteBookReadingRecords(group.key);expect(deleted.count).toBe(3);expect(deleted.records).toEqual(initial.slice(3));
});
it('rechecks the scope at commit including newly matching records and excluding reassigned ones',async()=>{
  await save({...initial[0],display:merged});await save(session('later','Twin Atlas','Harbor'));
  const result=await storage.editBookReadingRecords(key,{name:'New',author:'Editor'});
  expect(result.records.filter(r=>r.display?.name==='New').map(r=>r.id)).toEqual(['b','later']);
  expect(result.records.find(r=>r.id==='a')?.display).toEqual(merged);
});
it('preserves unknown identity on title-only edits and accepts an explicitly empty author',async()=>{
  await save({...initial[4],id:'another',bookId:'unrelated'});
  const unknown=readingRecordGroup(initial[4],[]).key,first=await storage.editBookReadingRecords(unknown,{name:'Untitled'});
  const r=first.records.find(r=>r.id==='u')!;expect(r.display).toEqual({name:'Untitled'});expect(readingRecordGroup(r,[]).key).toBe('["unknown","Untitled","off-u"]');
  const res=await storage.editBookReadingRecords(key,{name:'Twin Atlas',author:''}),blank=readingRecordRows(res.records,res.books).find(row=>row.author==='')!;
  expect(blank.seconds).toBe(7.75);expect(readingRecordBook(blank,res.books)).toBeUndefined();
  expect(res.records.find(r=>r.id==='another')?.display).toBeUndefined();
});
it('avoids writes for unchanged values, whitespace-only titles and groups that no longer exist',async()=>{
  const update=vi.spyOn(IDBCursor.prototype,'update');
  expect(await storage.editBookReadingRecords(key,{name:' Twin Atlas ',author:'Harbor'})).toMatchObject({count:0,matched:2});
  expect(await storage.editBookReadingRecords('missing',merged)).toMatchObject({count:0,matched:0});
  await expect(storage.editBookReadingRecords(key,{name:'  ',author:''})).rejects.toThrow('书名不能为空');
  expect(update).not.toHaveBeenCalled();expect(await stored()).toEqual(initial);
});
it('rolls back the entire group if updating a later session fails',async()=>{
  const orig=IDBCursor.prototype.update;let calls=0;
  vi.spyOn(IDBCursor.prototype,'update').mockImplementation(function(this:IDBCursor,v:unknown){if(++calls===2)throw new Error('Public failure');return orig.call(this,v);});
  await expect(storage.editBookReadingRecords(key,merged)).rejects.toThrow('Public failure');expect(await stored()).toEqual(initial);
});
it('rejects invalid display metadata before restore writes any records',async()=>{
  const baseline=await archive();
  for(const display of [null,4,{name:' '},{name:' Changed'},{name:'New',author:5},{name:'New',author:'  '}]) {
    await expect(storage.restore(JSON.stringify({...baseline,records:[{...initial[0],display}]}))).rejects.toThrow('阅读记录显示信息');
    expect(await stored()).toEqual(initial);
  }
});

async function view(simple=false,edit=storage.editBookReadingRecords){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),open=vi.fn(async()=>{}),remove=vi.fn(async()=>0),onEdit=vi.fn(edit);
  function Host(){const [records,setRecords]=useState(initial);return <ReadingRecords removeSelected={async()=>0} records={records} books={[book,target]} prefs={{...DEFAULT_SETTINGS,readRecordSimpleLayout:simple,readRecordSort:'name'}} save={()=>{}} open={open} removeBook={remove} clear={async()=>0} close={()=>{}} editBook={async(k:string,d:RecordDisplay)=>{const result=await onEdit(k,d);setRecords(result.records);return result;}}/>;}
  await act(async()=>root.render(<Host/>));cleanup=async()=>{await act(async()=>root.unmount());host.remove();};
  const btn=(label:string)=>[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label)!;
  const input=(label:string)=>host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  const click=(label:string)=>act(async()=>btn(label).click());
  const fill=(label:string,value:string)=>act(async()=>{const el=input(label);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));});
  const wait=(text:string)=>vi.waitFor(async()=>{await act(async()=>{await stored();});expect(host.textContent).toContain(text);});
  return {host,btn,input,click,fill,wait,open,remove,onEdit};
}
const entry='编辑《Twin Atlas》 · Harbor的阅读记录',title='记录显示书名',author='记录显示作者',submit='保存显示信息';
it.each([true,false])('prefills the display values and cancels without changing the list or activating adjacent controls (simple=%s)',async simple=>{
  const v=await view(simple);await v.fill('搜索阅读记录','Harbor');await v.click(entry);expect(v.input(title).value).toBe('Twin Atlas');expect(v.input(author).value).toBe('Harbor');
  expect(document.activeElement).toBe(v.input(title));await v.fill(title,'Draft');await v.click('取消');
  expect(v.onEdit).not.toHaveBeenCalled();expect(v.input('搜索阅读记录').value).toBe('Harbor');expect(await stored()).toEqual(initial);expect(v.open).not.toHaveBeenCalled();expect(v.remove).not.toHaveBeenCalled();
});
it('rejects an empty title, previews a collision and refreshes the filtered list after saving',async()=>{
  const v=await view();await v.fill('搜索阅读记录','Harbor');await v.click(entry);await v.fill(title,'   ');await v.click(submit);expect(v.host.textContent).toContain('书名不能为空');expect(v.onEdit).not.toHaveBeenCalled();
  await v.fill(title,merged.name);await v.fill(author,merged.author);expect(v.host.textContent).toContain('保存后将合并显示');await v.click(submit);await v.wait('已更新 2 段');
  expect(v.host.textContent).toContain('当前 0 / 3 本');expect(v.input('搜索阅读记录').value).toBe('Harbor');expect(document.activeElement).toBe(v.input('搜索阅读记录'));
  await v.fill('搜索阅读记录','Field');await v.click('打开《Field Guide》 · Meadow');expect(v.open.mock.calls[0]).toContainEqual({key:'["Field Guide","Meadow"]',...merged});
});
it('leaves unknown author untouched unless the user explicitly clears it',async()=>{
  const v=await view();await v.click('编辑《Twin Atlas》 · 未知作者的阅读记录');await v.click(submit);await v.wait('显示信息没有变化');expect((await stored()).find(r=>r.id==='u')?.display).toBeUndefined();
  await v.click(entry);await v.fill(author,'');await v.click(submit);await v.wait('已更新 2 段');expect((await stored())[0].display).toEqual({name:'Twin Atlas',author:''});
});
it('retains typed input for retry and blocks duplicate saves and dismissal while pending',async()=>{
  let resume!:()=>void,fail=true;const gate=new Promise<void>(r=>resume=r);
  const v=await view(false,async(k,d)=>{if(fail)throw Error('Public failure');await gate;return storage.editBookReadingRecords(k,d);});
  await v.click(entry);await v.fill(title,'Renamed');await v.click(submit);await v.wait('保存失败：Public failure');expect(v.input(title).value).toBe('Renamed');
  fail=false;const button=v.btn(submit);await act(async()=>{button.click();button.click();});expect(v.onEdit).toHaveBeenCalledTimes(2);expect(v.btn('取消').disabled).toBe(true);
  await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));expect(v.host.querySelectorAll('[role=dialog]')).toHaveLength(2);
  await act(async()=>resume());await v.wait('已更新 2 段');
});
it('reports an already emptied group and refreshes stale list content',async()=>{
  const v=await view();await v.click(entry);await storage.deleteBookReadingRecords(key);await v.fill(title,'Renamed');await v.click(submit);await v.wait('这本书已没有阅读记录');expect(v.btn(entry)).toBeUndefined();
});
