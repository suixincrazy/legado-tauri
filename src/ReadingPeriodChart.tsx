import {useState} from 'react';
import {ChartColumn,ChevronDown} from 'lucide-react';
import type {Settings} from './model';
import {formatReadingDuration} from './reading-records';
import {periodLabel,type ReadingBucket,type ReadingPeriod} from './reading-period';

export function readingChartLimit(max:number) {
  const unit=max<600?60:max<3600?300:max<43200?3600:14400;
  return Math.max(60,Math.ceil(max/unit)*unit);
}
function bucketDuration(seconds:number,prefs:Settings) {
  if(seconds>0&&seconds<(prefs.recordDurationShowSeconds?1:60))return prefs.recordDurationShowSeconds?'不足 1 秒':'不足 1 分钟';
  return formatReadingDuration(seconds,prefs);
}
export function ReadingPeriodChart({period,buckets,prefs}:{period:Exclude<ReadingPeriod,'all'>;buckets:ReadingBucket[];prefs:Settings}) {
  const [selected,setSelected]=useState(0);
  const limit=readingChartLimit(Math.max(...buckets.map(b=>b.seconds)));
  const labels=buckets.map(({date,seconds})=>periodLabel(date,period==='year'?'month':'day')+'：'+bucketDuration(seconds,prefs));
  return <figure className="reading-period-chart">
    <figcaption><ChartColumn size={20} aria-hidden="true"/>阅读时长分布</figcaption>
    <div className={'period-plot plot-'+period} aria-hidden="true">
      <div className="plot-scale"><span>{formatReadingDuration(limit,prefs)}</span><span>0</span></div>
      <div className="plot-buckets">{buckets.map(({date,seconds},i)=>{
        const tick=period==='year'?(i+1)+'月':period==='week'?'一二三四五六日'[i]:period==='month'&&i!==0&&i!==14&&i!==buckets.length-1?'':String(date.getDate());
        return <div className="plot-column" key={date.getTime()} title={labels[i]}>
          <span className={'plot-bar'+(seconds===0?' plot-zero':'')} style={{height:(seconds/limit*100)+'%'}}/>
          <span className="plot-tick">{tick}</span>
        </div>;
      })}</div>
    </div>
    <label className="plot-values">逐项查看<span className="plot-choice">
      <span aria-hidden="true">{labels[selected]}</span><ChevronDown size={16} aria-hidden="true"/>
      <select value={selected} onChange={e=>setSelected(Number(e.target.value))}>
        {labels.map((label,i)=><option key={i} value={i}>{label}</option>)}
      </select>
    </span></label>
  </figure>;
}
