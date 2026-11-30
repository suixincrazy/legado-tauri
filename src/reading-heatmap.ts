import type {ReadingRecord} from './model';
import {readingRecordStart} from './reading-records';

const dayMs=86400000;
const weeksPerPage=26;
const asDate=(day:number)=>new Date(day*dayMs);
const monday=(day:number)=>day-(asDate(day).getUTCDay()+6)%7;
export type ReadingHeatmapView={day:number;left:number};

export function readingHeatmap(records:ReadingRecord[]) {
  const daily=new Map<number,number>(),counts=new Map<number,number>();
  let earliest=Infinity,end=-Infinity,max=0,maxCount=0;
  for(const record of records){
    const date=readingRecordStart(record);
    if(!date||!Number.isFinite(record.seconds)||record.seconds<0)continue;
    // Encode the local calendar date, not the elapsed hours since local midnight.
    const day=Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/dayMs;
    const seconds=(daily.get(day)??0)+record.seconds;daily.set(day,seconds);
    const count=(counts.get(day)??0)+1;counts.set(day,count);maxCount=Math.max(maxCount,count);
    earliest=Math.min(earliest,day);end=Math.max(end,day);max=Math.max(max,seconds);
  }
  if(!daily.size)return;
  const first=asDate(earliest),year=first.getUTCFullYear(),month=first.getUTCMonth();
  const previousLast=new Date(Date.UTC(year,month,0)).getUTCDate();
  const start=Date.UTC(year,month-1,Math.min(first.getUTCDate(),previousLast))/dayMs;
  return {daily,counts,start,end,max,maxCount};
}
export function heatmapPage(start:number,end:number,day:number) {
  const lastWeek=monday(end)-Math.floor((monday(end)-monday(day))/(weeksPerPage*7))*weeksPerPage*7;
  const firstWeek=Math.max(monday(start),lastWeek-(weeksPerPage-1)*7);
  return {firstWeek,first:Math.max(start,firstWeek),last:Math.min(end,lastWeek+6),
    weeks:Array.from({length:(lastWeek-firstWeek)/7+1},(_,i)=>firstWeek+i*7)};
}
export function heatmapLevel(value:number,max:number) {
  if(value<=0||max<=0)return 0;
  const ratio=value/max;
  return ratio<.25?1:ratio<.5?2:ratio<.75?3:4;
}
export function heatmapDate(day:number) {
  const date=asDate(day),y=date.getUTCFullYear(),m=date.getUTCMonth()+1,d=date.getUTCDate();
  return {value:String(y).padStart(4,'0')+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0'),label:y+'年'+m+'月'+d+'日',month:m,day:d};
}
