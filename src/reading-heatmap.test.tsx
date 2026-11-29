import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,type ReadingRecord} from './model';
import {heatmapDate,heatmapLevel,heatmapPage,readingHeatmap} from './reading-heatmap';
import {ReadingPeriodOverview} from './ReadingPeriodOverview';
import type {ReadingPeriodView} from './reading-period';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const ordinal=(iso:string)=>Date.parse(iso+'T00:00:00Z')/86400000;
const record=(id:string,s:string|number,seconds:number):ReadingRecord=>({id,bookId:id,bookName:'Shelf '+id,author:'Public',chapter:'Open',seconds,started:typeof s==='string'?new Date(s).getTime():s});
const records=[record('a','2024-03-31T23:59:58',.25),record('b','2024-03-31T01:00',.5),record('late','2027-01-01T12:00',100),record('unknown',0,900)];
it('accumulates fractions by local start date, ignores unknown dates and leaves source records unchanged',()=>{
  const copy=structuredClone(records),m=readingHeatmap(records)!;
  expect([...m.daily]).toEqual([[ordinal('2024-03-31'),.75],[ordinal('2027-01-01'),100]]);
  expect(m.max).toBe(100);expect(records).toEqual(copy);expect(heatmapDate(m.end).value).toBe('2027-01-01');
});
it.each([['2024-03-31','2024-02-29'],['2025-03-31','2025-02-28'],['2026-01-01','2025-12-01']])('clamps the preceding natural month for %s',(date,start)=>{
  const m=readingHeatmap([record('a',date+'T12:00',0)])!;
  expect(heatmapDate(m.start).value).toBe(start);expect(heatmapDate(m.end).value).toBe(date);
  expect(m.max).toBe(0);
});
it.each(['2024-03-10','2024-11-03'])('keeps both local times on the same date through clock changes on %s',date=>{
  const m=readingHeatmap([record('a',date+'T00:01',61.25),record('b',date+'T23:59:59',3600.5)])!;
  expect([...m.daily]).toEqual([[ordinal(date),3661.75]]);
});
it('distinguishes positive subsecond durations and exact quartile boundaries from zero',()=>{
  expect([0,.001,.249,.25,.499,.5,.749,.75,1].map(s=>heatmapLevel(s,1))).toEqual([0,1,1,2,2,3,3,4,4]);
  expect(heatmapLevel(.1,.2)).toBe(3);
});
it('does not create calendar dates for missing starts, negative or nonfinite durations',()=>{
  expect(readingHeatmap([])).toBeUndefined();
  expect(readingHeatmap([record('a',0,9),record('b',Infinity,3),record('c',Date.now(),-1),record('d',Date.now(),NaN)])).toBeUndefined();
});
it('bounds every page to 26 weeks, aligns its columns to Monday and reaches the first and last real date without gaps',()=>{
  const {start,end}=readingHeatmap(records)!;let cursor=end,total=0;
  while(cursor>=start){
    const p=heatmapPage(start,end,cursor);expect(p.weeks.length).toBeLessThanOrEqual(26);
    expect(new Date(p.firstWeek*86400000).getUTCDay()).toBe(1);expect(p.last).toBe(cursor);
    total+=p.last-p.first+1;cursor=p.first-1;
  }
  expect(total).toBe(end-start+1);
});
it('keeps storage and a single displayed page bounded across tens of thousands of years',()=>{
  const m=readingHeatmap([record('old',1,1),record('future',Date.UTC(90000,0,1),2)])!;
  expect(m.daily.size).toBe(2);expect(heatmapPage(m.start,m.end,m.end).weeks.length).toBe(26);
  expect(heatmapPage(m.start,m.end,m.start).first).toBe(m.start);
});
let dispose:(()=>Promise<void>)|undefined;
afterEach(async()=>{await dispose?.();dispose=undefined;});
async function mount(items=records,returnView?:ReadingPeriodView,seconds=true){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),open=vi.fn(async()=>{});
  await act(async()=>root.render(<ReadingPeriodOverview records={items} books={[]} prefs={{...DEFAULT_SETTINGS,recordDurationShowSeconds:seconds}} open={open} close={()=>{}} returnView={returnView}/>));
  dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const click=(name:string)=>act(async()=>[...host.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.textContent)===name)!.click());
  const read=()=>host.querySelector('output')?.textContent;
  return {host,click,read,open};
}
it('shows the same complete library when the selected period has no sessions or changes to all',async()=>{
  const v=await mount(records,{period:'day',reference:+new Date('2020-01-01T12:00'),key:'',scrollTop:0,chartIndex:0});
  expect(v.host.querySelector('.reading-period-empty')).not.toBeNull();expect(v.read()).toBe('2027年1月1日：1 分钟 40 秒');
  const cells=()=>[...v.host.querySelectorAll('[data-heat-day]')].map(x=>x.getAttribute('aria-label'));
  const before=cells();await v.click('总');expect(cells()).toEqual(before);expect(v.read()).toBe('2027年1月1日：1 分钟 40 秒');
  expect(v.host.querySelector('.plot-buckets')).toBeNull();
});
it('restores the inspected day and horizontal offset independently of the ranking and chart selection',async()=>{
  const day=ordinal('2024-03-31'),heatmap={day,left:31},r={period:'all' as const,reference:+new Date('2027-01-01T12:00'),key:'',scrollTop:300,chartIndex:0,heatmap};
  const v=await mount(records,r);
  expect(v.read()).toBe('2024年3月31日：不足 1 秒');
  expect((v.host.querySelector('.heat-scroller') as HTMLElement).scrollLeft).toBe(31);
  await act(async()=>v.host.querySelector<HTMLButtonElement>('[data-ranking-key]')!.click());
  expect(v.open).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({heatmap,scrollTop:300}));
});
it('supports date-by-date reading and period-independent page navigation using duration preferences',async()=>{
  const v=await mount(records,undefined,false);
  await v.click('查看前一天的热图时长');expect(v.read()).toBe('2026年12月31日：0 分钟');
  const next=v.host.querySelector('button[aria-label="查看更晚的热图"]') as HTMLButtonElement;expect(next.disabled).toBe(true);
  await v.click('查看更早的热图');expect(next.disabled).toBe(false);await v.click('查看更晚的热图');
  const first=heatmapPage(ordinal('2024-02-29'),ordinal('2027-01-01'),ordinal('2027-01-01')).first;
  expect(v.read()).toBe(heatmapDate(first).label+'：0 分钟');
});
it('renders an empty explanation without misleading dates for a library containing only unknown starts',async()=>{
  const v=await mount([records[3]]);expect(v.host.querySelector('.reading-heatmap')?.textContent).toContain('暂无有日期的阅读记录');
  expect(v.host.querySelector('.heat-scroller')).toBeNull();
});
it('updates the date readout for native input events without waiting for focus to leave',async()=>{
  const v=await mount();const input=v.host.querySelector<HTMLInputElement>('input[type=date]')!;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'2024-03-31');input.dispatchEvent(new Event('input',{bubbles:true}));});
  expect(v.read()).toBe('2024年3月31日：不足 1 秒');expect(input.value).toBe('2024-03-31');
  expect(v.host.querySelectorAll('[data-heat-day]').length).toBeLessThanOrEqual(182);
});
