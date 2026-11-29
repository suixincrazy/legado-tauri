import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,expect,it,vi} from 'vitest';
import {ReadingRecords} from './ReadingRecords';
import {DEFAULT_SETTINGS,type ReadingRecord,type Settings} from './model';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';

const records:ReadingRecord[]=['Atlas','Birch','Cedar'].map((bookName,i)=>({id:String(i),bookId:String(i),bookName,author:i===1?'Harbor':'Meadow',chapter:'Public chapter',started:i,seconds:[25.25,86401.5,60][i]}));
async function view(initial:Partial<Settings>){
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),save=vi.fn();
  function View(){const [prefs,update]=useState<Settings>({...DEFAULT_SETTINGS,readRecordSort:'duration',...initial});return <ReadingRecords removeSelected={async()=>0} editBook={async()=>({matched:0,count:0})} open={async()=>{}} removeBook={async()=>0} records={records} books={[]} prefs={prefs} save={p=>{save(p);update(p);}} clear={async()=>0} close={()=>{}}/>;}
  await act(async()=>root.render(<View/>));
  const menu=()=>act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="阅读记录菜单"]')!.click());
  const button=(name:string)=>[...host.querySelectorAll<HTMLButtonElement>('[role="menu"] button')].find(b=>b.textContent?.startsWith(name))!;
  const choose=async(name:string)=>{await menu();await act(async()=>button(name).click());};
  const list=()=>host.querySelector<HTMLElement>('[aria-label="阅读记录列表"]')!,summary=()=>host.querySelector<HTMLElement>('.record-overview')!;
  return {host,save,list,summary,menu,button,choose,done:async()=>{await act(async()=>root.unmount());host.remove();}};
}
it('keeps one enhanced overview outside the scrolling books by default, and moves it into the list when unpinned',async()=>{
  const f=await view({readRecordSimpleLayout:false,recordSummaryPinned:undefined});
  try{expect(f.list().contains(f.summary())).toBe(false);await f.menu();expect(f.button('固定统计卡片').getAttribute('aria-checked')).toBe('true');
    await act(async()=>f.button('固定统计卡片').click());expect(f.list().firstElementChild).toBe(f.summary());expect(f.host.querySelectorAll('.record-overview')).toHaveLength(1);
    expect(f.save.mock.lastCall?.[0]).toEqual({...DEFAULT_SETTINGS,readRecordSort:'duration',readRecordSimpleLayout:false,recordSummaryPinned:false});
    await f.choose('固定统计卡片');expect(f.list().contains(f.summary())).toBe(false);
  }finally{await f.done();}
});
it('always pins the compact overview and remembers the enhanced choice when changing layouts',async()=>{
  const f=await view({readRecordSimpleLayout:true,recordSummaryPinned:false});
  try{expect(f.list().contains(f.summary())).toBe(false);await f.choose('简洁布局');expect(f.list().contains(f.summary())).toBe(true);
    await f.choose('简洁布局');await f.choose('固定统计卡片');expect(f.list().contains(f.summary())).toBe(false);
    await f.choose('简洁布局');expect(f.list().contains(f.summary())).toBe(false);expect(f.save.mock.lastCall?.[0].recordSummaryPinned).toBe(true);
  }finally{await f.done();}
});
it('retains the full summary, search, cover ranking and raw order when moving the overview',async()=>{
  const raw=structuredClone(records),f=await view({readRecordSimpleLayout:false,recordDurationUseDays:true,recordDurationShowSeconds:false});
  try{const input=f.host.querySelector('input')!,summary=f.summary().textContent;const covers=()=>Array.from(f.summary().querySelectorAll('[role=img]'),n=>n.getAttribute('aria-label'));
    expect(covers()).toEqual(['Birch封面','Cedar封面','Atlas封面']);await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Harbor');input.dispatchEvent(new Event('input',{bubbles:true}));});
    await f.choose('固定统计卡片');expect(input.value).toBe('Harbor');expect(f.list().querySelectorAll('article')).toHaveLength(1);expect(f.list().querySelector('h3')?.textContent).toBe('Birch');
    expect(f.summary().textContent).toBe(summary);expect(summary).toContain('总阅读时长 1 天 1 分钟');expect(covers()).toEqual(['Birch封面','Cedar封面','Atlas封面']);expect(records).toEqual(raw);
  }finally{await f.done();}
});
beforeEach(async()=>{await storage.settings();const db=await openDB('legado-reader');for(const key of db.objectStoreNames)await db.clear(key);db.close();});
const put=(pinned:boolean)=>storage.put('settings','reader',{...DEFAULT_SETTINGS,recordSummaryPinned:pinned,recordDurationUseDays:true,readRecordSimpleLayout:false});
it('round-trips an unpinned enhanced overview in its own archive without changing records or other preferences',async()=>{
  expect((await storage.settings()).recordSummaryPinned).toBe(true);for(const r of records)await storage.put('records',r.id,r);
  await put(false);const before=await readBackupArchive(await createBackupArchive(defaultContent));await put(true);await storage.restore(JSON.stringify(before));
  const after=await readBackupArchive(await createBackupArchive(defaultContent));for(const k of Object.keys(before).filter(k=>k!=='created'))expect(after[k],k).toEqual(before[k]);
  expect((await storage.settings()).recordSummaryPinned).toBe(false);
});
it('keeps a local choice if a backup omits the field or ignores reader settings',async()=>{
  await put(false);const raw=JSON.parse(await storage.backup());delete raw.settings.recordSummaryPinned;await storage.restore(JSON.stringify(raw));expect((await storage.settings()).recordSummaryPinned).toBe(false);
  raw.settings.recordSummaryPinned=true;await storage.restore(JSON.stringify(raw),['reader']);expect((await storage.settings()).recordSummaryPinned).toBe(false);
  const excluded=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));await storage.restore(JSON.stringify(excluded));expect((await storage.settings()).recordSummaryPinned).toBe(false);
});
it('rejects invalid pin flags before importing records',async()=>{
  await put(true);await storage.put('records',records[0].id,records[0]);const raw=JSON.parse(await storage.backup());raw.records[0].seconds=999;
  for(const flag of [null,0,'false']){raw.settings.recordSummaryPinned=flag;await expect(storage.restore(JSON.stringify(raw))).rejects.toThrow('统计卡片');}
  expect(await storage.all('records')).toEqual([records[0]]);expect((await storage.settings()).recordSummaryPinned).toBe(true);
});
