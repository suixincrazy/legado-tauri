import {useEffect,useMemo,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,ChartNoAxesColumnIncreasing} from 'lucide-react';
import type {Book,ReadingRecord,Settings} from './model';
import {formatReadingDuration,type ReadingRecordRow} from './reading-records';
import {movePeriod,periodLabel,readingPeriodBookSummary,readingPeriodStats,type ReadingPeriod,type ReadingPeriodView} from './reading-period';
import {Modal} from './ui';
import {ReadingPeriodChart} from './ReadingPeriodChart';
import {ReadingTimeHeatmap} from './ReadingTimeHeatmap';
import {ReadingMonthCalendar} from './ReadingMonthCalendar';
import {RecordCover} from './RecordCover';

const periods=[['day','日'],['week','周'],['month','月'],['year','年'],['all','总']] as const;
export function ReadingPeriodOverview({records,books,prefs,open,returnView,close}:{records:ReadingRecord[];books:Book[];prefs:Settings;open:(row:Pick<ReadingRecordRow,'key'|'name'|'author'>,view:ReadingPeriodView)=>Promise<void>;returnView?:ReadingPeriodView;close:()=>void}) {
  const [period,setPeriod]=useState<ReadingPeriod>(returnView?.period??'day'),[reference,setReference]=useState(()=>new Date(returnView?.reference??Date.now()));
  const [chartIndex,setChartIndex]=useState(returnView?.chartIndex??0),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const content=useRef<HTMLDivElement>(null),submitting=useRef(false);
  const heatmap=useRef(returnView?.heatmap);
  const [calendarDay,setCalendarDay]=useState(returnView?.calendarDay);
  const stats=useMemo(()=>readingPeriodStats(records,period,reference),[records,period,reference]);
  const {counts,ranking}=useMemo(()=>readingPeriodBookSummary(stats.records,books),[stats,books]);
  useEffect(()=>{
    const body=content.current?.parentElement;if(!body||!returnView)return;
    body.scrollTop=returnView.scrollTop;
    [...body.querySelectorAll<HTMLButtonElement>('[data-ranking-key]')].find(button=>button.dataset.rankingKey===returnView.key)?.focus({preventScroll:true});
  },[]);
  async function activate(row:ReadingRecordRow) {
    if(submitting.current)return;
    submitting.current=true;setBusy(true);setError('');
    try{await open({key:row.key,name:row.name,author:row.author},{period,reference:reference.getTime(),chartIndex,scrollTop:content.current?.parentElement?.scrollTop??0,key:row.key,...(heatmap.current?{heatmap:heatmap.current}:{}),...(calendarDay!==undefined?{calendarDay}:{})});}
    catch(e){setError('打开失败：'+(e instanceof Error?e.message:String(e)));}
    finally{submitting.current=false;setBusy(false);}
  }
  return <Modal title="阅读统计概览" close={close} wide bodyClassName="reading-period-body">
    <div ref={content} className="reading-period-content">
      <div className="reading-period-picker" role="group" aria-label="统计周期">{periods.map(([value,label])=><button key={value} disabled={busy} aria-pressed={period===value} onClick={()=>{if(value!==period){setPeriod(value);setChartIndex(0);setError('');}}}>{label}</button>)}</div>
      <div className="reading-period-nav">
        {period!=='all'&&<button disabled={busy} aria-label="上一周期" onClick={()=>{setReference(date=>movePeriod(date,period,-1));setCalendarDay(undefined);setChartIndex(0);setError('');}}><ChevronLeft aria-hidden="true"/></button>}
        <h3>{periodLabel(reference,period)}</h3>
        {period!=='all'&&<button disabled={busy} aria-label="下一周期" onClick={()=>{setReference(date=>movePeriod(date,period,1));setCalendarDay(undefined);setChartIndex(0);setError('');}}><ChevronRight aria-hidden="true"/></button>}
      </div>
      <div aria-live="polite" aria-atomic="true"><dl className="reading-period-totals"><div><dt>累计阅读时长</dt><dd>{formatReadingDuration(stats.seconds,prefs)}</dd></div><div><dt>阅读天数</dt><dd>{stats.days} 天</dd></div><div><dt>阅读本数</dt><dd>{counts.totalBooks} 本</dd></div><div><dt>已读本数</dt><dd>{counts.finishedBooks} 本</dd></div><div><dt>在读本数</dt><dd>{counts.readingBooks} 本</dd></div></dl>
        {!stats.sessions&&<p className="reading-period-empty">此周期暂无阅读记录</p>}
      </div>
      <p className="subtle reading-period-count-help">阅读本数按本周期内记录的显示书名和作者分组。已读和在读按可确认的书架副本当前状态统计，互不重复；未读、离架或无法确认的书只计入阅读本数。</p>
      {period!=='all'&&<ReadingPeriodChart period={period} buckets={stats.buckets} prefs={prefs} selected={chartIndex} select={setChartIndex}/>}
      <ReadingTimeHeatmap records={records} prefs={prefs} view={heatmap}/>
      {!!ranking.length&&<section className="reading-period-ranking" aria-label="阅读时长排行">
        <h3><ChartNoAxesColumnIncreasing size={20} aria-hidden="true"/>阅读时长排行</h3>
        <ol>{ranking.map((row,index)=><li key={row.key}>
          <button disabled={busy} data-ranking-key={row.key} aria-label={'第 '+(index+1)+' 名，'+row.name+'，'+(row.author||'未知作者')+'，'+formatReadingDuration(row.seconds,prefs)+'，打开书籍或搜索'} onClick={event=>{event.currentTarget.focus({preventScroll:true});void activate(row);}}>
            <span className="reading-rank-number" aria-hidden="true">{index+1}</span><RecordCover row={row} prefs={prefs}/>
            <span className="reading-rank-text"><strong>{row.name}</strong><span>{row.author||'未知作者'}</span><small>{formatReadingDuration(row.seconds,prefs)}</small></span>
          </button>
        </li>)}</ol>
      </section>}
      <ReadingMonthCalendar records={records} books={books} reference={reference} prefs={prefs} selected={calendarDay} select={setCalendarDay}/>
      {error&&<p role="alert">{error}</p>}
    </div>
  </Modal>;
}
