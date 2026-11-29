import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,expect,it} from 'vitest';
import {ReadingRecords} from './ReadingRecords';
import {DEFAULT_SETTINGS,type ReadingRecord,type Settings} from './model';
import {formatReadingDuration} from './reading-records';
import * as storage from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

it.each([
  [0,'0 秒','0 分钟'],[0.99,'0 秒','0 分钟'],[59.99,'59 秒','0 分钟'],
  [60,'1 分钟','1 分钟'],[3599.9,'59 分钟 59 秒','59 分钟'],[3600,'1 小时','1 小时'],[86399.9,'23 小时 59 分钟 59 秒','23 小时 59 分钟'],
] as const)('formats %s seconds at the displayed precision',(value,shown,hidden)=>{
  expect(formatReadingDuration(value)).toBe(shown);
  expect(formatReadingDuration(value,{recordDurationUseDays:true,recordDurationShowSeconds:false})).toBe(hidden);
});
it('carries complete days only and can hide seconds independently',()=>{
  expect(formatReadingDuration(86400)).toBe('24 小时');
  expect(formatReadingDuration(86400,{recordDurationUseDays:true})).toBe('1 天');
  expect(formatReadingDuration(176519.75)).toBe('49 小时 1 分钟 59 秒');
  expect(formatReadingDuration(176519.75,{recordDurationUseDays:true})).toBe('2 天 1 小时 1 分钟 59 秒');
  expect(formatReadingDuration(176519.75,{recordDurationUseDays:true,recordDurationShowSeconds:false})).toBe('2 天 1 小时 1 分钟');
});
const row=(id:string,name:string,seconds:number):ReadingRecord=>({id,bookId:name,bookName:name,author:name,chapter:'One',started:1,seconds});
const records=[row('a1','Atlas',86399.75),row('a2','Atlas',1.5),row('b','Birch',59.5),row('c','Cedar',58.75)];
it('formats the unfiltered summary and both layouts after aggregation without changing raw time or order',async()=>{
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;const host=document.createElement('div');document.body.append(host);const root=createRoot(host),before=structuredClone(records);
  function View(){const [prefs,save]=useState<Settings>({...DEFAULT_SETTINGS,readRecordSort:'duration'});return <ReadingRecords removeSelected={async()=>0} editBook={async()=>({matched:0,count:0})} open={async()=>{}} removeBook={async()=>0} records={records} books={[]} prefs={prefs} save={save} clear={async()=>0} close={()=>{}}/>;}
  const menu=()=>act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="阅读记录菜单"]')!.click());
  const button=(label:string)=>[...host.querySelectorAll<HTMLButtonElement>('[role=menuitemcheckbox]')].find(b=>b.textContent!.startsWith(label))!;
  const toggle=async(label:string)=>{await menu();await act(async()=>button(label).click());};
  const labels=()=>[...host.querySelectorAll('article small')].map(n=>n.textContent!.split(' · ')[0]);
  try{await act(async()=>root.render(<View/>));await menu();expect(button('显示秒').getAttribute('aria-checked')).toBe('true');expect(button('使用天数').getAttribute('aria-checked')).toBe('false');
    await act(async()=>button('使用天数').click());expect(labels()[0]).toBe('阅读时长 1 天 1 秒');
    await toggle('显示秒');expect(labels()).toEqual(['阅读时长 1 天','阅读时长 0 分钟','阅读时长 0 分钟']);expect([...host.querySelectorAll('article h3')].map(n=>n.textContent)).toEqual(['Atlas','Birch','Cedar']);
    await toggle('简洁布局');expect(host.querySelector('article.simple')).toBeNull();expect(labels()[0]).toBe('阅读时长 1 天');
    const input=host.querySelector('input')!;await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Birch');input.dispatchEvent(new Event('input',{bubbles:true}));});
    expect(labels()).toEqual(['阅读时长 0 分钟']);expect(host.querySelector('.record-overview p')!.textContent).toBe('总阅读时长 1 天 1 分钟');
    await toggle('显示秒');expect(labels()[0]).toBe('阅读时长 59 秒');expect(host.querySelector('.record-overview p')!.textContent).toBe('总阅读时长 1 天 1 分钟 59 秒');expect(records).toEqual(before);
  }finally{await act(async()=>root.unmount());host.remove();}
});
beforeEach(async()=>{await storage.settings();const db=await openDB('legado-reader');for(const key of db.objectStoreNames)await db.clear(key);db.close();});
it('restores both explicit choices and fractional sessions through a new-app ZIP, and honors omitted settings',async()=>{
  for(const r of records)await storage.put('records',r.id,r);
  const write=(useDays:boolean,showSeconds:boolean)=>storage.put('settings','reader',{...DEFAULT_SETTINGS,recordDurationUseDays:useDays,recordDurationShowSeconds:showSeconds});
  await write(true,false);const archived=await readBackupArchive(await createBackupArchive(defaultContent));
  await write(false,true);await storage.restore(JSON.stringify(archived));
  const restored=await readBackupArchive(await createBackupArchive(defaultContent));for(const k of Object.keys(archived).filter(k=>k!=='created'))expect(restored[k],k).toEqual(archived[k]);
  const partial=structuredClone(archived);delete partial.settings.recordDurationShowSeconds;partial.settings.recordDurationUseDays=false;
  await storage.restore(JSON.stringify(partial));expect(await storage.settings()).toMatchObject({recordDurationShowSeconds:false,recordDurationUseDays:false});
  await storage.restore(JSON.stringify(archived),['reader']);expect((await storage.settings()).recordDurationUseDays).toBe(false);
  const omitted=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));await write(true,true);await storage.restore(JSON.stringify(omitted));expect(await storage.settings()).toMatchObject({recordDurationUseDays:true,recordDurationShowSeconds:true});
});
it('rejects malformed display settings before changing any record',async()=>{
  await storage.put('records',records[0].id,records[0]);const raw=JSON.parse(await storage.backup());
  for(const [key,bad] of [['recordDurationUseDays','false'],['recordDurationShowSeconds',null]] as const){const broken=structuredClone(raw);broken.settings[key]=bad;broken.records[0].seconds=123;await expect(storage.restore(JSON.stringify(broken))).rejects.toThrow('阅读时长显示');}
  expect(await storage.all('records')).toEqual([records[0]]);expect(await storage.settings()).toMatchObject({recordDurationUseDays:false,recordDurationShowSeconds:true});
});
