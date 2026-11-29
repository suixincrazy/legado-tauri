import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {ReadingRecords} from './ReadingRecords';
import {filterReadingRecordRows,readingRecordRows,sortReadingRecordRows} from './reading-records';
import {DEFAULT_SETTINGS,newBook,type ReadingRecord,type Settings} from './model';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const rec=(id:string,name:string,author:string|undefined,seconds:number,started:number):ReadingRecord=>({id,bookId:id,bookName:name,author,chapter:'Private chapter label',seconds,started});
const records=[rec('a1','Atlas','Author A',20,10),rec('a2','Atlas','Author A',100,20),rec('b','Shared Book','Author B',90,50),rec('c','Cedar','Author C',30,90),rec('d','Shared Book','Author A',90,40)];
const rows=()=>readingRecordRows(records,[]);
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await storage.all('records');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();});

it('matches displayed names and authors with trimmed case-insensitive literal text',()=>{
  const source=rows(),copy=structuredClone(source);
  expect(filterReadingRecordRows(source,'  ATLAS  ')).toMatchObject([{name:'Atlas',seconds:120}]);
  expect(filterReadingRecordRows(source,'author a').map(r=>r.name)).toEqual(['Shared Book','Atlas']);
  expect(filterReadingRecordRows(source,'共享')).toEqual([]);
  expect(filterReadingRecordRows(source,'  \n\t')).toEqual(source);expect(source).toEqual(copy);
});
it('filters only the displayed name and author, including the visible unknown-author label',()=>{
  const data=[{...rec('edited','Original','Original author',2,10),legacy:{displayBookName:'显示书名',displayAuthor:'显示作者'}},rec('unknown','Detached',undefined,1,1),rec('blank','Empty author','',1,2)];
  const source=readingRecordRows(data,[]);
  expect(filterReadingRecordRows(source,'显示').map(r=>r.name)).toEqual(['显示书名']);
  expect(filterReadingRecordRows(source,'Original')).toEqual([]);
  expect(filterReadingRecordRows(source,'Private')).toEqual([]);
  expect(filterReadingRecordRows(source,'未知作者').map(r=>r.name)).toEqual(['Empty author','Detached']);
});
it('treats wildcard and regular-expression characters as literal text',()=>{
  const source=readingRecordRows([rec('one','100%_ [Book].*','A',1,1),rec('two','Other','B',1,2)],[]);
  for(const query of ['%','_','[Book]','.*'])expect(filterReadingRecordRows(source,query).map(r=>r.name)).toEqual(['100%_ [Book].*']);
});
it('retains aggregate duration, namesake identity and all three sort modes after filtering',()=>{
  const source=rows(),before=structuredClone(records);
  expect(filterReadingRecordRows(source,'shared')).toHaveLength(2);
  expect(sortReadingRecordRows(filterReadingRecordRows(source,'author a'),'duration').map(r=>r.seconds)).toEqual([120,90]);
  expect(sortReadingRecordRows(filterReadingRecordRows(source,'author a'),'recent').map(r=>r.name)).toEqual(['Shared Book','Atlas']);
  expect(sortReadingRecordRows(filterReadingRecordRows(source,'author a'),'name').map(r=>r.name)).toEqual(['Atlas','Shared Book']);
  expect(records).toEqual(before);
});

