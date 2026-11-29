import type {Book,ReadingRecord} from './model';
import {readingRecordGroup,readingRecordSavedCover,readingRecordStart,type ReadingRecordRow} from './reading-records';
import {periodRange} from './reading-period';

export type ReadingCalendarDay={date:Date;row?:Pick<ReadingRecordRow,'name'|'author'|'cover'|'book'|'seconds'>};
export function readingMonthCalendar(records:ReadingRecord[],books:Book[],reference:Date) {
  const [first,last]=periodRange(reference,'month')!;
  const winners=new Map<number,ReadingRecord>();
  const byId=new Map(books.map(book=>[book.id,book]));
  for(const record of records){
    const date=readingRecordStart(record);
    if(!date||date.getFullYear()!==first.getFullYear()||date.getMonth()!==first.getMonth()||!Number.isFinite(record.seconds)||record.seconds<0)continue;
    const day=date.getDate(),old=winners.get(day);
    if(!old||record.seconds>old.seconds||record.seconds===old.seconds&&(record.started>old.started||record.started===old.started&&record.id<old.id))winners.set(day,record);
  }
  const days:ReadingCalendarDay[]=Array.from({length:last.getDate()},(_,i)=>{
    const date=new Date(first);date.setDate(i+1);const record=winners.get(i+1);
    if(!record)return {date};
    const copy=byId.get(record.bookId),{name,author}=readingRecordGroup(record,copy?[copy]:[]);
    const book=copy&&copy.name===name&&copy.author===author?copy:undefined;
    return {date,row:{name,author,book,cover:readingRecordSavedCover(record),seconds:record.seconds}};
  });
  const leading=first.getDay(),cells=Math.ceil((leading+days.length)/7)*7;
  return {days,leading,cells};
}
