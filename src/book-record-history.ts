import type {ReadingRecord} from './model';

export function bookRecordStart(record:ReadingRecord):Date|undefined {
  const date=new Date(record.started);
  return Number.isFinite(record.started)&&record.started>0&&Number.isFinite(date.getTime())?date:undefined;
}
export function bookRecordHistory(records:ReadingRecord[],bookId:string) {
  const sessions=bookId?records.filter(record=>record.bookId===bookId):[];
  sessions.sort((a,b)=>(bookRecordStart(b)?.getTime()??0)-(bookRecordStart(a)?.getTime()??0));
  const days=new Map<string,ReadingRecord[]>();
  for(const record of sessions){
    const start=bookRecordStart(record),date=start?[start.getFullYear(),String(start.getMonth()+1).padStart(2,'0'),String(start.getDate()).padStart(2,'0')].join('-'):'';
    const day=days.get(date);if(day)day.push(record);else days.set(date,[record]);
  }
  return {seconds:sessions.reduce((sum,record)=>sum+record.seconds,0),days:[...days].map(([date,sessions])=>({date,sessions}))};
}