async function view(initial=records,prefs:Settings={...DEFAULT_SETTINGS,readRecordSort:'duration',readRecordSimpleLayout:false}){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),save=vi.fn();let update!:(value:ReadingRecord[])=>void;
  function Host(){const [data,setData]=useState(initial),[settings,setSettings]=useState(prefs);update=setData;return <ReadingRecords removeSelected={async()=>0} editBook={async()=>({matched:0,count:0})} open={async()=>{}} removeBook={async()=>0} records={data} books={[]} prefs={settings} save={value=>{save(value);setSettings(value);}} clear={async()=>0} close={()=>{}}/>;}
  await act(async()=>root.render(<Host/>));dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const input=()=>host.querySelector<HTMLInputElement>('[aria-label="搜索阅读记录"]')!;
  const search=async(value:string)=>act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input(),value);input().dispatchEvent(new Event('input',{bubbles:true}));});
  const click=async(label:string)=>act(async()=>{const button=[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent?.replace('✓','')===label);expect(button).toBeDefined();button!.click();});
  const names=()=>[...host.querySelectorAll('article')].map(r=>r.querySelector('h3')!.textContent+'/'+r.querySelector('p')!.textContent);
  return {host,save,input,search,click,names,update:async(value:ReadingRecord[])=>act(async()=>update(value))};
}
it('keeps the full summary and top covers while filtering and shows a distinct no-match state',async()=>{
  const f=await view(),summary=f.host.querySelector('.record-overview')!.innerHTML;
  await f.search('AUTHOR B');expect(f.names()).toEqual(['Shared Book/Author B']);expect(f.host.textContent).toContain('当前 1 / 4 本');
  expect(f.host.querySelector('.record-overview')!.innerHTML).toBe(summary);
  await f.search('absent');expect(f.names()).toEqual([]);expect(f.host.textContent).toContain('没有匹配的阅读记录');expect(f.host.textContent).toContain('总阅读时长 5 分钟');
  await f.click('清除搜索');expect(f.names()).toHaveLength(4);expect(f.input().value).toBe('');expect(document.activeElement).toBe(f.input());expect(f.save).not.toHaveBeenCalled();
});
it('preserves the search across sorting and layout changes without saving the query',async()=>{
  const f=await view();await f.search('author a');
  await f.click('阅读记录菜单');await f.click('按最近阅读排序');expect(f.names()).toEqual(['Shared Book/Author A','Atlas/Author A']);expect(f.input().value).toBe('author a');
  await f.click('阅读记录菜单');await f.click('简洁布局');expect(f.names()).toHaveLength(2);expect(f.input().value).toBe('author a');
  expect(f.save).toHaveBeenLastCalledWith({...DEFAULT_SETTINGS,readRecordSort:'recent',readRecordSimpleLayout:true});
});
it('updates matches when records change and submits without navigation, then resets on reopening',async()=>{
  const f=await view();await f.search('Atlas');expect(f.names()).toEqual(['Atlas/Author A']);
  await f.update(records.map(r=>r.bookName==='Atlas'?{...r,bookName:'Renamed'}:r));expect(f.names()).toEqual([]);
  f.input().focus();const event=new Event('submit',{bubbles:true,cancelable:true});await act(async()=>f.host.querySelector('form')!.dispatchEvent(event));expect(event.defaultPrevented).toBe(true);expect(document.activeElement).not.toBe(f.input());
  await dispose!();dispose=undefined;const reopened=await view();expect(reopened.input().value).toBe('');expect(reopened.names()).toHaveLength(4);
});
it('keeps the no-history state distinct for an empty library and whitespace searches',async()=>{
  const f=await view([]);await f.search('something');expect(f.host.textContent).toContain('还没有阅读记录');expect(f.host.textContent).not.toContain('没有匹配');
  await f.update(records);await f.search('   ');expect(f.names()).toHaveLength(4);expect(f.host.textContent).toContain('当前 4 / 4 本');
});
it('searching does not write storage and its own backup restores all records after a preference change',async()=>{
  const book=newBook('Protected book','txt',[{title:'One',content:'Preserved body'}]);await storage.saveBook(book);
  for(const r of records)await storage.put('records',r.id,r);
  await storage.put('settings','reader',{...DEFAULT_SETTINGS,readRecordSort:'duration',readRecordSimpleLayout:false});
  const before=await readBackupArchive(await createBackupArchive(defaultContent)),f=await view();
  await f.search('AUTHOR A');await f.search('missing');await f.click('清除搜索');const after=await readBackupArchive(await createBackupArchive(defaultContent));
  for(const key of Object.keys(before).filter(k=>k!=='created'))expect(after[key],key).toEqual(before[key]);
  await storage.put('settings','reader',{...DEFAULT_SETTINGS,readRecordSort:'name',readRecordSimpleLayout:true});await storage.restore(JSON.stringify(after));
  const restored=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(before).filter(k=>k!=='created'))expect(restored[key],key).toEqual(before[key]);expect(f.save).not.toHaveBeenCalled();
});
