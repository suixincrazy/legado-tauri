import {useEffect,useLayoutEffect,useMemo,useRef,useState,type MutableRefObject} from 'react';
import type {Book,ReadingRecord,SearchResult,Source} from './model';
import {searchSource} from './sources';
import {mergeSearchResults} from './search-model';
import {searchIndicators} from './search-indicators';
import {safeSourceError} from './source-management';
import {Cover,Modal} from './ui';
import {SearchResultButton,SearchResultPreview} from './SearchResultPreview';

export function SearchSourceResults({source,query,visible,books,records,markRead,queue,waitFor,close,choose,onAdded,canAdd=true}:{
 onAdded?:(book:Book)=>void;canAdd?:boolean;
 source:Source;query:string;visible:boolean;books:Book[];records:ReadingRecord[];markRead:boolean;
 queue:MutableRefObject<Promise<unknown>|null>;waitFor:Promise<unknown>|null;close:()=>void;choose:(result:SearchResult)=>void;
}){
 const [preview,setPreview]=useState<SearchResult|null>(null);
 const [results,setResults]=useState<SearchResult[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[end,setEnd]=useState(false),[stopped,setStopped]=useState(false);
 const rows=useRef<SearchResult[]>([]),page=useRef(1),attempted=useRef(false),controller=useRef<AbortController|null>(null),scroll=useRef(0),list=useRef<HTMLDivElement>(null);
 const indicator=useMemo(()=>searchIndicators(books,records),[books,records]);
 const stop=()=>{if(!controller.current){setBusy(false);return;}controller.current.abort();controller.current=null;setBusy(false);setStopped(true);};
 const load=()=>{
  if(controller.current||end)return null;
  const next=new AbortController(),previous=queue.current;controller.current=next;attempted.current=true;setBusy(true);setStopped(false);setError('');
  const task=(async()=>{
   await Promise.all([previous?.catch(()=>{}),waitFor?.catch(()=>{})]);if(next.signal.aborted)return;
   const items=await searchSource(source,query,false,undefined,page.current,{signal:next.signal});if(next.signal.aborted)return;
   const merged=mergeSearchResults(rows.current,items);setEnd(!items.length||merged.length===rows.current.length);rows.current=merged;setResults(merged);page.current++;
  })().catch(error=>{if(!next.signal.aborted)setError(safeSourceError(error));}).finally(()=>{if(queue.current===task)queue.current=null;if(controller.current===next){controller.current=null;setBusy(false);}});
  queue.current=task;
  return next;
 };
 useEffect(()=>{let initial:AbortController|null=null;if(visible&&!attempted.current)initial=load();return()=>{const active=controller.current;if(!active)return;active.abort();controller.current=null;setBusy(false);if(active===initial)attempted.current=false;};},[visible]);
 useLayoutEffect(()=>{if(visible&&list.current)list.current.scrollTop=scroll.current;},[visible]);
 const dismiss=()=>{stop();setPreview(null);close();};
 if(!visible)return null;
 return <div className="search-source-overlay"><Modal title={source.bookSourceName+' · 搜索结果'} close={dismiss} bodyClassName="search-source-body">
  <div className="search-source-context">关键词：{query}</div>
  <div ref={list} className="search-source-results" onScroll={event=>{scroll.current=event.currentTarget.scrollTop;}}>
   {results.map(result=>{const status=indicator([result],markRead);return <SearchResultButton className="original-search-result" key={result.url} choose={()=>{dismiss();choose(result);}} preview={()=>setPreview(result)}><div className="search-cover"><Cover book={result} restricted/></div><div className="search-result-info"><h3>{status&&<i className={status+'-dot'} role="img" aria-label={status==='shelf'?'已在书架':'有阅读记录'}/>}<span>{result.name}</span></h3><p>{result.author}</p>{result.latestChapterTitle&&<p>{result.latestChapterTitle}</p>}<p className="search-intro">{result.intro}</p></div></SearchResultButton>;})}
   {busy?<div className="search-source-status" role="status">正在加载…<button onClick={stop}>停止加载</button></div>:error?<div className="search-source-status" role="alert"><span>{error}</span><button onClick={load}>重试</button></div>:end?<p className="search-source-status">{results.length?'已显示全部结果':'没有搜索到书籍'}</p>:<div className="search-source-status">{stopped&&<span>已停止加载</span>}<button onClick={load}>{stopped?'继续加载':'加载下一页'}</button></div>}
  </div>
 </Modal>{preview&&<SearchResultPreview items={[preview]} sources={[source]} books={books} close={()=>setPreview(null)} choose={result=>{dismiss();choose(result);}} added={onAdded} canAdd={canAdd}/>}</div>;
}
