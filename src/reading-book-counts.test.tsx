import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,newBook,type Book,type ReadingRecord} from './model';
import {readingPeriodBookSummary,readingPeriodStats,type ReadingPeriod} from './reading-period';
import {ReadingPeriodOverview} from './ReadingPeriodOverview';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import * as storage from './storage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const reference=new Date(2026,10,30,12);
const book=(id:string,name=id,author='Public',lastRead=0,finished=false):Book=>({...newBook(name,'txt',[{title:'Public chapter',content:'Public text'}],author),id,lastRead,finished});
const rec=(id:string,name=id,author:string|undefined='Public',bookId=id,started=+reference,seconds=1):ReadingRecord=>({id,bookName:name,author,bookId,started,seconds,chapter:'Public'});
const counts=(rs:ReadingRecord[],books:Book[]=[],period:ReadingPeriod='day',ref=reference)=>readingPeriodBookSummary(readingPeriodStats(rs,period,ref).records,books).counts;
const expected=(totalBooks:number,finishedBooks=0,readingBooks=0)=>({totalBooks,finishedBooks,readingBooks});

it('counts displayed identities once across repeated and zero-second records and separates authors',()=>{
  const rs=[rec('one','Twin','Harbor'),rec('two','Twin','Harbor','second',+reference,.25),rec('zero','Zero','Public','zero',+reference,0),rec('other','Twin','Meadow')];
  expect(counts(rs)).toEqual(expected(3));
});
it('counts every group even when rankings would be limited to ten',()=>{
  expect(counts(Array.from({length:14},(_,i)=>rec('book'+i)))).toEqual(expected(14));
});
it('uses current shelf status with finished taking priority and never infers it from chapter position',()=>{
  const books=[book('finished','Finished','Public',123,true),book('done-unread','Done','Public',0,true),book('reading','Reading','Public',5),{...book('unread','Unread'),chapter:0,offset:1}];
  expect(counts(books.map(b=>rec(b.id,b.name,b.author)),books)).toEqual(expected(4,2,1));
});
it('chooses the uniquely most recently read same-name copy regardless of original record ID or input order',()=>{
  const old=book('old','Twin','Harbor',3,true),recent=book('recent','Twin','Harbor',9);
  for(const shelf of [[old,recent],[recent,old]])expect(counts([rec('r','Twin','Harbor','old')],shelf)).toEqual(expected(1,0,1));
  expect(counts([rec('r','Twin','Harbor','old')],[old])).toEqual(expected(1,1));
});
it('does not guess between equally recent copies even when both have the same status',()=>{
  for(const done of [false,true]){
    const a=book('a','Twin','Harbor',9,done),b={...a,id:'b'};
    expect(counts([rec('r','Twin','Harbor','a')],[a,b])).toEqual(expected(1));
  }
});
it('matches edited display identity and does not borrow the status of the original renamed book',()=>{
  const original=book('original','Before','Old',1,true),target=book('target','After','New',2);
  const edited={...rec('edited','Before','Old','original'),display:{name:'After',author:'New'}};
  expect(counts([edited],[original])).toEqual(expected(1));
  expect(counts([edited,rec('other','After','New')],[original,target])).toEqual(expected(1,0,1));
});
it('keeps off-shelf and unread groups in the read count but outside the two status counts',()=>{
  expect(counts([rec('off','Gone'),rec('unread')],[book('unread'),book('unmatched','Extra','Public',5,true)])).toEqual(expected(2));
});
it.each([undefined,'','  '])('does not assign a shelf status from missing or blank author %s',author=>{
  const r={...rec('r','Mystery'),author};
  expect(counts([r],[book('different','Mystery',author??'Public',5,true)])).toEqual(expected(1));
});
it('keeps unknown author copies and orphan sessions separate while using exact-copy author recovery',()=>{
  const unknown=(id:string,bookId:string)=>({...rec(id,'Mystery','Public',bookId),author:undefined});
  const rs=[unknown('a','copy'),unknown('b','copy'),unknown('c','other'),unknown('d',''),unknown('e',''),rec('blank','Mystery','')];
  expect(counts(rs)).toEqual(expected(5));
  expect(counts(rs,[book('copy','Mystery','Known',2)])).toEqual(expected(5,0,1));
});
it('filters the same raw sessions as time totals for all five periods including unknown dates',()=>{
  const rs=[rec('today'),rec('yesterday','yesterday','Public','yesterday',+new Date(2026,10,29,23,59,59)),rec('next','next','Public','next',+new Date(2026,11,1,0,0,1)),rec('past','past','Public','past',+new Date(2026,9,31)),rec('unknown','unknown','Public','unknown',0),rec('year','year','Public','year',+new Date(2027,0,1))];
  for(const [p,n] of [['day',1],['week',2],['month',2],['year',4],['all',6]] as const)expect(counts(rs,[],p)).toEqual(expected(n));
  expect(counts(rs,[],'year',new Date(2025,0,1))).toEqual(expected(0));
});
it.each([[2024,2,29],[2024,3,10],[2024,11,3]])('respects the local day at leap and DST boundaries %i/%i/%i',(y,m,d)=>{
  const ref=new Date(y,m-1,d,12),start=+new Date(y,m-1,d,0),end=+new Date(y,m-1,d,23,59,59);
  expect(counts([rec('first','first','Public','first',start),rec('last','last','Public','last',end),rec('before','before','Public','before',start-1),rec('after','after','Public','after',end+1000)],[],'day',ref)).toEqual(expected(2));
});
it('does not change records or shelf data when calculating counts',()=>{
  const records=[rec('a','Twin','Harbor'),rec('b','Twin','Meadow')],books=[book('one','Twin','Harbor',7),book('two','Twin','Meadow',0,true)],before=structuredClone({records,books});
  expect(counts(records,books)).toEqual(expected(2,1,1));expect({records,books}).toEqual(before);
});

