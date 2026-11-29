import {useMemo,useRef,type KeyboardEvent} from 'react';
import {CalendarDays} from 'lucide-react';
import type {Book,ReadingRecord,Settings} from './model';
import {readingMonthCalendar} from './reading-calendar';
import {formatReadingBucketDuration} from './reading-records';
import {periodLabel} from './reading-period';
import {RecordCover} from './RecordCover';

export function ReadingMonthCalendar({records,books,reference,prefs,selected,select}:{records:ReadingRecord[];books:Book[];reference:Date;prefs:Settings;selected?:number;select:(day:number)=>void}) {
  const year=reference.getFullYear(),month=reference.getMonth();
  const {days,leading,cells}=useMemo(()=>readingMonthCalendar(records,books,reference),[records,books,year,month]);
  const day=Math.max(1,Math.min(days.length,selected??reference.getDate())),current=days[day-1];
  const table=useRef<HTMLTableElement>(null);
  const name=(row:NonNullable<typeof current.row>)=>'《'+row.name+'》 · '+(row.author||'未知作者');
  function key(event:KeyboardEvent<HTMLButtonElement>,index:number) {
    const target=event.key==='ArrowLeft'?index-1:event.key==='ArrowRight'?index+1:event.key==='ArrowUp'?index-7:event.key==='ArrowDown'?index+7:event.key==='Home'?1:event.key==='End'?days.length:undefined;
    if(target===undefined)return;
    event.preventDefault();const next=Math.min(days.length,Math.max(1,target));select(next);
    table.current?.querySelector<HTMLButtonElement>('[data-calendar-day="'+next+'"]')?.focus();
  }
  return <section className="reading-month-calendar" aria-label="阅读日历">
    <h3><CalendarDays size={20} aria-hidden="true"/>阅读日历</h3>
    <p className="calendar-explanation">每天显示单次阅读时间最长的书</p>
    <table ref={table} aria-label={periodLabel(reference,'month')+'阅读日历'}>
      <caption>{periodLabel(reference,'month')}</caption>
      <thead><tr>{[...'日一二三四五六'].map(s=><th key={s} scope="col">{s}</th>)}</tr></thead>
      <tbody>{Array.from({length:cells/7},(_,week)=><tr key={week}>{Array.from({length:7},(_,weekday)=>{
        const index=week*7+weekday-leading,item=days[index];
        if(!item)return <td key={weekday} className="calendar-padding"/>;
        const {date,row}=item,n=index+1,description=periodLabel(date,'day')+'，'+(row?name(row)+'，最长单次 '+formatReadingBucketDuration(row.seconds,prefs):'无阅读记录');
        return <td key={weekday}><button type="button" className={'calendar-date'+(row?' calendar-recorded':'')} data-calendar-day={n} aria-label={description} aria-pressed={day===n} tabIndex={day===n?0:-1}
          onClick={()=>select(n)} onKeyDown={e=>key(e,n)}>
          {row&&<span className="calendar-cover" aria-hidden="true"><RecordCover row={row} prefs={prefs}/></span>}
          <span className="calendar-number" aria-hidden="true">{n}</span>
        </button></td>;
      })}</tr>)}</tbody>
    </table>
    <div className="calendar-details" aria-live="polite" aria-atomic="true">
      <strong>{periodLabel(current.date,'day')}</strong>
      {current.row?<><p>{name(current.row)}</p><small>最长单次 {formatReadingBucketDuration(current.row.seconds,prefs)}</small></>:<p>无阅读记录</p>}
    </div>
  </section>;
}
