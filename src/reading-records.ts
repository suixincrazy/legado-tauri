import {createId,displayBookCover,type Book,type ReadingRecord,type ReadingRecordSort,type Settings} from './model';

const string=(value:unknown)=>typeof value==='string'?value:undefined;
export function originalRecordIdentity(record:ReadingRecord){
  const row=record.legacy;
  if(!/^legado-record-[a-f\d]{64}$/.test(record.id)||!row||typeof row.deviceId!=='string'||typeof row.bookName!=='string'||typeof row.author!=='string')return undefined;
  return JSON.stringify([row.deviceId,row.bookName,row.author]);
}
export function readingRecordAuthor(record:ReadingRecord,books:Book[]):string|undefined {
  return record.author??string(record.legacy?.author)??books.find(book=>book.id===record.bookId&&book.name===record.bookName)?.author;
}
export function readingRecordStart(record:ReadingRecord):Date|undefined {
  const date=new Date(record.started);
  return Number.isFinite(record.started)&&record.started>0&&Number.isFinite(date.getTime())?date:undefined;
}
export function localReadingDate(date:Date):string {
  return [String(date.getFullYear()).padStart(4,'0'),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}
export function readingRecordsOnDate(records:ReadingRecord[],day:string) {
  return records.filter(record=>{
    const date=readingRecordStart(record);
    return date&&Number.isFinite(record.seconds)&&record.seconds>=0&&localReadingDate(date)===day;
  });
}
export function readingRecordSnapshot(record:ReadingRecord,book:Book):ReadingRecord {
  const author=readingRecordAuthor(record,[]);
  if(record.bookId!==book.id||record.bookName!==book.name||author!==undefined&&author!==book.author)return record;
  return {...record,author:book.author,cover:displayBookCover(book)||record.cover||string(record.legacy?.coverUrl)||''};
}
export function startReadingRecord(book:Book,chapter:string,started=Date.now()):ReadingRecord {
  return {id:createId(),bookId:book.id,bookName:book.name,author:book.author,cover:displayBookCover(book)||'',chapter,started,seconds:0};
}
export type ReadingRecordRow={key:string;name:string;author?:string;seconds:number;started:number;chapter:string;cover?:string;book?:Book};
export function readingRecordBook(row:Pick<ReadingRecordRow,'name'|'author'>,books:Book[]):Book|undefined {
  if(!row.author?.trim())return undefined;
  const matches=books.filter(book=>book.name===row.name&&book.author===row.author).sort((a,b)=>b.lastRead-a.lastRead);
  if(matches.length>1&&matches[0].lastRead===matches[1].lastRead)return undefined;
  return matches[0];
}
export function formatReadingDuration(seconds:number,{recordDurationShowSeconds=true,recordDurationUseDays=false}:Pick<Settings,'recordDurationShowSeconds'|'recordDurationUseDays'>={}):string {
  const whole=Math.floor(seconds),totalHours=Math.floor(whole/3600);
  const days=recordDurationUseDays?Math.floor(totalHours/24):0,hours=recordDurationUseDays?totalHours%24:totalHours;
  const minutes=Math.floor(whole/60)%60,secs=whole%60;
  return [days&&`${days} 天`,hours&&`${hours} 小时`,minutes&&`${minutes} 分钟`,recordDurationShowSeconds&&secs&&`${secs} 秒`].filter(Boolean).join(' ')||(recordDurationShowSeconds?'0 秒':'0 分钟');
}
export function formatReadingBucketDuration(seconds:number,prefs:Settings) {
  if(seconds>0&&seconds<(prefs.recordDurationShowSeconds?1:60))return prefs.recordDurationShowSeconds?'不足 1 秒':'不足 1 分钟';
  return formatReadingDuration(seconds,prefs);
}
export function filterReadingRecordRows(rows:ReadingRecordRow[],query:string):ReadingRecordRow[] {
  const text=query.trim().toLowerCase();
  return text?rows.filter(row=>row.name.toLowerCase().includes(text)||(row.author||'未知作者').toLowerCase().includes(text)):rows;
}
export function sortReadingRecordRows(rows:ReadingRecordRow[],mode:ReadingRecordSort):ReadingRecordRow[] {
  const compare=new Intl.Collator('zh-CN').compare;
  const name=(a:ReadingRecordRow,b:ReadingRecordRow)=>compare(a.name,b.name)||compare(a.author??'',b.author??'')||(a.key<b.key?-1:a.key>b.key?1:0);
  return [...rows].sort((a,b)=>mode==='name'?name(a,b):mode==='duration'?b.seconds-a.seconds||b.started-a.started||name(a,b):b.started-a.started||name(a,b));
}
export function readingRecordGroup(record:ReadingRecord,books:Book[]){
  const name=record.display?.name??(string(record.legacy?.displayBookName)?.trim()||record.bookName);
  const originalAuthor=readingRecordAuthor(record,books);
  const author=record.display?record.display.author:string(record.legacy?.displayAuthor)??(originalAuthor===''?string(record.legacy?.resolvedAuthor)??'':originalAuthor);
  const key=author===undefined?JSON.stringify(['unknown',name,record.bookId||record.id]):JSON.stringify([name,author]);
  return {key,name,author};
}
export function readingRecordRows(records:ReadingRecord[],books:Book[]):ReadingRecordRow[] {
  const byIdentity=new Map<string,Book>();
  for(const book of [...books].sort((a,b)=>a.lastRead-b.lastRead))byIdentity.set(JSON.stringify([book.name,book.author]),book);
  const rows=new Map<string,ReadingRecordRow>();
  for(const record of [...records].sort((a,b)=>b.started-a.started)){
    const {key,name,author}=readingRecordGroup(record,books);
    const cover=readingRecordSavedCover(record),old=rows.get(key);
    if(old){old.seconds+=record.seconds;continue;}
    const book=author===undefined?undefined:byIdentity.get(JSON.stringify([name,author]));
    rows.set(key,{key,name,author,seconds:record.seconds,started:record.started,chapter:book?.chapters[book.chapter]?.title||record.chapter,cover,book});
  }
  return [...rows.values()];
}
export function readingRecordSavedCover(record:ReadingRecord) {
  return record.cover??string(record.legacy?.coverUrl);
}
export function originalReadingRecords(records:ReadingRecord[],books:Book[]){
  const rows=new Map<string,Record<string,unknown>&{readTime:number}>();
  for(const record of [...records].sort((a,b)=>b.started-a.started)){
    const author=readingRecordAuthor(record,books)??'',deviceId=string(record.legacy?.deviceId)??'';
    const key=JSON.stringify([deviceId,record.bookName,author]),old=rows.get(key);
    const millis=Math.round(record.seconds*1000);
    if(old){old.readTime+=millis;continue;}
    rows.set(key,{...record.legacy,deviceId,bookName:record.bookName,author,coverUrl:record.cover??record.legacy?.coverUrl??'',readTime:millis,lastRead:record.started,lastChapterTitle:record.chapter});
  }
  return [...rows.values()];
}
