import type {Book,ReadingRecord,Settings} from './model';
import {bookRecordHistory} from './book-record-history';
import {formatReadingDuration,readingRecordStart} from './reading-records';
import {Modal} from './ui';
import './book-record-history.css';

export function BookRecordHistory({book,records,prefs,close}:{book:Book;records:ReadingRecord[];prefs:Settings;close:()=>void}) {
  const history=bookRecordHistory(records,book.id);
  const clock=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  return <Modal title="本书阅读记录" page={false} close={close} bodyClassName="book-record-history">
    <div className="book-record-summary"><p>{book.name}</p><span>累计阅读</span><strong>{formatReadingDuration(history.seconds,prefs)}</strong></div>
    {!history.days.length?<p className="book-record-empty">本书暂无阅读记录</p>:history.days.map(day=><section key={day.date} aria-label={day.date||'日期未知'}>
      <h3>{day.date||'日期未知'}</h3><ol>{day.sessions.map(record=>{
        const start=readingRecordStart(record);
        return <li key={record.id}><div className="book-record-time"><span>{start?<>开始 <time dateTime={start.toISOString()}>{clock.format(start)}</time></>:'开始时间未知'}</span><strong>{formatReadingDuration(record.seconds,prefs)}</strong></div><p>{typeof record.chapter==='string'&&record.chapter.trim()||'章节未知'}</p></li>;
      })}</ol>
    </section>)}
  </Modal>;
}
