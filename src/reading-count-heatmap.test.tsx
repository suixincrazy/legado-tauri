import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,type ReadingRecord} from './model';
import {heatmapLevel,heatmapPage,readingHeatmap} from './reading-heatmap';
import {ReadingHeatmap} from './ReadingHeatmap';
import {ReadingRecords} from './ReadingRecords';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import * as storage from './storage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const ordinal=(s:string)=>Date.parse(s+'T00:00:00Z')/86400000;
const record=(id:string,date:string|number,seconds=1):ReadingRecord=>({id,bookId:id,bookName:id,author:'Public',chapter:'Public',started:typeof date==='number'?date:+new Date(date),seconds});
const records=[record('first','2026-11-30T00:01',.25),{...record('second','2026-11-30T23:59:59',.5),bookId:'first',bookName:'first'},record('zero','2026-12-01T12:00',0),record('max','2026-12-02T12:00',100),record('unknown',0,900)];
it('counts each raw dated session including zero and repeated titles without changing duration totals',()=>{
  const before=structuredClone(records),d=readingHeatmap(records)!;
  expect([...d.counts]).toEqual([[ordinal('2026-11-30'),2],[ordinal('2026-12-01'),1],[ordinal('2026-12-02'),1]]);
  expect(d.maxCount).toBe(2);expect([...d.daily]).toEqual([[ordinal('2026-11-30'),.75],[ordinal('2026-12-01'),0],[ordinal('2026-12-02'),100]]);expect(d.max).toBe(100);expect(records).toEqual(before);
});
it('uses separate maxima for times and counts and puts exact count quartiles in the next level',()=>{
  const rs=[record('max-time','2026-11-01T12:00',1000),...Array.from({length:8},(_,i)=>record('count'+i,'2026-11-02T12:00',0))];
  const d=readingHeatmap(rs)!;expect(d.maxCount).toBe(8);expect(d.max).toBe(1000);
  expect([0,1,2,3,4,5,6,7,8].map(v=>heatmapLevel(v,d.maxCount))).toEqual([0,1,2,2,3,3,4,4,4]);
});
it('excludes unreliable starts and invalid durations consistently from both metrics',()=>{
  const rs=[record('zero',0),record('bad',NaN),record('infinite-start',Infinity),record('negative','2026-11-30T12:00',-1),record('nan','2026-11-30T12:00',NaN),record('infinite','2026-11-30T12:00',Infinity)];
  expect(readingHeatmap(rs)).toBeUndefined();
});
it.each(['2024-02-29','2024-03-10','2024-11-03'])('assigns both counts and full duration by local start at %s',date=>{
  const d=readingHeatmap([record('first',date+'T00:00:01',1),record('last',date+'T23:59:59',100000)])!;
  expect([...d.counts]).toEqual([[ordinal(date),2]]);expect(d.daily.get(ordinal(date))).toBe(100001);
});
it('keeps unknown-date time outside the calendar and distinguishes zero time from zero count',()=>{
  const d=readingHeatmap([record('zero','2026-11-30T12:00',0),record('unknown',0,100)])!;
  expect(d.max).toBe(0);expect(d.maxCount).toBe(1);expect(d.counts.get(ordinal('2026-11-30'))).toBe(1);expect(d.counts.has(ordinal('2026-11-29'))).toBe(false);
});
it('recomputes maximum count when an entire book group is removed and rebuilds after restore',()=>{
  const rs=[...records,...Array.from({length:4},(_,i)=>record('extra'+i,'2026-12-02T12:00',0))];
  expect(readingHeatmap(rs)?.maxCount).toBe(5);expect(readingHeatmap(records.filter(r=>r.id!=='max'))?.maxCount).toBe(2);expect(readingHeatmap(rs)?.maxCount).toBe(5);
});
it('keeps count maps and rendered page allocation bounded over a very long date range',()=>{
  const d=readingHeatmap([record('old',1),record('future',Date.UTC(90000,0,1))])!;
  expect(d.counts.size).toBe(2);expect(d.maxCount).toBe(1);expect(heatmapPage(d.start,d.end,d.end).weeks).toHaveLength(26);
});

