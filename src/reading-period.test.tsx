import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,type ReadingRecord,type Settings} from './model';
import {movePeriod,periodLabel,periodRange,readingPeriodStats} from './reading-period';
import {ReadingRecords} from './ReadingRecords';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import * as storage from './storage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const date=(y:number,m:number,d:number,h=12,minute=0,sec=0)=>new Date(y,m-1,d,h,minute,sec);
const ymd=(d:Date)=>[d.getFullYear(),d.getMonth()+1,d.getDate()];
const ref=date(2024,2,29,0,1);
const rec=(id:string,start:Date|number,seconds:number,bookName='Twin Atlas',bookId=id):ReadingRecord=>({id,bookId,bookName,author:'Harbor',chapter:'Saved '+id,started:Number(start),seconds});
const records=[
  {...rec('a',date(2024,2,29,0,0),.75),display:{name:'Edited',author:'Display'}},
  {...rec('b',date(2024,2,29,23,59,59),.75,'Twin Atlas','other-copy'),display:{name:'Edited',author:'Display'}},
  rec('c',date(2024,2,28,23,59,59),7.5,'Off shelf','removed'),rec('d',date(2024,3,1,0,0),11.75,'Unowned',''),
  rec('e',date(2023,12,31),12.25),rec('missing',0,18,'No Date','gone'),
];
it('counts raw seconds once across renamed, off-shelf, unowned and same-day sessions',()=>{
  const original=structuredClone(records);
  expect(readingPeriodStats(records,'day',ref)).toMatchObject({seconds:1.5,days:1,sessions:2});
  expect(readingPeriodStats(records,'month',ref)).toMatchObject({seconds:9,days:2,sessions:3});
  expect(readingPeriodStats(records,'week',ref)).toMatchObject({seconds:20.75,days:3,sessions:4});
  expect(readingPeriodStats(records,'year',ref)).toMatchObject({seconds:20.75,days:3,sessions:4});
  expect(readingPeriodStats(records,'all',ref)).toMatchObject({seconds:51,days:4,sessions:6});expect(records).toEqual(original);
});
it('excludes invalid starts from periods and day count but retains their time in all',()=>{
  const rs=[rec('bad',9e15,4),rec('negative',-123,5),rec('zero',0,0),rec('nan',NaN,6),rec('valid zero',ref,0)];
  expect(readingPeriodStats(rs,'day',ref)).toMatchObject({seconds:0,days:1,sessions:1});
  expect(readingPeriodStats(rs,'all',ref)).toMatchObject({seconds:15,days:1,sessions:5});
  expect(readingPeriodStats(rs,'week',date(2050,1,1))).toMatchObject({seconds:0,days:0,sessions:0});
});
it('includes Monday through Sunday across years without counting adjacent midnight sessions',()=>{
  const ref=date(2025,1,1);
  const rs=[rec('outside-left',date(2024,12,29,23,59,59),20),rec('mon',date(2024,12,30,0,0),1),rec('sun',date(2025,1,5,23,59,59),2),rec('outside-right',date(2025,1,6,0,0),30)];
  expect(periodRange(ref,'week')?.map(ymd)).toEqual([[2024,12,30],[2025,1,5]]);
  expect(readingPeriodStats(rs,'week',ref)).toMatchObject({seconds:3,days:2,sessions:2});
  expect(periodLabel(ref,'week')).toBe('2024年12月30日 至 2025年1月5日');
});
it.each([[2024,1,31,1,2024,2,29],[2023,3,31,-1,2023,2,28],[2024,12,31,1,2025,1,31]])('clamps calendar month from %i-%i-%i step %i', (y,m,d,step,ny,nm,nd)=>{
  expect(ymd(movePeriod(date(y,m,d),'month',step as 1|-1))).toEqual([ny,nm,nd]);
});
it('clamps leap day on a year move, retains reference when switching, and crosses month ends by day',()=>{
  expect(ymd(movePeriod(ref,'year',1))).toEqual([2025,2,28]);expect(ymd(movePeriod(ref,'year',-1))).toEqual([2023,2,28]);
  expect(ymd(movePeriod(ref,'day',1))).toEqual([2024,3,1]);expect(movePeriod(ref,'all',-1)).toBe(ref);
  expect(periodRange(date(2024,11,30),'month')?.map(ymd)).toEqual([[2024,11,1],[2024,11,30]]);
  expect(periodRange(ref,'year')?.map(ymd)).toEqual([[2024,1,1],[2024,12,31]]);expect(periodRange(ref,'all')).toBeUndefined();
});
it('uses local calendar dates around both daylight-saving transitions instead of fixed 24-hour intervals',()=>{
  for(const [m,d] of [[3,10],[11,3]]){
    const ref=date(2024,m,d),rs=[rec('a',date(2024,m,d,0),1),rec('b',date(2024,m,d,23,59),2),rec('c',date(2024,m,d+1,0),3)];
    expect(readingPeriodStats(rs,'day',ref)).toMatchObject({seconds:3,days:1,sessions:2});expect(ymd(movePeriod(ref,'day',1))).toEqual([2024,m,d+1]);
    expect(ymd(movePeriod(ref,'week',1))).toEqual([2024,m,d+7]);
  }
});
let dispose:(()=>Promise<void>)|undefined;
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();vi.useRealTimers();});
async function view(initial=records,prefs:Settings={...DEFAULT_SETTINGS,readingRecordEnabled:false,readRecordSort:'name',readRecordSimpleLayout:false}){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),save=vi.fn(),close=vi.fn(),clear=vi.fn(),removeBook=vi.fn(),removeSelected=vi.fn(),editBook=vi.fn(),open=vi.fn();
  const render=(rs:ReadingRecord[])=>act(async()=>root.render(<ReadingRecords records={rs} books={[]} prefs={prefs} save={save} close={close} clear={clear} removeBook={removeBook} removeSelected={removeSelected} editBook={editBook} open={open}/>));
  await render(initial);dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const entry=()=>host.querySelector<HTMLButtonElement>('button[aria-label="阅读统计概览"]')!;
  const panel=()=>host.querySelector<HTMLElement>('[role="dialog"][aria-label="阅读统计概览"]')!;
  const click=(node:HTMLElement)=>act(async()=>node.click());
  const button=(p:HTMLElement,label:string)=>Array.from(p.querySelectorAll<HTMLButtonElement>('button')).find(b=>(b.getAttribute('aria-label')||b.textContent)===label)!;
  const choose=(l:string)=>click(button(panel(),l));
  const stats=()=>Array.from(panel().querySelectorAll('dd')).map(d=>d.textContent);
  const label=()=>panel().querySelector('h3')!.textContent;
  return {host,render,entry,panel,click,button,choose,stats,label,save,close,clear,removeBook,removeSelected,editBook,open};
}
it('defaults to today, switches period on the same reference, hides arrows in all, and resets on reopening',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(ref);
  const v=await view();await v.click(v.entry());expect(v.label()).toBe('2024年2月29日');expect(v.stats()).toEqual(['1 秒','1 天','1 本','0 本','0 本']);
  await v.choose('月');expect(v.label()).toBe('2024年2月');expect(v.stats()).toEqual(['9 秒','2 天','2 本','0 本','0 本']);
  await v.choose('下一周期');await v.choose('日');expect(v.label()).toBe('2024年3月29日');expect(v.panel().textContent).toContain('此周期暂无阅读记录');
  await v.choose('总');expect(v.stats()).toEqual(['51 秒','4 天','5 本','0 本','0 本']);expect(v.button(v.panel(),'上一周期')).toBeUndefined();expect(v.button(v.panel(),'下一周期')).toBeUndefined();
  await v.choose('月');expect(v.label()).toBe('2024年3月');await v.choose('上一周期');expect(v.label()).toBe('2024年2月');
  await v.choose('关闭');await v.click(v.entry());expect(v.label()).toBe('2024年2月29日');
});
it('keeps query, sort, list position and focus; the overview ignores the list filter and does not write',async()=>{
  const v=await view(),input=v.host.querySelector<HTMLInputElement>('input[type=search]')!,list=v.host.querySelector<HTMLElement>('.record-list-scroll')!;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Edited');input.dispatchEvent(new Event('input',{bubbles:true}));});
  expect(list.querySelectorAll('article')).toHaveLength(1);list.scrollTop=190;
  await v.click(v.entry());await v.choose('总');expect(v.stats()).toEqual(['51 秒','4 天','5 本','0 本','0 本']);
  await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
  expect(v.panel()).toBeNull();expect(v.close).not.toHaveBeenCalled();expect(input.value).toBe('Edited');expect(list.scrollTop).toBe(190);expect(document.activeElement).toBe(v.entry());
  await v.click(v.button(v.host,'阅读记录菜单'));expect(v.host.querySelector('[role=menuitemradio][aria-checked=true]')?.textContent).toContain('按书名排序');
  for(const fn of [v.save,v.open,v.clear,v.removeBook,v.removeSelected,v.editBook])expect(fn).not.toHaveBeenCalled();
});
it('preserves active multi-selection while opening and closing the overview',async()=>{
  const v=await view();await v.click(v.button(v.host,'阅读记录菜单'));await v.click(v.button(v.host,'多选记录'));
  const row=v.host.querySelector<HTMLButtonElement>('[data-record-key]')!;await v.click(row);expect(row.getAttribute('aria-checked')).toBe('true');
  await v.click(v.entry());await v.choose('年');await v.choose('关闭');expect(row.getAttribute('aria-checked')).toBe('true');expect(v.removeSelected).not.toHaveBeenCalled();
});
it('responds to live records and formats the unrounded sum using the existing duration settings',async()=>{
  const v=await view([],{...DEFAULT_SETTINGS,recordDurationUseDays:true,recordDurationShowSeconds:false});await v.click(v.entry());await v.choose('总');
  expect(v.panel().textContent).toContain('此周期暂无阅读记录');await v.render([rec('long',ref,90059.75),rec('more',ref,.5)]);
  expect(v.stats()).toEqual(['1 天 1 小时 1 分钟','1 天','1 本','0 本','0 本']);expect(v.panel().textContent).not.toContain('此周期暂无阅读记录');
});
it('leaves the full app ZIP unchanged when viewed and rebuilds all totals after restore',async()=>{
  await storage.all('records');const db=await openDB('legado-reader');for(const n of db.objectStoreNames)await db.clear(n);db.close();
  for(const r of records)await storage.put('records',r.id,r);await storage.put('settings','reader',{...DEFAULT_SETTINGS,readingRecordEnabled:false});
  const zip=()=>createBackupArchive(),before=await zip(),original=await readBackupArchive(before),v=await view(await storage.all<ReadingRecord>('records'));
  await v.click(v.entry());await v.choose('总');await v.choose('周');await v.choose('上一周期');await v.choose('关闭');
  const seen=await readBackupArchive(await zip());for(const k of Object.keys(original).filter(k=>k!=='created'))expect(seen[k],k).toEqual(original[k]);
  await storage.remove('records','missing');await storage.restore(JSON.stringify(await readBackupArchive(before)));
  const restored=await readBackupArchive(await zip());for(const k of Object.keys(original).filter(k=>k!=='created'))expect(restored[k],k).toEqual(original[k]);
  await v.render(restored.records);await v.click(v.entry());await v.choose('总');expect(v.stats()).toEqual(['51 秒','4 天','5 本','0 本','0 本']);
});
