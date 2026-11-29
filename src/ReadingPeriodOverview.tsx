import {useMemo,useState} from 'react';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import type {ReadingRecord,Settings} from './model';
import {formatReadingDuration} from './reading-records';
import {movePeriod,periodLabel,readingPeriodStats,type ReadingPeriod} from './reading-period';
import {Modal} from './ui';
import {ReadingPeriodChart} from './ReadingPeriodChart';

const periods=[['day','日'],['week','周'],['month','月'],['year','年'],['all','总']] as const;
export function ReadingPeriodOverview({records,prefs,close}:{records:ReadingRecord[];prefs:Settings;close:()=>void}) {
  const [period,setPeriod]=useState<ReadingPeriod>('day'),[reference,setReference]=useState(()=>new Date());
  const stats=useMemo(()=>readingPeriodStats(records,period,reference),[records,period,reference]);
  return <Modal title="阅读统计概览" close={close} wide bodyClassName="reading-period-body">
    <div className="reading-period-content">
      <div className="reading-period-picker" role="group" aria-label="统计周期">{periods.map(([value,label])=><button key={value} aria-pressed={period===value} onClick={()=>setPeriod(value)}>{label}</button>)}</div>
      <div className="reading-period-nav">
        {period!=='all'&&<button aria-label="上一周期" onClick={()=>setReference(date=>movePeriod(date,period,-1))}><ChevronLeft aria-hidden="true"/></button>}
        <h3>{periodLabel(reference,period)}</h3>
        {period!=='all'&&<button aria-label="下一周期" onClick={()=>setReference(date=>movePeriod(date,period,1))}><ChevronRight aria-hidden="true"/></button>}
      </div>
      <div aria-live="polite" aria-atomic="true"><dl className="reading-period-totals"><div><dt>累计阅读时长</dt><dd>{formatReadingDuration(stats.seconds,prefs)}</dd></div><div><dt>阅读天数</dt><dd>{stats.days} 天</dd></div></dl>
        {!stats.sessions&&<p className="reading-period-empty">此周期暂无阅读记录</p>}
      </div>
      {period!=='all'&&<ReadingPeriodChart key={period+':'+stats.buckets[0].date.getTime()} period={period} buckets={stats.buckets} prefs={prefs}/>}
    </div>
  </Modal>;
}