let dispose:(()=>Promise<void>)|undefined;
afterEach(async()=>{await dispose?.();dispose=undefined;});
async function mount(items=records,preferences=DEFAULT_SETTINGS,list=false){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),save=vi.fn(),close=vi.fn(),open=vi.fn(),clear=vi.fn(),removeBook=vi.fn(),removeSelected=vi.fn(),editBook=vi.fn();
  const render=(rs=items,prefs=preferences)=>act(async()=>root.render(list?<ReadingRecords records={rs} books={[]} prefs={prefs} save={save} close={close} open={open} clear={clear} removeBook={removeBook} removeSelected={removeSelected} editBook={editBook}/>:<ReadingHeatmap records={rs} prefs={prefs} switchable/>));
  await render();dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const choose=(label:string)=>act(async()=>[...host.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.textContent)===label)!.click());
  const input=()=>host.querySelector<HTMLInputElement>('input[type=date]')!;
  const date=async(s:string)=>act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input(),s);input().dispatchEvent(new Event('input',{bubbles:true}));});
  const read=()=>host.querySelector('output')?.textContent;
  const cell=(s:string)=>host.querySelector('[data-heat-day="'+ordinal(s)+'"]')!;
  const escape=()=>act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
  return {host,render,choose,input,date,read,cell,escape,save,close,open,clear,removeBook,removeSelected,editBook};
}
it('starts with count and exposes a selected metric, unit-specific labels and useful readout',async()=>{
  const v=await mount();expect(v.read()).toBe('2026年12月2日：1 次');
  expect(v.host.querySelector('[aria-label="热图指标"] button[aria-pressed=true]')?.textContent).toBe('次数');
  expect(v.host.querySelector('.heat-legend')?.getAttribute('aria-label')).toBe('次数从少到多，共五级');
  await v.date('2026-11-30');expect(v.read()).toBe('2026年11月30日：2 次');expect(v.cell('2026-11-30').getAttribute('aria-label')).toBe(v.read());
});
it('switches metrics without moving the inspected date, horizontal position or keyboard focus',async()=>{
  const v=await mount();await v.date('2026-12-01');
  const box=v.host.querySelector<HTMLElement>('.heat-scroller')!;box.scrollLeft=37;
  await act(async()=>box.dispatchEvent(new Event('scroll',{bubbles:true})));
  const time=[...v.host.querySelectorAll('button')].find(b=>b.textContent==='时长')!;time.focus();await v.choose('时长');
  expect(v.input().value).toBe('2026-12-01');expect(box.scrollLeft).toBe(37);expect(document.activeElement).toBe(time);expect(v.read()).toBe('2026年12月1日：0 秒');expect(v.cell('2026-12-01').getAttribute('data-level')).toBe('0');
  await v.choose('次数');expect(v.read()).toBe('2026年12月1日：1 次');expect(v.cell('2026-12-01').getAttribute('data-level')).toBe('3');
});
it('supports date navigation and live changes with different count and time preferences',async()=>{
  const v=await mount(records,{...DEFAULT_SETTINGS,recordDurationShowSeconds:false});
  await v.choose('查看前一天的热图次数');expect(v.read()).toBe('2026年12月1日：1 次');
  await v.choose('时长');expect(v.read()).toBe('2026年12月1日：0 分钟');await v.choose('查看前一天的热图时长');expect(v.read()).toBe('2026年11月30日：不足 1 分钟');
  await v.choose('次数');await v.render(records.filter(r=>r.id!=='second'));expect(v.read()).toBe('2026年11月30日：1 次');
});
it.each([{label:'empty',items:[]},{label:'unknown',items:[records[4]]}])('offers both modes with a clear empty state for $label records',async({items})=>{
  const v=await mount(items);expect(v.host.textContent).toContain('暂无有日期的阅读记录');expect(v.host.querySelector('[data-heat-day]')).toBeNull();
  await v.choose('时长');expect(v.host.textContent).toContain('暂无有日期的阅读记录');expect(v.read()).toBeUndefined();
});
it('preserves the list search, sorting, position and menu focus while showing unfiltered library data',async()=>{
  const v=await mount(records,{...DEFAULT_SETTINGS,readRecordSort:'name'},true);
  const q=v.host.querySelector<HTMLInputElement>('input[type=search]')!,list=v.host.querySelector<HTMLElement>('.record-list-scroll')!;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(q,'unknown');q.dispatchEvent(new Event('input',{bubbles:true}));});list.scrollTop=187;
  await v.choose('阅读记录菜单');await v.choose('阅读热图');expect(v.read()).toBe('2026年12月2日：1 次');await v.date('2026-11-30');await v.choose('时长');
  await v.escape();expect(q.value).toBe('unknown');expect(list.scrollTop).toBe(187);expect(document.activeElement?.getAttribute('aria-label')).toBe('阅读记录菜单');expect(v.close).not.toHaveBeenCalled();
  await v.choose('阅读记录菜单');expect(v.host.querySelector('[role=menuitemradio][aria-checked=true]')?.textContent).toContain('按书名排序');
  await v.choose('阅读热图');expect(v.read()).toBe('2026年12月2日：1 次');for(const fn of [v.save,v.open,v.clear,v.removeBook,v.removeSelected,v.editBook])expect(fn).not.toHaveBeenCalled();
});
it('retains checked records when the read-only heatmap is opened during multi-selection',async()=>{
  const v=await mount(records,DEFAULT_SETTINGS,true);await v.choose('阅读记录菜单');await v.choose('多选记录');
  const row=v.host.querySelector<HTMLButtonElement>('[data-record-key]')!;await act(async()=>row.click());expect(row.getAttribute('aria-checked')).toBe('true');
  await v.choose('阅读记录菜单');await v.choose('阅读热图');await v.choose('时长');await v.escape();
  expect(row.getAttribute('aria-checked')).toBe('true');expect(v.removeSelected).not.toHaveBeenCalled();expect(v.close).not.toHaveBeenCalled();
});
it('leaves the overview fixed on time after closing the count panel',async()=>{
  const v=await mount(records,DEFAULT_SETTINGS,true);await v.choose('阅读记录菜单');await v.choose('阅读热图');await v.escape();await v.choose('阅读统计概览');
  expect(v.host.querySelector('[aria-label="全库阅读时长热图"]')).not.toBeNull();expect(v.host.querySelector('[aria-label="热图指标"]')).toBeNull();expect(v.read()).toBe('2026年12月2日：1 分钟 40 秒');
});
it('has a single modal keyboard scope and returns focus without invoking the outer close handler',async()=>{
  const v=await mount(records,DEFAULT_SETTINGS,true);await v.choose('阅读记录菜单');await v.choose('阅读热图');
  const dialog=v.host.querySelector('[role=dialog][aria-label="阅读热图"]')!,first=dialog.querySelector('button')!,last=[...dialog.querySelectorAll('button:not(:disabled),input')].at(-1)! as HTMLElement;
  last.focus();await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true})));expect(document.activeElement).toBe(first);
  await v.escape();expect(v.host.querySelector('[aria-label="阅读热图"]')).toBeNull();expect(document.activeElement?.getAttribute('aria-label')).toBe('阅读记录菜单');expect(v.close).not.toHaveBeenCalled();
});
it('keeps the complete archive unchanged through viewing and rebuilds deleted counts after ZIP restore',async()=>{
  await storage.all('records');const db=await openDB('legado-reader');for(const n of db.objectStoreNames)await db.clear(n);db.close();
  for(const r of records)await storage.put('records',r.id,r);await storage.put('settings','reader',{...DEFAULT_SETTINGS,readingRecordEnabled:false});
  const zip=await createBackupArchive(),before=await readBackupArchive(zip),v=await mount(await storage.all<ReadingRecord>('records'),DEFAULT_SETTINGS,true);
  await v.choose('阅读记录菜单');await v.choose('阅读热图');await v.date('2026-11-30');await v.choose('时长');await v.choose('次数');
  const seen=await readBackupArchive(await createBackupArchive());for(const k of Object.keys(before).filter(k=>k!=='created'))expect(seen[k],k).toEqual(before[k]);
  await storage.remove('records','second');await v.render(await storage.all('records'));expect(v.read()).toBe('2026年11月30日：1 次');
  await storage.restoreFile(zip);const restored=await readBackupArchive(await createBackupArchive());for(const k of Object.keys(before).filter(k=>k!=='created'))expect(restored[k],k).toEqual(before[k]);
  await v.render(restored.records);expect(v.read()).toBe('2026年11月30日：2 次');
});
