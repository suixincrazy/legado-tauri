import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,newBook,type ReadingRecord,type Settings} from './model';
import {readingPeriodBookSummary,readingPeriodStats,type ReadingPeriod} from './reading-period';
import {ReadingPeriodOverview} from './ReadingPeriodOverview';
import {readingRecordBook} from './reading-records';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const date=(y:number,m:number,d:number)=>new Date(y,m-1,d,12);
const ref=date(2024,2,29),next=date(2024,3,1);
const rec=(id:string,name:string,seconds:number,author?:string,start=Number(ref),bookId=id):ReadingRecord=>({id,bookName:name,author,bookId,chapter:id,started:start,seconds});
const records=[rec('a','Twin',.75,'Harbor'),rec('b','Twin',.75,'Harbor'),rec('c','Twin',12,'Meadow'),rec('u','Mystery',9),
  rec('v','Mystery',8),rec('off','Off Shelf',7,'Away'),rec('unknownDate','No date',100,'Away',0),rec('next','Next',50,'Public',Number(next))];
const rank=(rs:ReadingRecord[],period:ReadingPeriod='day',reference=ref)=>readingPeriodBookSummary(readingPeriodStats(rs,period,reference).records,[]).ranking;
it('ranks the entire period using the current displayed identity and raw fractional sums',()=>{
  const rs=[...records,{...rec('renamed','Original',5,'Old'),display:{name:'Twin',author:'Meadow'}}];
  const before=structuredClone(rs);
  expect(rank(rs).map(r=>[r.name,r.author,r.seconds])).toEqual([['Twin','Meadow',17],['Mystery',undefined,9],['Mystery',undefined,8],['Off Shelf','Away',7],['Twin','Harbor',1.5]]);
  expect(rs).toEqual(before);
});
it('isolates unknown authors by saved copy or orphan session and keeps blank authors distinct',()=>{
  const rs=[rec('one','Name',1,undefined,Number(ref),'copy'),rec('two','Name',2,undefined,Number(ref),'copy'),
    rec('three','Name',4,undefined,Number(ref),'other'),rec('orphan1','Name',5,undefined,Number(ref),''),rec('orphan2','Name',6,undefined,Number(ref),''),
    rec('blank','Name',7,''),rec('public','Name',8,'Public')];
  expect(rank(rs).map(r=>r.seconds)).toEqual([8,7,6,5,4,3]);expect(new Set(rank(rs).map(r=>r.key)).size).toBe(6);
});
it('takes exactly ten groups with stable ties after time, latest start and displayed identity',()=>{
  const rs=Array.from({length:12},(_,i)=>rec('id'+i,'Book '+String(i+1).padStart(2,'0'),10,'Public'));
  const a=rank(rs);expect(a).toHaveLength(10);expect(a.map(x=>x.name)).toEqual(rs.slice(0,10).map(r=>r.bookName));
  expect(rank([...rs].reverse()).map(r=>r.key)).toEqual(a.map(r=>r.key));
  const late=rank([{...rs[11],started:Number(ref)+1},...rs.slice(0,11)]);
  expect(late[0].name).toBe('Book 12');expect(late[9].name).toBe('Book 09');
});
it('limits dated periods and keeps unknown time only in all',()=>{
  expect(rank(records,'month').some(r=>r.name==='Next'||r.name==='No date')).toBe(false);
  expect(rank(records,'all')[0].name).toBe('No date');
  expect(rank(records,'day',next)[0].name).toBe('Next');
  expect(rank(records,'year',date(2025,1,1))).toEqual([]);
});
it('uses one local calendar membership for ranking, chart and summary across a year boundary',()=>{
  const rs=[rec('outside','Outside',99,'Public',Number(date(2024,12,29))),rec('mon','First',2,'Public',Number(date(2024,12,30))),rec('sun','Last',3,'Public',Number(date(2025,1,5)))];
  const s=readingPeriodStats(rs,'week',date(2025,1,1)),ranked=readingPeriodBookSummary(s.records,[]).ranking;
  expect(ranked.map(r=>[r.name,r.seconds])).toEqual([['Last',3],['First',2]]);
  expect(ranked.reduce((a,b)=>a+b.seconds,0)).toBe(s.seconds);expect(s.buckets.reduce((a,b)=>a+b.seconds,0)).toBe(5);
});
it('reuses the displayed title and author when resolving current shelf copies',()=>{
  const book={...newBook('Twin','txt',[{title:'T',content:'Public'}],'Harbor'),lastRead:8};
  const older={...book,id:'older',lastRead:1},ranked=readingPeriodBookSummary(records,[book,older]).ranking;
  const row=ranked.find(r=>r.author==='Harbor')!;expect(row.book?.id).toBe(book.id);expect(readingRecordBook(row,[older,book])).toBe(book);
  expect(readingRecordBook(row,[book,{...book,id:'tied'}])).toBeUndefined();expect(readingRecordBook({...row,author:undefined},[book])).toBeUndefined();
});
let dispose:(()=>Promise<void>)|undefined;
afterEach(async()=>{await dispose?.();dispose=undefined;vi.useRealTimers();});
async function view(initial=records,prefs:Settings=DEFAULT_SETTINGS,open=vi.fn(async()=>{})){
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(ref);
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  const render=(rs=initial)=>act(async()=>root.render(<ReadingPeriodOverview records={rs} books={[]} prefs={prefs} open={open} close={()=>{}}/>));
  await render();dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const click=(label:string)=>act(async()=>[...host.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.textContent)===label)!.click());
  const rows=()=>[...host.querySelectorAll<HTMLButtonElement>('[data-ranking-key]')];
  return {host,click,rows,render,open};
}
it('exposes rank, author and formatted duration to assistive technology without changing the date selection',async()=>{
  const v=await view([rec('long','A long title',90065.5,'Long author')],{...DEFAULT_SETTINGS,recordDurationUseDays:true,recordDurationShowSeconds:false});
  expect(v.rows()[0].getAttribute('aria-label')).toBe('第 1 名，A long title，Long author，1 天 1 小时 1 分钟，打开书籍或搜索');
  expect(v.host.querySelector('ol li strong')?.textContent).toBe('A long title');expect(v.host.querySelector('h3')?.textContent).toBe('2024年2月29日');
  await v.click('下一周期');expect(v.rows()).toHaveLength(0);expect(v.host.querySelector('[aria-label="阅读时长排行"]')).toBeNull();
});
it('updates the top ten when records arrive and uses the all-time ranking without a chart',async()=>{
  const v=await view([]);expect(v.rows()).toHaveLength(0);await v.render(records);expect(v.rows()).toHaveLength(5);
  await v.click('总');expect(v.rows()[0].getAttribute('aria-label')).toContain('No date');expect(v.host.querySelector('.reading-period-chart')).toBeNull();
});
it('retains the active period, reference, chart choice and scroll in the opening callback',async()=>{
  const v=await view();await v.click('月');
  await act(async()=>{const s=v.host.querySelector('select')!;s.value='28';s.dispatchEvent(new Event('change',{bubbles:true}));});
  const body=v.host.querySelector<HTMLElement>('.reading-period-body')!;body.scrollTop=340;
  await act(async()=>v.rows()[0].click());
  expect(v.open).toHaveBeenCalledWith({key:'["Twin","Meadow"]',name:'Twin',author:'Meadow'},
    {period:'month',reference:Number(ref),chartIndex:28,scrollTop:340,key:'["Twin","Meadow"]'});
});
it('allows retry after an opening failure and suppresses concurrent activation',async()=>{
  let release!:()=>void;const gate=new Promise<void>(r=>release=r);let fail=true;
  const open=vi.fn(async()=>{if(fail)throw Error('Public lookup failed');await gate;});const v=await view(records,DEFAULT_SETTINGS,open);
  await act(async()=>v.rows()[0].click());expect(v.host.querySelector('[role=alert]')?.textContent).toContain('Public lookup failed');
  fail=false;await act(async()=>{v.rows()[0].click();v.rows()[1].click();});expect(open).toHaveBeenCalledTimes(2);expect(v.rows().every(r=>r.disabled)).toBe(true);
  await act(async()=>release());expect(v.rows().some(r=>r.disabled)).toBe(false);
});
