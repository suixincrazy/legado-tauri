import type {ReadingRecord} from './model';

import {readingRecordStart} from './reading-records';

export function bookRecordHistory(records:ReadingRecord[],bookId:string) {
  const sessions=bookId?records.filter(record=>record.bookId===bookId):[];
  sessions.sort((a,b)=>(readingRecordStart(b)?.getTime()??0)-(readingRecordStart(a)?.getTime()??0));
  const days=new Map<string,ReadingRecord[]>();
  for(const record of sessions){
    const start=readingRecordStart(record),date=start?[start.getFullYear(),String(start.getMonth()+1).padStart(2,'0'),String(start.getDate()).padStart(2,'0')].join('-'):'';
    const day=days.get(date);if(day)day.push(record);else days.set(date,[record]);
  }
  return {seconds:sessions.reduce((sum,record)=>sum+record.seconds,0),days:[...days].map(([date,sessions])=>({date,sessions}))};
}
