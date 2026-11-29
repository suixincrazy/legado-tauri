import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,newBook,type ReadingRecord} from './model';
import {ReadingRecords} from './ReadingRecords';
import {trackReaderTime} from './reader-time';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';

const book=newBook('Public Atlas','txt',[{title:'First',content:'Public body'},{title:'Second',content:'More'}],'Public Author');
const old:ReadingRecord={id:'old',bookId:book.id,bookName:book.name,chapter:'First',started:1,seconds:12};
const records=()=>storage.all<ReadingRecord>('records');
beforeEach(async()=>{await records();const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();});
afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();});
function clock(initiallyHidden=false){
  vi.useFakeTimers();let hidden=initiallyHidden;
  vi.spyOn(document,'hidden','get').mockImplementation(()=>hidden);
  const write=vi.fn<(row:ReadingRecord)=>void>(),progress=vi.fn();
  const start=(enabled:boolean)=>trackReaderTime(book,'First',enabled,write,progress);
  const visible=(show:boolean)=>{hidden=!show;document.dispatchEvent(new Event('visibilitychange'));};
  return {write,progress,start,visible,advance:(ms:number)=>vi.advanceTimersByTime(ms),latest:()=>write.mock.lastCall?.[0]};
}
it('keeps progress ticking and saving on hide with recording disabled, including after clear',async()=>{
  await storage.put('records',old.id,old);const f=clock(),stop=f.start(false);
  f.advance(11000);f.visible(false);window.dispatchEvent(new Event('pagehide'));stop();
  expect(f.progress.mock.calls.length).toBeGreaterThanOrEqual(3);expect(f.write).not.toHaveBeenCalled();
  vi.useRealTimers();expect(await records()).toEqual([old]);await storage.clearReadingRecords();expect(await records()).toEqual([]);
});
it('flushes a short foreground read once on exit, and cancels all listeners and ticks',()=>{
  const f=clock(),stop=f.start(true);f.advance(2600);stop();stop();f.advance(10000);f.visible(false);
  expect(f.write).toHaveBeenCalledTimes(1);expect(f.latest()).toMatchObject({bookName:book.name,seconds:2});expect(f.progress).not.toHaveBeenCalled();
});
it('resumes with a new ID without charging the disabled interval or rewriting old snapshots',()=>{
  const f=clock();let stop=f.start(true);f.advance(7200);stop();const first=f.latest()!;expect(first.seconds).toBe(7);
  stop=f.start(false);f.advance(60000);stop();expect(f.latest()).toBe(first);
  stop=f.start(true);f.advance(5100);stop();expect(f.latest()!.id).not.toBe(first.id);expect(f.latest()!.seconds).toBe(5);expect(first.seconds).toBe(7);
});
it('excludes a hidden interval and accounts for fractional visible time across events',()=>{
  const f=clock(),stop=f.start(true);f.advance(1750);f.visible(false);expect(f.latest()!.seconds).toBe(1);
  f.advance(30000);expect(f.write).toHaveBeenCalledTimes(1);f.visible(true);f.advance(1300);stop();expect(f.latest()!.seconds).toBe(3);
});
it('does not start a hidden reader or charge a frozen page until pageshow',()=>{
  const f=clock(true),stop=f.start(true);f.advance(29000);expect(f.write).not.toHaveBeenCalled();f.visible(true);f.advance(2000);
  window.dispatchEvent(new Event('pagehide'));f.advance(20000);expect(f.latest()!.seconds).toBe(2);
  window.dispatchEvent(new Event('pageshow'));f.advance(1500);stop();expect(f.latest()!.seconds).toBe(3);
});
it('starts enabled without a saved flag and persists an explicit false across reopening',async()=>{
  expect((await storage.settings()).readingRecordEnabled).toBe(true);
  await storage.put('settings','reader',{readRecordSort:'name'});expect((await storage.settings()).readingRecordEnabled).toBe(true);
  await storage.put('settings','reader',{...await storage.settings(),readingRecordEnabled:false});
  const reopened=await openDB('legado-reader');expect(await reopened.get('settings','reader')).toMatchObject({readingRecordEnabled:false,readRecordSort:'name'});reopened.close();
});
it('restores on/off independently of history and preserves local consent if a backup has no setting',async()=>{
  await storage.put('records',old.id,old);const pref=async(on:boolean)=>storage.put('settings','reader',{...DEFAULT_SETTINGS,readingRecordEnabled:on});
  await pref(false);const off=await readBackupArchive(await createBackupArchive());expect(off.settings.readingRecordEnabled).toBe(false);
  await pref(true);const on=await readBackupArchive(await createBackupArchive({...defaultContent,history:false}));expect(on.records).toEqual([]);
  await storage.restore(JSON.stringify(off));expect((await storage.settings()).readingRecordEnabled).toBe(false);
  const missing=structuredClone(on);delete missing.settings.readingRecordEnabled;await storage.restore(JSON.stringify(missing));expect((await storage.settings()).readingRecordEnabled).toBe(false);
  await storage.restore(JSON.stringify(on));expect((await storage.settings()).readingRecordEnabled).toBe(true);expect(await records()).toEqual([old]);
});
it('honors excluded or ignored reader settings and rejects invalid flags before applying records',async()=>{
  await storage.put('records',old.id,old);await storage.put('settings','reader',{...DEFAULT_SETTINGS,readingRecordEnabled:false});
  const omitted=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false})),full=JSON.parse(await storage.backup());full.settings.readingRecordEnabled=true;
  await storage.restore(JSON.stringify(omitted));await storage.restore(JSON.stringify(full),['reader']);expect((await storage.settings()).readingRecordEnabled).toBe(false);
  for(const invalid of [0,'false',null]){const bad=structuredClone(full);bad.settings.readingRecordEnabled=invalid;bad.records[0].seconds=999;await expect(storage.restore(JSON.stringify(bad))).rejects.toThrow('阅读记录开关');}
  expect((await storage.settings()).readingRecordEnabled).toBe(false);expect(await records()).toEqual([old]);
});
it('toggles from the records menu in an empty library without enabling the separate clear action',async()=>{
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;const host=document.createElement('div');document.body.append(host);
  const root=createRoot(host),save=vi.fn(),clear=vi.fn(async()=>0);
  const render=(enabled?:boolean)=>act(async()=>root.render(<ReadingRecords removeSelected={async()=>0} editBook={async()=>({matched:0,count:0})} open={async()=>{}} removeBook={async()=>0} records={[]} books={[book]} prefs={{...DEFAULT_SETTINGS,readingRecordEnabled:enabled}} save={save} clear={clear} close={()=>{}}/>));
  const menu=()=>act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="阅读记录菜单"]')!.click());
  const toggle=()=>[...host.querySelectorAll<HTMLButtonElement>('[role=menuitemcheckbox]')].find(b=>b.textContent?.startsWith('开启阅读记录'))!;
  try{await render();await menu();expect(toggle().getAttribute('aria-checked')).toBe('true');await act(async()=>toggle().click());
    expect(save).toHaveBeenLastCalledWith({...DEFAULT_SETTINGS,readingRecordEnabled:false});await render(false);await menu();expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(host.querySelector<HTMLButtonElement>('[role=menuitem]')!.disabled).toBe(true);await act(async()=>toggle().click());
    expect(save).toHaveBeenLastCalledWith({...DEFAULT_SETTINGS,readingRecordEnabled:true});expect(clear).not.toHaveBeenCalled();
  }finally{await act(async()=>root.unmount());host.remove();}
});
