import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,type ReadingRecord} from './model';
import {readingPeriodStats,periodLabel} from './reading-period';
import {readingChartLimit} from './ReadingPeriodChart';
import {ReadingPeriodOverview} from './ReadingPeriodOverview';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const ref=(y:number,m:number,d:number,h=12)=>new Date(y,m-1,d,h);
const rec=(id:string,date:Date|number,seconds:number,bookId=id):ReadingRecord=>({id,bookId,bookName:'Same title',author:'Harbor',chapter:'Chapter',seconds,started:Number(date)});
const leap=ref(2024,2,29),records=[rec('first',ref(2024,2,29,23),.25),rec('copy',leap,.5),rec('outside',ref(2024,3,1,0),66.5,''),rec('none',0,12)];
it('assigns each raw session to its local start date, retaining fractions and excluding unknown dates',()=>{
  const start=new Date(2024,1,29,23,59,59),rs=[...records,rec('continues',start,130.5,'removed')];
  const day=readingPeriodStats(rs,'day',leap);
  expect(day.buckets.map(b=>b.seconds)).toEqual([131.25]);expect(day.seconds).toBe(131.25);
  expect(readingPeriodStats(rs,'day',ref(2024,3,1)).buckets[0].seconds).toBe(66.5);
  expect(readingPeriodStats(rs,'all',leap)).toMatchObject({seconds:209.75,buckets:[],days:2});
});
it('fills a cross-year week Monday through Sunday and omits adjacent dates',()=>{
  const days=[ref(2024,12,29),ref(2024,12,30),ref(2025,1,1),ref(2025,1,5),ref(2025,1,6)];
  const s=readingPeriodStats(days.map((d,i)=>rec(String(i),d,i+1)),'week',days[2]);
  expect(s.buckets.map(b=>b.date.getDate())).toEqual([30,31,1,2,3,4,5]);
  expect(s.buckets.map(b=>b.seconds)).toEqual([2,0,3,0,0,0,4]);expect(s.seconds).toBe(9);
});
it.each([[2024,2,29],[2023,2,28],[2025,4,30],[2025,12,31]])('supplies every calendar day in %i/%i', (y,m,last)=>{
  const s=readingPeriodStats([],'month',ref(y,m,1));expect(s.seconds).toBe(0);
  expect(s.buckets.map(b=>[b.date.getMonth()+1,b.date.getDate(),b.seconds])).toEqual(Array.from({length:last},(_,i)=>[m,i+1,0]));
});
it.each([[3,10],[11,3]])('keeps all seven local dates around the DST boundary %i/%i',(m,d)=>{
  const date=ref(2024,m,d);const s=readingPeriodStats([rec('early',ref(2024,m,d,0),.5),rec('late',ref(2024,m,d,23),2.75)],'week',date);
  expect(s.buckets.map(b=>b.date.getDay())).toEqual([1,2,3,4,5,6,0]);expect(s.buckets.map(b=>b.seconds)).toEqual([0,0,0,0,0,0,3.25]);
});
it('uses twelve monthly buckets, including absent months, and agrees with the summary',()=>{
  const s=readingPeriodStats([...records,rec('prev',ref(2023,12,31),4),rec('last',ref(2024,12,31),9)],'year',leap);
  expect(s.buckets.map(b=>periodLabel(b.date,'month'))).toEqual(Array.from({length:12},(_,i)=>'2024年'+(i+1)+'月'));
  expect(s.buckets.map(b=>b.seconds)).toEqual([0,.75,66.5,0,0,0,0,0,0,0,0,9]);
  expect(s.seconds).toBe(s.buckets.reduce((sum,b)=>sum+b.seconds,0));
});
it('rounds the axis upward with a one-minute minimum across minute and hour scales',()=>{
  for(const [value,limit] of [[0,60],[.75,60],[60,60],[60.25,120],[600.5,900],[3599,3600],[3600.25,7200],[43200.5,57600]])
    expect(readingChartLimit(value)).toBe(limit);
});
let dispose:(()=>Promise<void>)|undefined;
afterEach(async()=>{await dispose?.();dispose=undefined;vi.useRealTimers();});
async function view(){
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(leap);
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  const render=(rs=records,days=false,seconds=true)=>act(async()=>root.render(<ReadingPeriodOverview records={rs} books={[]} open={async()=>{}} prefs={{...DEFAULT_SETTINGS,recordDurationUseDays:days,recordDurationShowSeconds:seconds}} close={()=>{}}/>));
  await render();dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const click=async(text:string)=>act(async()=>Array.from(host.querySelectorAll('button')).find(b=>(b.getAttribute('aria-label')||b.textContent)===text)!.click());
  const select=()=>host.querySelector('select')!;
  return {host,click,select,render};
}
it('exposes each dated duration in a labeled native control, resets on navigation, and hides the chart in all',async()=>{
  const v=await view();expect(v.select().labels?.[0].textContent).toContain('逐项查看');expect(v.select().options[0].text).toBe('2024年2月29日：不足 1 秒');
  await v.click('月');expect(v.select().options).toHaveLength(29);expect(v.select().options[0].text).toBe('2024年2月1日：0 秒');
  await act(async()=>{v.select().value='28';v.select().dispatchEvent(new Event('change',{bubbles:true}));});expect(v.select().selectedOptions[0].text).toContain('2月29日：不足 1 秒');
  expect(v.host.querySelector('.plot-choice>span')?.textContent).toBe(v.select().selectedOptions[0].text);
  await v.click('下一周期');expect(v.select().options).toHaveLength(31);expect(v.select().selectedOptions[0].text).toBe('2024年3月1日：1 分钟 6 秒');
  await v.click('总');expect(v.host.querySelector('figure')).toBeNull();expect(v.host.querySelector('dd')?.textContent).toBe('1 分钟 19 秒');
});
it('respects days and seconds preferences while distinguishing zero from a positive short bucket',async()=>{
  const v=await view();await v.render([...records,rec('long',ref(2024,2,28),90065.5)],true,false);await v.click('月');
  expect([0,27,28].map(i=>v.select().options[i].text.split('：')[1])).toEqual(['0 分钟','1 天 1 小时 1 分钟','不足 1 分钟']);
  await v.render([...records,rec('long',ref(2024,2,28),90065.5)],false,true);
  expect(v.select().options[27].text).toContain('25 小时 1 分钟 5 秒');expect(v.select().options[28].text).toContain('不足 1 秒');
});
