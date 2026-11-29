import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {ReadingRecords} from './ReadingRecords';
import {readingRecordRows,sortReadingRecordRows} from './reading-records';
import {DEFAULT_SETTINGS,newBook,type ReadingRecord,type Settings} from './model';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive,defaultContent,selectBackup} from './backup-archive';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const record=(id:string,name:string,author:string,seconds:number,started:number):ReadingRecord=>({id,bookId:id,bookName:name,author,chapter:'Saved chapter',seconds,started});
const records=[record('a1','阿尔法','作者甲',20,10),record('a2','阿尔法','作者甲',100,20),record('b','北京','作者乙',90,50),record('c','重庆','作者丙',30,90),record('d','北京','作者甲',90,40)];
const rows=()=>readingRecordRows(records,[]),labels=(value:ReturnType<typeof rows>)=>value.map(r=>r.name+'/'+r.author);
beforeEach(async()=>{const db=await openDB('legado-reader');for(const name of ['books','records','settings','sources','feeds','sourceState'])await db.clear(name);db.close();});
afterEach(()=>vi.restoreAllMocks());

it('sorts aggregated Chinese names and authors without merging namesakes or altering sessions',()=>{
  const before=structuredClone(records),value=rows(),copy=structuredClone(value);
  expect(labels(sortReadingRecordRows(value,'name'))).toEqual(['阿尔法/作者甲','北京/作者甲','北京/作者乙','重庆/作者丙']);
  expect(value).toEqual(copy);expect(records).toEqual(before);expect(value).toHaveLength(4);
});
it('orders total reading duration descending with recent reading breaking equal totals',()=>{
  const value=sortReadingRecordRows(rows(),'duration');
  expect(labels(value)).toEqual(['阿尔法/作者甲','北京/作者乙','北京/作者甲','重庆/作者丙']);
  expect(value.map(r=>r.seconds)).toEqual([120,90,90,30]);expect(value[0].started).toBe(20);
});
it('orders latest session descending and deterministically separates equal unknown identities',()=>{
  expect(labels(sortReadingRecordRows(rows(),'recent'))).toEqual(['重庆/作者丙','北京/作者乙','北京/作者甲','阿尔法/作者甲']);
  const unknown=[{...record('z','同名','',1,0),author:undefined},{...record('a','同名','',1,0),author:undefined}];
  const value=readingRecordRows(unknown,[]);expect(value).toHaveLength(2);
  for(const mode of ['name','duration','recent'] as const)expect(sortReadingRecordRows(value,mode)).toEqual(sortReadingRecordRows([...value].reverse(),mode));
  expect(sortReadingRecordRows([],'name')).toEqual([]);
});
it('persists only the chosen sort and retains layout and all raw records through repeated menu choices',async()=>{
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);const save=vi.fn();
  function Host(){const [prefs,setPrefs]=useState<Settings>({...DEFAULT_SETTINGS});return <ReadingRecords removeSelected={async()=>0} editBook={async()=>({matched:0,count:0})} open={async()=>{}} removeBook={async()=>0} records={records} books={[]} prefs={prefs} save={value=>{save(value);setPrefs(value);}} clear={async()=>0} close={()=>{}}/>;}
  const click=async(label:string)=>act(async()=>{const el=[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent?.replace('✓','')===label);expect(el).toBeDefined();el!.click();});
  const rendered=()=>[...host.querySelectorAll('article')].map(r=>r.querySelector('h3')!.textContent+'/'+r.querySelector('p')!.textContent);
  const before=structuredClone(records);
  try{
    await act(async()=>root.render(<Host/>));expect(rendered()).toEqual(labels(sortReadingRecordRows(rows(),'recent')));
    await click('阅读记录菜单');expect(host.querySelector('[role="menuitemradio"][aria-checked="true"]')!.textContent).toContain('最近阅读');
    for(const [mode,label] of [['name','按书名排序'],['duration','按阅读时长排序'],['recent','按最近阅读排序']] as const){
      if(!host.querySelector('[role="menu"]'))await click('阅读记录菜单');await click(label);
      expect(host.querySelector('[role="menu"]')).toBeNull();expect(rendered()).toEqual(labels(sortReadingRecordRows(rows(),mode)));
      expect(save).toHaveBeenLastCalledWith({...DEFAULT_SETTINGS,readRecordSort:mode});
      await click('阅读记录菜单');expect(host.querySelectorAll('[role="menuitemradio"][aria-checked="true"]')).toHaveLength(1);
      expect(host.querySelector('[role="menuitemradio"][aria-checked="true"]')!.textContent).toContain(label);
    }
    await click('简洁布局');expect(save).toHaveBeenLastCalledWith({...DEFAULT_SETTINGS,readRecordSort:'recent',readRecordSimpleLayout:false});
    expect(host.querySelectorAll('.record-cover-stack .record-cover')).toHaveLength(3);expect(records).toEqual(before);expect(host.textContent).toContain('总阅读时长 5 分钟');
  }finally{await act(async()=>root.unmount());host.remove();}
});
it('restores the new sort through its own ZIP without rewriting any other collection',async()=>{
  const book=newBook('Public book','txt',[{title:'One',content:'Preserved body'}]);await storage.saveBook(book);
  for(const r of records)await storage.put('records',r.id,r);
  const feed={id:'feed',name:'Public feed',url:'https://public.test/feed',enabled:false};await storage.put('feeds',feed.id,feed);
  await storage.put('settings','reader',{...DEFAULT_SETTINGS,readRecordSort:'duration'});
  const before=await readBackupArchive(await createBackupArchive(defaultContent));
  await storage.put('settings','reader',{...DEFAULT_SETTINGS,readRecordSort:'name'});await storage.restore(JSON.stringify(before));
  const after=await readBackupArchive(await createBackupArchive(defaultContent));
  for(const key of Object.keys(before).filter(k=>k!=='created'))expect(after[key],key).toEqual(before[key]);
  expect((await storage.settings()).readRecordSort).toBe('duration');
});
it('keeps the current sort when settings are excluded or ignored and supports older native backups without a sort',async()=>{
  await storage.put('settings','reader',{...DEFAULT_SETTINGS,readRecordSort:'name'});
  const raw=JSON.parse(await storage.backup());raw.settings.readRecordSort='duration';
  await storage.restore(JSON.stringify(selectBackup(raw,{...defaultContent,settings:false})));expect((await storage.settings()).readRecordSort).toBe('name');
  await storage.restore(JSON.stringify(raw),['reader']);expect((await storage.settings()).readRecordSort).toBe('name');
  delete raw.settings.readRecordSort;await storage.restore(JSON.stringify(raw));expect((await storage.settings()).readRecordSort).toBeUndefined();
});
it('rejects invalid sort values before changing books, records or preferences',async()=>{
  await storage.put('records',records[0].id,records[0]);await storage.put('settings','reader',{...DEFAULT_SETTINGS,readRecordSort:'recent'});
  const before=JSON.parse(await storage.backup());
  for(const bad of ['',0,null,{},'ascending']){
    const raw=structuredClone(before);raw.settings.readRecordSort=bad;raw.records[0].seconds=999;
    await expect(storage.restore(JSON.stringify(raw))).rejects.toThrow('阅读记录排序');
    const after=JSON.parse(await storage.backup());for(const key of Object.keys(before).filter(k=>k!=='created'))expect(after[key],key).toEqual(before[key]);
  }
});
