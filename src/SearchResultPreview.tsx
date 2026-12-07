import {useEffect,useRef,useState,type PointerEvent,type ReactNode} from 'react';
import type {Book,SearchResult,Source} from './model';
import {Cover,Modal} from './ui';
import {shelfIntroText} from './shelf-intro';
import {loadOnlineBook} from './sources';
import type {RuntimeSession} from './source-runtime';
import * as storage from './storage';
import './search-result-preview.css';

export function SearchResultButton({className,children,choose,preview}:{className:string;children:ReactNode;choose:()=>void;preview:()=>void}){
 const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),held=useRef(false),opened=useRef(false),origin=useRef<{id:number;x:number;y:number}|null>(null);
 const stop=()=>clearTimeout(timer.current),cancel=()=>{stop();held.current=true;origin.current=null;};
 const move=(event:PointerEvent)=>{const start=origin.current;if(start&&event.pointerId===start.id&&Math.hypot(event.clientX-start.x,event.clientY-start.y)>10)cancel();};
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 return <button className={className+' search-preview-trigger'} aria-keyshortcuts="Shift+F10" title="长按或按 Shift+F10 预览" onClick={event=>{if(event.detail===0||!held.current)choose();held.current=false;}}
  onPointerDown={event=>{stop();if(event.isPrimary===false){cancel();return;}held.current=false;opened.current=false;if(event.button!==0)return;origin.current={id:event.pointerId,x:event.clientX,y:event.clientY};timer.current=setTimeout(()=>{held.current=true;opened.current=true;preview();},500);}}
  onPointerMove={move} onPointerUp={event=>{move(event);stop();origin.current=null;}} onPointerCancel={cancel} onPointerLeave={cancel}
  onContextMenu={event=>{event.preventDefault();stop();if(!opened.current&&!held.current){opened.current=true;preview();}held.current=true;}}
  onKeyDown={event=>{if(event.key==='ContextMenu'||event.key==='F10'&&event.shiftKey){event.preventDefault();stop();held.current=true;opened.current=true;preview();}}}>{children}</button>;
}

export function SearchResultPreview({items,sources,books,close,choose,added,canAdd=true}:{items:SearchResult[];sources:Source[];books:Book[];close:()=>void;choose:(result:SearchResult)=>void;added?:(book:Book)=>void;canAdd?:boolean}){
 const [index,setIndex]=useState(0),[busy,setBusy]=useState(false),[saved,setSaved]=useState<Book[]>([]),[error,setError]=useState('');
 const active=useRef<AbortController|null>(null),result=items[index],source=sources.find(source=>source.bookSourceUrl===result.sourceUrl);
 const inShelf=[...books,...saved].some(book=>book.url===result.url&&book.sourceUrl===result.sourceUrl);
 const intro=shelfIntroText(result.intro),dismiss=()=>{active.current?.abort();active.current=null;close();};
 useEffect(()=>()=>{active.current?.abort();active.current=null;},[]);
 const add=async()=>{
  if(active.current||inShelf||!source)return;
  const controller=new AbortController();active.current=controller;setBusy(true);setError('');
  try{
   const [target]=await storage.sourceCheckTargets([source]);if(!target)throw Error('书源已变化，请重新搜索');
   const initial=await storage.sourceState(source.bookSourceUrl),session:RuntimeSession={state:JSON.parse(JSON.stringify(initial))};
   const book=await loadOnlineBook(result,source,{signal:controller.signal,session});
   if(controller.signal.aborted)return;
   const changes=Object.fromEntries(Object.entries(session.state||{}).filter(([key,value])=>JSON.stringify(value)!==JSON.stringify(initial[key])));
   const value=await storage.saveSearchBook(target,book,changes,controller.signal);
   if(controller.signal.aborted)return;
   setSaved(old=>[...old,value]);added?.(value);
  }catch(error){if(!controller.signal.aborted)setError(String(error));}
  finally{if(active.current===controller){active.current=null;setBusy(false);}}
 };
 return <div className="search-result-preview"><Modal title="搜索结果预览" page={false} close={dismiss} bodyClassName="search-preview-body">
  <div className="search-preview-content" tabIndex={0} role="region" aria-label="书籍预览内容">
  <div className="search-preview-heading"><div className="search-preview-cover"><Cover book={result} restricted/></div><div><h3>{result.name}</h3><p>{result.author}</p><p>{result.sourceName}</p>{result.latestChapterTitle&&<p>{result.latestChapterTitle}</p>}{inShelf&&<p role="status">已在书架</p>}</div></div>
  {items.length>1&&<label className="search-preview-candidate">候选书源<select aria-label="预览候选书源" disabled={busy} value={index} onChange={event=>{setIndex(Number(event.target.value));setError('');}}>{items.map((item,i)=><option key={JSON.stringify([item.sourceUrl,item.url])} value={i}>{i+1}. {item.sourceName} · {item.url}</option>)}</select></label>}
  {(result.category||result.wordCount)&&<p className="search-preview-tags">{[result.category,result.wordCount].filter(Boolean).join(' · ')}</p>}
  <div className="search-preview-intro" aria-label="书籍简介">{intro||'暂无简介'}</div>
  </div>
  <div className="search-preview-actions" role="group" aria-label="预览操作">{error&&<p className="search-preview-feedback" role="alert" tabIndex={0}>{error}</p>}{busy&&<p className="search-preview-feedback" role="status">正在读取目录…</p>}<button onClick={dismiss}>{busy?'取消加入':'关闭预览'}</button><button disabled={busy} onClick={()=>{dismiss();choose(result);}}>书籍详情</button>{canAdd&&<button disabled={busy||inShelf||!source} onClick={()=>void add()}>{inShelf?'已在书架':'加入书架'}</button>}</div>
 </Modal></div>;
}
