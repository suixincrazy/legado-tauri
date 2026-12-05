import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Source } from './model';
import { exploreKinds, type ExploreKind } from './sources';
import { exploreUi } from './source-explore';
import { safeSourceError } from './source-management';
import {clearExploreCache} from './source-explore-cache';

export function SourceDiscover({source,browse,login,inline=false}:{source:Source;browse:(url:string)=>void;login:()=>void;inline?:boolean}) {
  const [items,setItems]=useState<ExploreKind[]>([]),[labels,setLabels]=useState<string[]>([]),[values,setValues]=useState<Record<string,string>>({});
  const [error,setError]=useState(''),[busy,setBusy]=useState(true),[revision,setRevision]=useState(0),[stopped,setStopped]=useState(false);
  const currentValues=useRef(values);currentValues.current=values;
  const timers=useRef(new Map<string,ReturnType<typeof setTimeout>>()),controller=useRef<AbortController|null>(null),queue=useRef(Promise.resolve());
  const stop=()=>{controller.current?.abort();timers.current.forEach(clearTimeout);timers.current.clear();setBusy(false);setStopped(true);};
  const reload=async()=>{const current=controller.current;stop();try{await clearExploreCache([source.bookSourceUrl]);if(controller.current===current)setRevision(n=>n+1);}catch(error){if(controller.current===current)setError(safeSourceError(error));}};
  const openCategory=(item:ExploreKind)=>{if(item.title.startsWith('ERROR:'))setError(safeSourceError(item.url));else{stop();browse(item.url!);}};
  useEffect(()=>{
    const next=new AbortController(),previous=queue.current;controller.current=next;setBusy(true);setError('');setStopped(false);setItems([]);setLabels([]);setValues({});
    const task=(async()=>{
      await previous.catch(()=>{});if(next.signal.aborted)return;
      const items=await exploreKinds(source,{signal:next.signal});if(next.signal.aborted)return;
      const ui=await exploreUi(source,items,undefined,{signal:next.signal});
      if(!next.signal.aborted){setItems(items);setLabels(ui.labels);setValues(ui.values);}
    })().catch(error=>{if(!next.signal.aborted){if(error?.name==='AbortError')setStopped(true);else setError(safeSourceError(error));}}).finally(()=>{if(!next.signal.aborted&&queue.current===task)setBusy(false);});
    queue.current=task;
    return()=>{next.abort();if(controller.current===next)controller.current=null;timers.current.forEach(clearTimeout);timers.current.clear();};
  },[source,revision]);
  const act=(item:ExploreKind,value?:string)=>{
    const next=controller.current;if(!next||next.signal.aborted)return;
    if(value!==undefined)setValues(old=>({...old,[item.title]:value}));
    const execute=()=>{
      if(next.signal.aborted)return;setBusy(true);
      const task=queue.current.then(async()=>{
        if(next.signal.aborted)return;const snapshot={...currentValues.current};setError('');
        try{const ui=await exploreUi(source,items,{title:item.title,value,action:item.action},{signal:next.signal});if(!next.signal.aborted){setLabels(ui.labels);setValues(old=>{const updated={...old};for(const [key,value] of Object.entries(ui.values))if(old[key]===snapshot[key])updated[key]=value;return updated;});if(ui.refresh){await clearExploreCache([source.bookSourceUrl]);if(!next.signal.aborted){next.abort();setRevision(old=>old+1);}}}}
        catch(error){if(!next.signal.aborted)setError(safeSourceError(error));}
      }).finally(()=>{if(!next.signal.aborted&&queue.current===task)setBusy(false);});queue.current=task;
    };
    if(item.type==='text'){clearTimeout(timers.current.get(item.title));timers.current.set(item.title,setTimeout(execute,600));}else execute();
  };
  const style=(item:ExploreKind):CSSProperties=>{const value=item.style;return {flexGrow:value?.layout_flexGrow??0,flexShrink:value?.layout_flexShrink??1,flexBasis:(value?.layout_flexBasisPercent??-1)>=0?`calc(${value!.layout_flexBasisPercent!*100}% - 6px)`:undefined,alignSelf:value?.layout_alignSelf?.replace('_','-'),textAlign:value?.layout_justifySelf==='flex_start'?'left':value?.layout_justifySelf==='flex_end'?'right':'center'};};
  return <div className="explore-categories">{!inline&&<div className="source-actions"><button className="outlined" onClick={()=>{stop();login();}}>登录 / 设置</button><button className="outlined" disabled={busy} onClick={()=>void reload()}>刷新分类</button></div>}
    {busy&&<div className="explore-loading" role="status">正在加载发现…<button className="text-button" onClick={stop}>停止加载</button></div>}{stopped&&<div className="explore-loading" role="status">已停止加载<button className="text-button" onClick={()=>void reload()}>重新加载</button></div>}{error&&<div role="alert" className="warning">{error}<button className="text-button" onClick={()=>void reload()}>重试</button><button className="text-button" onClick={()=>{stop();login();}}>登录</button></div>}
    <div className="explore-kinds">{items.map((item,index)=>{const label=labels[index]||item.title,value=values[item.title]??'',options=(item.chars||[]).filter(option=>option!=null);return <div className="explore-control" key={index} style={{display:'contents'}}>{item.style?.layout_wrapBefore&&<span className="explore-wrap"/>}{item.type==='text'?<input style={style(item)} aria-label={label} placeholder={label} value={value} onChange={e=>act(item,e.target.value)}/>:item.type==='select'?<label style={style(item)}>{label}<select aria-label={label} value={value} onChange={e=>act(item,e.target.value)}>{options.map(option=><option key={option}>{option}</option>)}</select></label>:item.type==='toggle'?<button style={style(item)} onClick={()=>act(item,options[(options.indexOf(value)+1)%Math.max(1,options.length)]||'')}>{item.style?.layout_justifySelf==='right'?label+value:value+label}</button>:item.type==='button'?<button style={style(item)} onClick={()=>act(item)}>{label}</button>:item.url?<button style={style(item)} onClick={()=>openCategory(item)}>{label}</button>:<span style={style(item)}>{label}</span>}</div>;})}</div>
    {!busy&&!error&&!stopped&&!items.length&&<p className="subtle">书源没有返回发现分类。</p>}
  </div>;
}
