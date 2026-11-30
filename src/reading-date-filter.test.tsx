import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,expect,it,vi} from 'vitest';
import {ReadingRecords,type ReadingRecordView} from './ReadingRecords';
import {DEFAULT_SETTINGS,type ReadingRecord,type Settings} from './model';
import {localReadingDate,readingRecordsOnDate,readingRecordRows} from './reading-records';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import * as storage from './storage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const rec=(id:string,date:string|number,seconds:number,name=id,author:string|undefined='Public'):ReadingRecord=>({id,bookId:id,bookName:name,author,chapter:'Public chapter',started:typeof date==='number'?date:+new Date(date),seconds});
const records=[
  rec('a1','2026-11-30T00:00',.25,'Atlas'),rec('a2','2026-11-30T23:59:59',.5,'Atlas'),
  rec('a3','2026-12-01T00:00',40,'Atlas'),rec('b','2026-11-30T12:00',20,'Atlas','Other'),
  rec('zero','2026-11-30T18:00',0,'Zero'),rec('unknown',0,100,'Unknown'),
];
let dispose:(()=>Promise<void>)|undefined;
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();});
it('filters raw local sessions before grouping and preserves fractional and zero duration',()=>{
  const snapshot=structuredClone(records),chosen=readingRecordsOnDate(records,'2026-11-30');
  expect(chosen.map(x=>x.id)).toEqual(['a1','a2','b','zero']);
  expect(readingRecordRows(chosen,[]).map(x=>[x.name,x.author,x.seconds])).toEqual([['Atlas','Public',.75],['Zero','Public',0],['Atlas','Other',20]]);
  expect(records).toEqual(snapshot);
});
it('keeps the full duration with the start day for a session crossing midnight',()=>{
  const r=rec('midnight','2026-11-30T23:59:59',3600);
  expect(readingRecordsOnDate([r],'2026-11-30')).toEqual([r]);expect(readingRecordsOnDate([r],'2026-12-01')).toEqual([]);
});
it.each(['2024-02-29','2024-03-10','2024-11-03'])('uses local date components across %s and adjacent midnight',day=>{
  const a=rec('a',day+'T00:00:01',1),b=rec('b',day+'T23:59:59',2),next=new Date(b.started);next.setDate(next.getDate()+1);
  expect(readingRecordsOnDate([a,b,rec('next',+next,3)],day)).toEqual([a,b]);expect(localReadingDate(new Date(a.started))).toBe(day);
});
it('excludes unreliable start dates and non-finite or negative duration',()=>{
  const bad=[rec('unknown',0,3),rec('nan',NaN,4),rec('inf',Infinity,2),rec('out',9e18,1),...[-1,Infinity,NaN].map((s,i)=>rec('bad'+i,'2026-11-30T12:00',s))];
  expect(readingRecordsOnDate(bad,'2026-11-30')).toEqual([]);expect(readingRecordsOnDate(records,'2024-02-30')).toEqual([]);
});
it('retains displayed identity grouping and distinct unknown-author copies after date filtering',()=>{
  const rows=[{...rec('renamed','2026-11-30T12:00',1),display:{name:'Shown',author:'Public'}},rec('pair','2026-11-30T13:00',2,'Shown'),{...rec('u1','2026-11-30T14:00',3,'Unknown'),author:undefined},{...rec('u2','2026-11-30T15:00',4,'Unknown'),author:undefined}];
  const result=readingRecordRows(readingRecordsOnDate(rows,'2026-11-30'),[]);
  expect(result).toHaveLength(3);expect(result.find(r=>r.name==='Shown')?.seconds).toBe(3);expect(new Set(result.map(r=>r.key)).size).toBe(3);
});
async function view({initial=records,simple=false,returnView,onOpen}:{initial?:ReadingRecord[];simple?:boolean;returnView?:ReadingRecordView;onOpen?:(row:any,v:ReadingRecordView)=>Promise<void>}={}) {
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  const save=vi.fn(),open=vi.fn(onOpen??(async()=>{})),clear=vi.fn(async()=>0),removeBook=vi.fn(async()=>0),removeSelected=vi.fn(async()=>0),editBook=vi.fn(async()=>({count:0,matched:0}));
  let update!:(rs:ReadingRecord[])=>void;
  function Host(){const [data,setData]=useState(initial),[prefs,setPrefs]=useState<Settings>({...DEFAULT_SETTINGS,readRecordSort:'name',readRecordSimpleLayout:simple,readingRecordEnabled:false});update=setData;return <ReadingRecords records={data} books={[]} prefs={prefs} save={p=>{save(p);setPrefs(p);}} open={open} clear={clear} removeBook={removeBook} removeSelected={removeSelected} editBook={editBook} returnView={returnView} close={()=>{}}/>;}
  await act(async()=>root.render(<Host/>));dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const btn=(s:string)=>[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.ariaLabel===s||b.textContent?.replace('✓','')===s)!;
  const click=async(s:string)=>act(async()=>{expect(btn(s)).toBeDefined();btn(s).click();});
  const input=async(selector:string,value:string)=>act(async()=>{const el=host.querySelector<HTMLInputElement>(selector)!;expect(el).not.toBeNull();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));});
  const search=(s:string)=>input('[type=search]',s),date=(s:string)=>input('.record-day-form input',s);
  const editDate=async(s:string)=>{await click('阅读记录菜单');await click('按日期筛选');await date(s);};
  const apply=async(s:string)=>{await editDate(s);await click('应用日期筛选');};
  const esc=()=>act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
  const names=()=>[...host.querySelectorAll('.reading-record-text h3')].map(x=>x.textContent);
  const summary=()=>host.querySelector('.record-overview')!.textContent;
  return {host,btn,click,input,search,date,editDate,apply,esc,names,summary,save,open,clear,removeBook,removeSelected,editBook,update:async(rs:ReadingRecord[])=>act(async()=>update(rs))};
}
it.each([false,true])('intersects search and day, and restores full-library summary on clear (simple=%s)',async simple=>{
  const v=await view({simple});await v.search('Public');await v.apply('2026-11-30');
  expect(v.names()).toEqual(['Atlas','Zero']);expect(v.summary()).toContain('2 本书当日阅读时长 不足 1 秒');expect(v.host.textContent).toContain('当前 2 / 3 本（当日）');
  await v.search('Other');expect(v.names()).toEqual(['Atlas']);expect(v.summary()).toContain('20 秒');
  await v.click('清除日期筛选');expect(v.names()).toEqual(['Atlas']);expect(v.summary()).toContain('4 本书总阅读时长 2 分钟 40 秒');expect(document.activeElement).toBe(v.host.querySelector('[type=search]'));expect(v.save).not.toHaveBeenCalled();
});
it('does not apply an edited date until submitted and cancel restores the menu focus',async()=>{
  const v=await view();await v.editDate('2026-11-30');expect(v.names()).toHaveLength(4);await v.click('取消');
  expect(v.host.querySelector('.record-day-active')).toBeNull();expect(document.activeElement?.ariaLabel).toBe('阅读记录菜单');
  await v.apply('2026-12-01');await v.editDate('2026-11-30');await v.esc();expect(v.summary()).toContain('40 秒');expect(v.host.querySelector('.record-day-active')?.textContent).toContain('2026-12-01');
});
it('submits the date displayed by the native picker even when no React change was delivered',async()=>{
  const v=await view();await v.apply('2026-11-30');await v.click('阅读记录菜单');await v.click('按日期筛选');
  const input=v.host.querySelector<HTMLInputElement>('.record-day-form input')!;input.value='2026-12-01';
  await v.click('应用日期筛选');expect(v.host.querySelector('.record-day-active')?.textContent).toContain('2026-12-01');expect(v.summary()).toContain('40 秒');
  await v.click('阅读记录菜单');await v.click('按日期筛选');v.host.querySelector<HTMLInputElement>('.record-day-form input')!.value='';
  await v.click('应用日期筛选');expect(v.host.querySelector('.record-day-form')).not.toBeNull();expect(v.summary()).toContain('40 秒');
});
it('reports empty dates and search misses separately without hiding date controls',async()=>{
  const v=await view();await v.apply('2026-11-29');expect(v.names()).toEqual([]);expect(v.host.textContent).toContain('当日没有阅读记录');expect(v.summary()).toContain('0 本书当日阅读时长 0 秒');
  await v.apply('2026-11-30');await v.search('Absent');expect(v.host.textContent).toContain('当日没有匹配的阅读记录');expect(v.summary()).toContain('0 本书');expect(v.btn('清除日期筛选').disabled).toBe(false);
});
it('allows an empty-library day filter without creating data or mutation calls',async()=>{
  const v=await view({initial:[]});await v.apply('2024-02-29');expect(v.host.textContent).toContain('当日没有阅读记录');await v.click('清除日期筛选');expect(v.host.textContent).toContain('还没有阅读记录');expect(v.save).not.toHaveBeenCalled();
});
it('disables all group edits and deletion until the date filter has been cleared',async()=>{
  const v=await view();await v.apply('2026-11-30');
  for(const prefix of ['编辑','删除']){const label=prefix+'《Atlas》 · Public的阅读记录';expect(v.btn(label).disabled).toBe(true);await v.click(label);}
  await v.click('阅读记录菜单');expect(v.btn('清除全部阅读记录').disabled).toBe(true);await v.click('清除全部阅读记录');await v.esc();
  for(const f of [v.editBook,v.removeBook,v.clear])expect(f).not.toHaveBeenCalled();
  await v.click('清除日期筛选');await v.click('删除《Atlas》 · Public的阅读记录');expect(v.host.textContent).toContain('全部阅读记录');await v.click('取消');expect(v.removeBook).not.toHaveBeenCalled();
});
it('retains hidden selected groups across date changes while blocking bulk deletion',async()=>{
  const v=await view();await v.click('阅读记录菜单');await v.click('多选记录');await v.click('选择《Unknown》 · Public');await v.apply('2026-11-30');
  expect(v.host.textContent).toContain('已选 1 本，其中 1 本不在当前结果');await v.click('全选当前');expect(v.host.textContent).toContain('已选 4 本，其中 1 本不在当前结果');
  expect(v.btn('删除所选').disabled).toBe(true);await v.click('删除所选');expect(v.removeSelected).not.toHaveBeenCalled();await v.click('反选当前');
  await v.click('清除日期筛选');expect(v.btn('选择《Unknown》 · Public').getAttribute('aria-checked')).toBe('true');expect(v.btn('删除所选').disabled).toBe(false);
  await v.click('删除所选');expect(v.host.querySelector('.record-delete-selection')?.textContent).toContain('Unknown');await v.click('取消');expect(v.removeSelected).not.toHaveBeenCalled();
});
it('keeps date and query through sorting and layout changes and updates daily data live',async()=>{
  const v=await view();await v.apply('2026-11-30');await v.search('Public');await v.click('阅读记录菜单');await v.click('按阅读时长排序');expect(v.names()).toEqual(['Atlas','Zero']);
  await v.click('阅读记录菜单');await v.click('简洁布局');expect(v.host.querySelectorAll('article.simple')).toHaveLength(2);expect(v.summary()).toContain('不足 1 秒');
  await v.update([...records,rec('added','2026-11-30T20:00',2,'Zero')]);expect(v.names()).toEqual(['Zero','Atlas']);expect(v.summary()).toContain('2 秒');
  expect(v.save).toHaveBeenCalledTimes(2);expect(v.host.querySelector('.record-day-active')?.textContent).toContain('2026-11-30');
});
it('keeps heatmap inspection read-only and filters only on the explicit date action',async()=>{
  const v=await view();await v.search('Public');await v.click('阅读记录菜单');await v.click('阅读热图');
  await v.input('.reading-heatmap input','2026-11-30');expect(v.names()).toHaveLength(3);expect(v.host.querySelector('.record-day-active')).toBeNull();
  await v.click('时长');await v.click('筛选此日记录');expect(v.names()).toEqual(['Atlas','Zero']);expect(v.host.querySelector('[aria-label="阅读热图"]')).toBeNull();
  expect(v.host.querySelector('.record-day-active')?.textContent).toContain('2026-11-30');expect(v.save).not.toHaveBeenCalled();
});
it('keeps both heatmap and overview whole-library while a list date is active',async()=>{
  const v=await view();await v.apply('2026-11-30');await v.search('Zero');await v.click('阅读记录菜单');await v.click('阅读热图');
  expect(v.host.querySelector('output')?.textContent).toBe('2026年12月1日：1 次');await v.esc();await v.click('阅读统计概览');await v.click('总');
  expect(v.host.querySelector('[aria-label="热图指标"]')).toBeNull();expect(v.host.querySelector('.heat-apply-day')).toBeNull();expect(v.host.querySelector('.reading-period-totals dd')?.textContent).toBe('2 分钟 40 秒');
  await v.esc();expect(v.names()).toEqual(['Zero']);expect(v.host.querySelector('.record-day-active')?.textContent).toContain('2026-11-30');
});
it('passes and restores date, search, scroll and row focus through ordinary navigation',async()=>{
  const v=await view();await v.apply('2026-11-30');await v.search('Public');const list=v.host.querySelector<HTMLElement>('.record-list-scroll')!;list.scrollTop=83;
  await v.click('打开《Atlas》 · Public');expect(v.open.mock.calls[0][1]).toEqual({key:'["Atlas","Public"]',query:'Public',day:'2026-11-30',scrollTop:83});
  const saved=v.open.mock.calls[0][1];await dispose!();dispose=undefined;const back=await view({returnView:saved});
  expect(back.names()).toEqual(['Atlas','Zero']);expect(back.host.querySelector('.record-list-scroll')?.scrollTop).toBe(83);expect(document.activeElement?.ariaLabel).toBe('打开《Atlas》 · Public');
});
it('carries the list date and hidden selection through overview ranking navigation',async()=>{
  const v=await view();await v.click('阅读记录菜单');await v.click('多选记录');await v.click('选择《Unknown》 · Public');await v.apply('2026-11-30');await v.search('Atlas');
  await v.click('阅读统计概览');await v.click('总');const rank=v.host.querySelector<HTMLButtonElement>('[data-ranking-key]')!;await act(async()=>rank.click());
  const saved=v.open.mock.calls[0][1];expect(saved.day).toBe('2026-11-30');expect(saved.query).toBe('Atlas');expect(saved.selection?.keys).toEqual(['["Unknown","Public"]']);expect(saved.overview?.period).toBe('all');
  await dispose!();dispose=undefined;const back=await view({returnView:saved});await back.esc();
  expect(back.names()).toEqual(['Atlas','Atlas']);expect(back.host.textContent).toContain('已选 1 本，其中 1 本不在当前结果');expect(back.btn('删除所选').disabled).toBe(true);
});
it('preserves the entire backup through filter actions and never stores a date preference',async()=>{
  await storage.all('records');const db=await openDB('legado-reader');for(const key of db.objectStoreNames)await db.clear(key);db.close();
  for(const r of records)await storage.put('records',r.id,r);await storage.put('settings','reader',{...DEFAULT_SETTINGS,readingRecordEnabled:false});
  const zip=await createBackupArchive(),before=await readBackupArchive(zip),v=await view();
  await v.apply('2026-11-30');await v.search('Public');await v.click('清除日期筛选');await v.apply('2024-02-29');await v.click('阅读记录菜单');await v.click('阅读热图');await v.esc();
  const viewed=await readBackupArchive(await createBackupArchive());
  for(const key of Object.keys(before).filter(k=>k!=='created'))expect(viewed[key],key).toEqual(before[key]);
  for(const fn of [v.save,v.clear,v.removeBook,v.removeSelected,v.editBook])expect(fn).not.toHaveBeenCalled();
  await storage.remove('records','a1');await storage.restoreFile(zip);const restored=await readBackupArchive(await createBackupArchive());
  for(const key of Object.keys(before).filter(k=>k!=='created'))expect(restored[key],key).toEqual(before[key]);
});
