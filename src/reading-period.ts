import {smartGroup,type Book,type ReadingRecord} from './model';
import type {ReadingHeatmapView} from './reading-heatmap';
import {readingRecordBook,readingRecordRows,readingRecordStart,sortReadingRecordRows} from './reading-records';

export type ReadingPeriod='day'|'week'|'month'|'year'|'all';
export type ReadingPeriodView={period:ReadingPeriod;reference:number;scrollTop:number;key:string;chartIndex:number;heatmap?:ReadingHeatmapView;calendarDay?:number};
function localDate(year:number,month:number,day:number) {
  const date=new Date(0);
  date.setHours(12,0,0,0);date.setFullYear(year,month,day);
  return date;
}
function dayKey(date:Date) {return date.getFullYear()*10000+(date.getMonth()+1)*100+date.getDate();}
export function movePeriod(reference:Date,period:ReadingPeriod,step:1|-1) {
  const y=reference.getFullYear(),m=reference.getMonth(),d=reference.getDate();
  if(period==='all')return reference;
  if(period==='day'||period==='week')return localDate(y,m,d+step*(period==='week'?7:1));
  const targetMonth=m+(period==='month'?step:0),targetYear=y+(period==='year'?step:0);
  return localDate(targetYear,targetMonth,Math.min(d,localDate(targetYear,targetMonth+1,0).getDate()));
}
export function periodRange(reference:Date,period:ReadingPeriod):[Date,Date]|undefined {
  const y=reference.getFullYear(),m=reference.getMonth(),d=reference.getDate();
  switch(period){
    case 'all':return undefined;
    case 'day':return [reference,reference];
    case 'week':{const monday=d-(reference.getDay()+6)%7;return [localDate(y,m,monday),localDate(y,m,monday+6)];}
    case 'month':return [localDate(y,m,1),localDate(y,m+1,0)];
    case 'year':return [localDate(y,0,1),localDate(y,11,31)];
  }
}
export function periodLabel(reference:Date,period:ReadingPeriod) {
  if(period==='all')return '全部时间';
  const y=reference.getFullYear(),m=reference.getMonth()+1;
  if(period==='year')return y+'年';
  if(period==='month')return y+'年'+m+'月';
  const full=(d:Date)=>d.getFullYear()+'年'+(d.getMonth()+1)+'月'+d.getDate()+'日';
  if(period==='day')return full(reference);
  const [start,end]=periodRange(reference,'week')!;
  return full(start)+' 至 '+full(end);
}
export function readingPeriodStats(records:ReadingRecord[],period:ReadingPeriod,reference:Date) {
  const range=periodRange(reference,period),byDate=new Map<number,ReadingBucket>();
  const key=(day:number)=>period==='year'?Math.floor(day/100):day;
  if(range){
    const last=dayKey(range[1]);
    for(let date=range[0];dayKey(date)<=last;date=movePeriod(date,period==='year'?'month':'day',1)){
      byDate.set(key(dayKey(date)),{date,seconds:0});
    }
  }
  const days=new Set<number>(),included:ReadingRecord[]=[];let allSeconds=0;
  for(const record of records){
    const start=readingRecordStart(record),day=start&&dayKey(start);
    if(range){
      const bucket=day===undefined?undefined:byDate.get(key(day));
      if(!bucket)continue;
      bucket.seconds+=record.seconds;
    }else allSeconds+=record.seconds;
    if(day!==undefined)days.add(day);
    included.push(record);
  }
  const buckets=[...byDate.values()];
  return {seconds:range?buckets.reduce((sum,b)=>sum+b.seconds,0):allSeconds,days:days.size,sessions:included.length,buckets,records:included};
}
export type ReadingBucket={date:Date;seconds:number};
export function readingPeriodBookSummary(records:ReadingRecord[],books:Book[]) {
  const rows=readingRecordRows(records,books),copies=new Map<string,Book[]>();
  for(const book of books){
    const key=JSON.stringify([book.name,book.author]),matches=copies.get(key);
    if(matches)matches.push(book);else copies.set(key,[book]);
  }
  let finishedBooks=0,readingBooks=0;
  for(const row of rows){
    const matches=copies.get(row.key);
    const book=matches&&readingRecordBook(row,matches);if(!book)continue;
    const status=smartGroup(book);
    if(status==='已读')finishedBooks++;
    else if(status==='在读')readingBooks++;
  }
  return {counts:{totalBooks:rows.length,finishedBooks,readingBooks},ranking:sortReadingRecordRows(rows,'duration').slice(0,10)};
}
