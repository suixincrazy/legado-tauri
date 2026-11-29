import {useLayoutEffect,useMemo,useRef,useState,type RefObject} from 'react';
import {CalendarDays,ChevronLeft,ChevronRight} from 'lucide-react';
import type {ReadingRecord,Settings} from './model';
import {formatReadingBucketDuration} from './reading-records';
import {heatmapDate,heatmapLevel,heatmapPage,readingHeatmap,type ReadingHeatmapView} from './reading-heatmap';

export function ReadingTimeHeatmap({records,prefs,view}:{records:ReadingRecord[];prefs:Settings;view:RefObject<ReadingHeatmapView|undefined>}) {
  const data=useMemo(()=>readingHeatmap(records),[records]);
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
  const value=(d:number)=>heatmapDate(d).label+'：'+formatReadingBucketDuration(data?.daily.get(d)??0,prefs);
  function inspect(input:HTMLInputElement) {
    const stamp=input.valueAsNumber/86400000;
    if(data&&Number.isInteger(stamp)&&stamp>=data.start&&stamp<=data.end)setSelected(stamp);
  }
  return <section className="reading-heatmap" aria-label="全库阅读时长热图">
    <h3><CalendarDays size={20} aria-hidden="true"/>全库阅读时长热图</h3>
    {!data||!page?<p>暂无有日期的阅读记录</p>:<>
      <div className="heat-page-nav">
        <button type="button" aria-label="查看更早的热图" disabled={page.first===data.start} onClick={()=>setSelected(page.first-1)}><ChevronLeft aria-hidden="true"/></button>
        <span>{heatmapDate(page.first).label} 至 {heatmapDate(page.last).label}</span>
        <button type="button" aria-label="查看更晚的热图" disabled={page.last===data.end} onClick={()=>setSelected(page.last+1)}><ChevronRight aria-hidden="true"/></button>
      </div>
      <div className="heat-calendar"><div className="heat-weekdays" aria-hidden="true">{[...'一二三四五六日'].map(s=><span key={s}>{s}</span>)}</div>
        <div ref={viewport} className="heat-scroller" tabIndex={0} role="group" aria-label="按周排列的每日阅读时长" onScroll={e=>{view.current={day,left:e.currentTarget.scrollLeft};}}>
          <div className="heat-weeks">{page.weeks.map(week=>{
            const dates=Array.from({length:7},(_,i)=>week+i);
            const firstOfMonth=dates.find(d=>d>=data.start&&d<=data.end&&heatmapDate(d).day===1);
            return <div className="heat-week" key={week}>
              <span className="heat-month" aria-hidden="true">{firstOfMonth===undefined?'':heatmapDate(firstOfMonth).month+'月'}</span>
              {dates.map(d=>d<data.start||d>data.end?<span key={d} aria-hidden="true"/>:<span key={d} role="img" aria-label={value(d)} title={value(d)} data-heat-day={d} data-level={heatmapLevel(data.daily.get(d)??0,data.max)} className={'heat-cell'+(d===day?' heat-current':'')}/>)}
            </div>;
          })}</div>
        </div>
      </div>
      <div className="heat-legend" aria-label="时长从少到多，共五级"><span>少</span>{[0,1,2,3,4].map(n=><i aria-hidden="true" key={n} data-level={n} className="heat-cell"/>)}<span>多</span></div>
      <div className="heat-inspect"><label>查看日期<input type="date" min={heatmapDate(data.start).value} max={heatmapDate(data.end).value} value={heatmapDate(day).value} onInput={e=>inspect(e.currentTarget)} onChange={e=>inspect(e.currentTarget)}/></label>
        <div><button type="button" aria-label="查看前一天的热图时长" disabled={day===data.start} onClick={()=>setSelected(day-1)}><ChevronLeft aria-hidden="true"/></button>
          <output aria-live="polite">{value(day)}</output>
          <button type="button" aria-label="查看后一天的热图时长" disabled={day===data.end} onClick={()=>setSelected(day+1)}><ChevronRight aria-hidden="true"/></button></div>
      </div>
    </>}
  </section>;
}
