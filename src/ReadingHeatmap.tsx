import {useLayoutEffect,useMemo,useRef,useState,type RefObject} from 'react';
import {CalendarDays,ChevronLeft,ChevronRight} from 'lucide-react';
import type {ReadingRecord,Settings} from './model';
import {formatReadingBucketDuration} from './reading-records';
import {heatmapDate,heatmapLevel,heatmapPage,readingHeatmap,type ReadingHeatmapView} from './reading-heatmap';

export function ReadingHeatmap({records,prefs,view:savedView,switchable=false,applyDay}:{records:ReadingRecord[];prefs:Settings;view?:RefObject<ReadingHeatmapView|undefined>;switchable?:boolean;applyDay?:(day:string)=>void}) {
  const ownView=useRef<ReadingHeatmapView>(undefined),view=savedView??ownView;
  const [mode,setMode]=useState<'count'|'time'>(switchable?'count':'time');
  const counting=mode==='count',unit=counting?'次数':'时长',title='全库阅读'+unit+'热图';
  const data=useMemo(()=>readingHeatmap(records),[records]);
  const daily=counting?data?.counts:data?.daily,max=(counting?data?.maxCount:data?.max)??0;
  const [selected,setSelected]=useState<number|null>(view.current?.day??null);
  const viewport=useRef<HTMLDivElement>(null),restore=useRef(view.current);
  const day=data?Math.max(data.start,Math.min(data.end,selected??data.end)):0;
  const page=useMemo(()=>data?heatmapPage(data.start,data.end,day):undefined,[data,day]);
  useLayoutEffect(()=>{
    const box=viewport.current;if(!box||!data||!page)return;
    const saved=restore.current;restore.current=undefined;
    function reveal() {
      if(!box||!data)return;
      if(day===data.end)box.scrollLeft=box.scrollWidth;
      else {
        const week=box.querySelector<HTMLElement>('[data-heat-day="'+day+'"]')?.parentElement;
        if(week){
          if(week.offsetLeft<box.scrollLeft)box.scrollLeft=week.offsetLeft;
          else if(week.offsetLeft+week.offsetWidth>box.scrollLeft+box.clientWidth)box.scrollLeft=week.offsetLeft+week.offsetWidth-box.clientWidth;
        }
      }
    }
    if(saved&&saved.day===day)box.scrollLeft=saved.left;else reveal();
    if(selected!==null||saved)view.current={day,left:box.scrollLeft};
    let width=box.clientWidth;
    if(typeof ResizeObserver!=='undefined'){
      const observer=new ResizeObserver(()=>{if(box.clientWidth!==width){width=box.clientWidth;reveal();}});
      observer.observe(box);return ()=>observer.disconnect();
    }
  },[day,page,data,selected,view]);
  const amount=(d:number)=>daily?.get(d)??0;
  const value=(d:number)=>heatmapDate(d).label+'：'+(counting?amount(d)+' 次':formatReadingBucketDuration(amount(d),prefs));
  function inspect(input:HTMLInputElement) {
    const stamp=input.valueAsNumber/86400000;
    if(data&&Number.isInteger(stamp)&&stamp>=data.start&&stamp<=data.end)setSelected(stamp);
  }
  return <section className="reading-heatmap" aria-label={title}>
    <h3><CalendarDays size={20} aria-hidden="true"/>{title}</h3>
    {switchable&&<><div className="reading-period-picker heat-mode-picker" role="group" aria-label="热图指标">
      <button type="button" aria-pressed={counting} onClick={()=>setMode('count')}>次数</button><button type="button" aria-pressed={!counting} onClick={()=>setMode('time')}>时长</button>
    </div><p>{counting?'每段有日期的阅读计 1 次。同一本书的多段分别计数，零秒也计入。':'按阅读开始的本地日期合计时长。'}</p></>}
    {!data||!page?<p>暂无有日期的阅读记录</p>:<>
      <div className="heat-page-nav">
        <button type="button" aria-label="查看更早的热图" disabled={page.first===data.start} onClick={()=>setSelected(page.first-1)}><ChevronLeft aria-hidden="true"/></button>
        <span>{heatmapDate(page.first).label} 至 {heatmapDate(page.last).label}</span>
        <button type="button" aria-label="查看更晚的热图" disabled={page.last===data.end} onClick={()=>setSelected(page.last+1)}><ChevronRight aria-hidden="true"/></button>
      </div>
      <div className="heat-calendar"><div className="heat-weekdays" aria-hidden="true">{[...'一二三四五六日'].map(s=><span key={s}>{s}</span>)}</div>
        <div ref={viewport} className="heat-scroller" tabIndex={0} role="group" aria-label={'按周排列的每日阅读'+unit} onScroll={e=>{view.current={day,left:e.currentTarget.scrollLeft};}}>
          <div className="heat-weeks">{page.weeks.map(week=>{
            const dates=Array.from({length:7},(_,i)=>week+i);
            const firstOfMonth=dates.find(d=>d>=data.start&&d<=data.end&&heatmapDate(d).day===1);
            return <div className="heat-week" key={week}>
              <span className="heat-month" aria-hidden="true">{firstOfMonth===undefined?'':heatmapDate(firstOfMonth).month+'月'}</span>
              {dates.map(d=>d<data.start||d>data.end?<span key={d} aria-hidden="true"/>:<span key={d} role="img" aria-label={value(d)} title={value(d)} data-heat-day={d} data-level={heatmapLevel(amount(d),max)} className={'heat-cell'+(d===day?' heat-current':'')}/>)}
            </div>;
          })}</div>
        </div>
      </div>
      <div className="heat-legend" role="group" aria-label={unit+'从少到多，共五级'}><span>少</span>{[0,1,2,3,4].map(n=><i aria-hidden="true" key={n} data-level={n} className="heat-cell"/>)}<span>多</span></div>
      <div className="heat-inspect"><label>查看日期<input type="date" min={heatmapDate(data.start).value} max={heatmapDate(data.end).value} value={heatmapDate(day).value} onInput={e=>inspect(e.currentTarget)} onChange={e=>inspect(e.currentTarget)}/></label>
        <div><button type="button" aria-label={'查看前一天的热图'+unit} disabled={day===data.start} onClick={()=>setSelected(day-1)}><ChevronLeft aria-hidden="true"/></button>
          <output aria-live="polite">{value(day)}</output>
          <button type="button" aria-label={'查看后一天的热图'+unit} disabled={day===data.end} onClick={()=>setSelected(day+1)}><ChevronRight aria-hidden="true"/></button></div>
      </div>
      {applyDay&&<button className="heat-apply-day" onClick={()=>applyDay(heatmapDate(day).value)}>筛选此日记录</button>}
    </>}
  </section>;
}