let dispose:(()=>Promise<void>)|undefined;
afterEach(async()=>{await dispose?.();dispose=undefined;});
async function mount(initial:ReadingRecord[],initialBooks:Book[]){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),open=vi.fn(async()=>{});
  const render=(records=initial,books=initialBooks)=>act(async()=>root.render(<ReadingPeriodOverview records={records} books={books} prefs={DEFAULT_SETTINGS} open={open} close={()=>{}} returnView={{period:'day',reference:+reference,scrollTop:0,key:'',chartIndex:0}}/>));
  await render();dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const choose=(name:string)=>act(async()=>[...host.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.textContent)===name)!.click());
  const stats=()=>Object.fromEntries([...host.querySelectorAll('.reading-period-totals>div')].map(d=>[d.querySelector('dt')!.textContent,d.querySelector('dd')!.textContent]));
  return {host,render,choose,stats,open};
}
it('renders the five labelled metrics and explains how the current shelf statuses are counted',async()=>{
  const v=await mount([rec('a'),rec('b')],[book('a','a','Public',1,true),book('b','b','Public',1)]);
  expect(v.stats()).toEqual({'累计阅读时长':'2 秒','阅读天数':'1 天','阅读本数':'2 本','已读本数':'1 本','在读本数':'1 本'});
  expect(v.host.querySelector('.reading-period-count-help')?.textContent).toContain('当前状态');
  expect(v.host.querySelector('.reading-period-totals')?.parentElement?.getAttribute('aria-live')).toBe('polite');
  expect(v.open).not.toHaveBeenCalled();
});
it('updates status counts immediately on shelf changes without resetting selected dates or touching records',async()=>{
  const records=[rec('a')],b=book('a','a','Public',2),v=await mount(records,[b]);
  await act(async()=>v.host.querySelector<HTMLButtonElement>('[data-calendar-day="1"]')!.click());
  await v.render(records,[{...b,finished:true}]);expect(v.stats()['已读本数']).toBe('1 本');expect(v.stats()['在读本数']).toBe('0 本');
  expect(v.host.querySelector('[data-calendar-day="1"]')?.getAttribute('aria-pressed')).toBe('true');
  await v.render(records,[]);expect(v.stats()['阅读本数']).toBe('1 本');expect(v.stats()['已读本数']).toBe('0 本');
});
it('updates zero and unknown-date counts with period navigation while keeping time and days accurate',async()=>{
  const records=[rec('zero','zero','Public','zero',+reference,0),rec('unknown','unknown','Public','unknown',0,10)],v=await mount(records,[]);
  expect(v.stats()['阅读本数']).toBe('1 本');await v.choose('下一周期');expect(v.stats()['阅读本数']).toBe('0 本');expect(v.host.textContent).toContain('此周期暂无阅读记录');
  await v.choose('总');expect(v.stats()).toEqual({'累计阅读时长':'10 秒','阅读天数':'1 天','阅读本数':'2 本','已读本数':'0 本','在读本数':'0 本'});
});
it('restores current shelf states and all records from the new ZIP while a read-only overview preserves the archive',async()=>{
  await storage.all('records');const db=await openDB('legado-reader');for(const n of db.objectStoreNames)await db.clear(n);db.close();
  const b=book('a','a','Public',3),records=[rec('a'),rec('repeat','a','Public','a')];
  await storage.put('books',b.id,b);for(const r of records)await storage.put('records',r.id,r);
  await storage.put('settings','reader',{...DEFAULT_SETTINGS,readingRecordEnabled:false});
  const zip=await createBackupArchive(),before=await readBackupArchive(zip),v=await mount(records,[b]);
  for(const name of ['周','月','年','总'])await v.choose(name);
  const seen=await readBackupArchive(await createBackupArchive());for(const k of Object.keys(before).filter(k=>k!=='created'))expect(seen[k],k).toEqual(before[k]);
  await storage.put('books',b.id,{...b,finished:true});await v.render(records,await storage.all<Book>('books'));expect(v.stats()['已读本数']).toBe('1 本');
  await storage.restoreFile(zip);const restored=await readBackupArchive(await createBackupArchive());for(const k of Object.keys(before).filter(k=>k!=='created'))expect(restored[k],k).toEqual(before[k]);
  await v.render(restored.records,restored.books);expect(v.stats()['阅读本数']).toBe('1 本');expect(v.stats()['在读本数']).toBe('1 本');expect(v.stats()['已读本数']).toBe('0 本');
});
