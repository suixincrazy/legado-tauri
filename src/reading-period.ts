import type {ReadingRecord} from './model';
import {readingRecordStart} from './reading-records';

export type ReadingPeriod='day'|'week'|'month'|'year'|'all';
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
  const range=periodRange(reference,period),first=range&&dayKey(range[0]),last=range&&dayKey(range[1]);
  const days=new Set<number>();let seconds=0,sessions=0;
  for(const record of records){
    const start=readingRecordStart(record),day=start&&dayKey(start);
    if(first!==undefined&&last!==undefined&&(day===undefined||day<first||day>last))continue;
    if(day!==undefined)days.add(day);
    seconds+=record.seconds;sessions++;
  }
  return {seconds,days:days.size,sessions};
}
