import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,newBook,type ReadingRecord,type Settings,type Book} from './model';
import {ReadingPeriodOverview} from './ReadingPeriodOverview';
import {readingMonthCalendar} from './reading-calendar';
import {readingPeriodBookSummary} from './reading-period';
import {CoverNetworkContext} from './cover-network';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const reference=new Date(2026,10,30,12);
const rec=(id:string,seconds:number,day=30,name=id,started=+new Date(2026,10,day,12)):ReadingRecord=>({id,bookId:id,bookName:name,author:'Public',seconds,started,chapter:'Public'});
const row=(records:ReadingRecord[],day=30,books:Book[]=[])=>readingMonthCalendar(records,books,reference).days[day-1].row;
it('chooses the longest single raw session even when another book has a larger daily total',()=>{
  const records=[rec('one',100.25,30,'Repeated'),rec('two',100.5,30,'Repeated'),rec('longest',150.75,30,'Single')],copy=structuredClone(records);
  expect(row(records)).toMatchObject({name:'Single',seconds:150.75});expect(readingPeriodBookSummary(records,[]).ranking[0]).toMatchObject({name:'Repeated',seconds:200.75});expect(records).toEqual(copy);
});
it('breaks equal raw durations by latest start then stable record ID regardless of input order',()=>{
  const a=rec('a',60),b=rec('b',60),old=rec('0',60,30,'Early',+reference-1000);
  for(const rs of [[old,b,a],[a,b,old],[b,old,a]])expect(row(rs)?.name).toBe('a');
  expect(row([{...a,started:+reference-1},b])?.name).toBe('b');
});
it('retains fractional differences and zero-length dated records while omitting invalid dates and durations',()=>{
  expect(row([rec('a',.1),rec('b',.11)] )?.name).toBe('b');
  expect(row([rec('zero',0)])?.seconds).toBe(0);
  const rs=[rec('undated',900,30,'Unknown',0),rec('nan',900,30,'Unknown',NaN),rec('negative',-1),rec('infinite',Infinity)];
  expect(row(rs)).toBeUndefined();
});
it('applies display identity without merging separate candidate sessions or confusing same-name authors',()=>{
  const a={...rec('a',5,30,'Original'),display:{name:'Twin',author:'Harbor'}},b={...rec('b',6,30,'Twin'),author:'Meadow'};
  expect(row([a,b])).toMatchObject({name:'Twin',author:'Meadow',seconds:6});
  expect(row([a])).toMatchObject({name:'Twin',author:'Harbor',seconds:5});
});
it('uses the matching record copy cover without guessing a different same-name copy and keeps saved fallback',()=>{
  const first={...newBook('Twin','txt',[{title:'T',content:'Public'}],'Harbor'),id:'copy',cover:'data:image/png;base64,first',lastRead:1};
  const later={...first,id:'later',cover:'data:image/png;base64,later',lastRead:100};
  const r={...rec('a',7,30,'Twin'),bookId:'copy',author:'Harbor',cover:'data:image/png;base64,saved'};
  expect(row([r],30,[later,first])?.book?.cover).toBe(first.cover);
  const renamed={...r,display:{name:'Display',author:'New'}};
  expect(row([renamed],30,[later,first])).toMatchObject({name:'Display',author:'New',cover:r.cover,book:undefined});
  expect(row([{...r,bookId:'gone'}],30,[later,first])?.book).toBeUndefined();
});
it.each([[2024,2,29,4,35],[2025,2,28,6,35],[2026,11,30,0,35],[2026,8,31,6,42],[2027,1,31,5,42]])('pads %i/%i into Sunday-first complete weeks',(y,m,count,leading,cells)=>{
  const s=readingMonthCalendar([],[],new Date(y,m-1,1,12));expect(s.days).toHaveLength(count);expect(s.leading).toBe(leading);expect(s.cells).toBe(cells);
  expect(s.days.map(d=>d.date.getDate())).toEqual(Array.from({length:count},(_,i)=>i+1));
});
it.each([[2024,3,10],[2024,11,3]])('keeps sessions assigned by local start at the DST boundary %i/%i/%i',(y,m,d)=>{
  const first=rec('early',2,d,'Early',+new Date(y,m-1,d,0,1)),last=rec('late',3,d,'Late',+new Date(y,m-1,d,23,59,59));
  const s=readingMonthCalendar([first,last],[],new Date(y,m-1,d,12));expect(s.days[d-1].row?.name).toBe('Late');expect(s.days.filter(d=>d.row)).toHaveLength(1);
});
it('excludes adjacent months and never divides a session that starts before midnight across dates',()=>{
  const first=rec('last',150,31,'Last',+new Date(2026,11,31,23,59,59)),next=rec('next',2,1,'Next',+new Date(2027,0,1,0,0,1));
  const s=readingMonthCalendar([first,next],[],new Date(2026,11,1,12));expect(s.days[30].row).toMatchObject({name:'Last',seconds:150});expect(s.days.filter(d=>d.row)).toHaveLength(1);
});
let dispose:(()=>Promise<void>)|undefined;
afterEach(async()=>{await dispose?.();dispose=undefined;});
async function mount(records=[rec('one',100.25),rec('two',150.75,1)],prefs:Settings=DEFAULT_SETTINGS,books:Book[]=[]) {
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),open=vi.fn(async()=>{});
  const render=(rs=records,p=prefs)=>act(async()=>root.render(<CoverNetworkContext.Provider value={{onlyWifi:true,connection:{wifi:false,online:true}}}><ReadingPeriodOverview records={rs} books={books} prefs={p} open={open} close={()=>{}} returnView={{period:'day',reference:+reference,scrollTop:0,key:'',chartIndex:0}}/></CoverNetworkContext.Provider>));
  await render();dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const calendar=()=>host.querySelector<HTMLElement>('.reading-month-calendar')!;
  const cell=(day:number)=>calendar().querySelector<HTMLButtonElement>('[data-calendar-day="'+day+'"]')!;
  const choose=(label:string)=>act(async()=>[...host.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.textContent)===label)!.click());
  return {host,calendar,cell,choose,open,render};
}
it('keeps the reference month complete in every period while clicks only change the readout',async()=>{
  const v=await mount();expect(v.calendar().querySelectorAll('tbody td')).toHaveLength(35);expect(v.calendar().querySelectorAll('button')).toHaveLength(30);
  for(const p of ['周','月','年','总']){
    await v.choose(p);expect(v.calendar().querySelector('caption')?.textContent).toBe('2026年11月');expect(v.cell(1).getAttribute('aria-label')).toContain('two');
  }
  await act(async()=>v.cell(1).click());expect(v.calendar().querySelector('.calendar-details')?.textContent).toContain('2026年11月1日');expect(v.open).not.toHaveBeenCalled();
});
it('provides a single keyboard tab stop and arrow, Home and End navigation with full date and identity labels',async()=>{
  const v=await mount();const key=(day:number,k:string)=>act(async()=>{v.cell(day).focus();v.cell(day).dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}));});
  expect(v.calendar().querySelectorAll('button[tabindex="0"]')).toHaveLength(1);await key(30,'ArrowUp');expect(document.activeElement).toBe(v.cell(23));
  expect(v.cell(23).getAttribute('aria-label')).toBe('2026年11月23日，无阅读记录');await key(23,'Home');expect(document.activeElement).toBe(v.cell(1));await key(1,'End');expect(document.activeElement).toBe(v.cell(30));await key(30,'ArrowRight');expect(document.activeElement).toBe(v.cell(30));
});
it('carries the selected calendar day through ranking navigation and resets it on date navigation',async()=>{
  const v=await mount();await act(async()=>v.cell(1).click());await act(async()=>v.host.querySelector<HTMLButtonElement>('[data-ranking-key]')!.click());
  expect(v.open).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({calendarDay:1}));
  await v.choose('下一周期');expect(v.calendar().querySelector('caption')?.textContent).toBe('2026年12月');expect(v.cell(1).getAttribute('aria-pressed')).toBe('true');
});
it('updates the selected representative after removal and respects duration preferences',async()=>{
  const a=rec('a',.5),b=rec('b',65.75);const v=await mount([a,b]);expect(v.cell(30).getAttribute('aria-label')).toContain('1 分钟 5 秒');
  await v.render([a],{...DEFAULT_SETTINGS,recordDurationShowSeconds:false});expect(v.cell(30).getAttribute('aria-label')).toContain('不足 1 分钟');
  await v.render([]);expect(v.calendar().querySelector('.calendar-details')?.textContent).toContain('无阅读记录');
});
it('falls back from a blocked shelf cover to the saved image and then the default without changing records',async()=>{
  const a={...rec('a',1),bookId:'copy',bookName:'Twin',author:'Harbor',cover:'data:image/png;base64,c2F2ZWQ='};
  const book={...newBook('Twin','txt',[],'Harbor'),id:'copy',cover:'https://covers.example.test/calendar'};
  const fallback='data:image/png;base64,ZGVmYXVsdA==',v=await mount([a],{...DEFAULT_SETTINGS,readRecordCover:fallback},[book]);
  await act(async()=>{await new Promise(r=>setTimeout(r,20));});
  expect(v.cell(30).querySelector('img')?.getAttribute('src')).toBe(a.cover);
  await act(async()=>v.cell(30).querySelector('img')!.dispatchEvent(new Event('error')));
  expect(v.cell(30).querySelector('img')?.getAttribute('src')).toBe(fallback);
});
