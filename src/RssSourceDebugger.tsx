import {useEffect,useRef,useState} from 'react';
import type {Feed} from './model';
import {all} from './storage';
import {Modal} from './ui';
import {debugRssSource,rssDebugEntry,rssDebugEvent,RSS_DEBUG_ENTRY_LIMIT,type RssDebugEntry,type RssDebugResult,type RssDebugTarget} from './rss-debug';
import type {RssListCursor} from './rss-rule-list';
import type {RuntimeSession} from './source-runtime';
import './rss-debug.css';

const targets={categories:'分类配置',list:'文章列表',search:'搜索',content:'正文'};
export function RssSourceDebugger({feed,close}:{feed:Feed;close:()=>void}){
  const [target,setTarget]=useState<RssDebugTarget>('categories'),[input,setInput]=useState('');
  const [entries,setEntries]=useState<RssDebugEntry[]>([]),[filter,setFilter]=useState('all'),[detail,setDetail]=useState<RssDebugEntry|null>(null);
  const [result,setResult]=useState<RssDebugResult|null>(null),[status,setStatus]=useState('等待开始'),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const current=useRef(0),controller=useRef<AbortController|null>(null),sequence=useRef(0);
  const committed=useRef<{feed:Feed;target:RssDebugTarget;input:string;session:RuntimeSession}|null>(null);
  useEffect(()=>()=>{++current.current;controller.current?.abort();},[]);
  function stop(){++current.current;controller.current?.abort();controller.current=null;setBusy(false);}
  function choose(mode:RssDebugTarget,value=''){stop();setTarget(mode);setInput(value);setResult(null);setError('');setStatus('等待开始');committed.current=null;}
  async function start(cursor:RssListCursor|null=null){
    stop();const id=current.current,abort=new AbortController();controller.current=abort;setBusy(true);setError('');setStatus('正在调试');setResult(null);setDetail(null);
    if(!cursor)setEntries([]);
    const add=(entry:RssDebugEntry)=>{if(id===current.current&&!abort.signal.aborted)setEntries(rows=>[...rows,entry].slice(-RSS_DEBUG_ENTRY_LIMIT));};
    try{
      const saved=cursor?committed.current?.feed:(await all<Feed>('feeds')).find(value=>value.id===feed.id);if(id!==current.current)return;
      if(!saved)throw new Error('订阅源已移除，请重新打开管理页');
      const run=cursor?committed.current!:{feed:JSON.parse(JSON.stringify(saved)) as Feed,target,input,session:{}};committed.current=run;
      const value=await debugRssSource(run.feed,run.target,run.input,{signal:abort.signal,session:run.session,onEvent:event=>add(rssDebugEvent(++sequence.current,event))},cursor);
      if(id!==current.current)return;
      setResult(value);setStatus('调试完成');
      const title=value.categories?`分类：${value.categories.length} 项`:value.list?`文章：${value.list.articles.length} 篇`:`正文：${value.content!.pages} 页`;
      const text=value.content?.body??JSON.stringify(value.categories??value.list,null,2);
      add(rssDebugEntry(++sequence.current,'result',title,text));
    }catch(cause){if(id===current.current){const text=cause instanceof Error?cause.message:String(cause);setError(text);setStatus('调试失败');add(rssDebugEntry(++sequence.current,'error','调试失败',text));}}
    finally{if(id===current.current){controller.current=null;setBusy(false);}}
  }
  const shown=entries.filter(entry=>filter==='all'||entry.kind===filter);
  return <>
    <Modal title="订阅源调试" close={()=>{stop();close();}} wide bodyClassName="rss-debugger">
      <p><strong>{feed.name}</strong></p><p className="subtle">使用已保存的源配置。调试请求由你主动开始；结果和脚本变量仅用于本次调试，退出后不保留。</p>
      <form onSubmit={event=>{event.preventDefault();void start();}}>
        <label className="field">调试目标<select aria-label="订阅调试目标" value={target} onChange={event=>choose(event.target.value as RssDebugTarget)}>{Object.entries(targets).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        {target!=='categories'&&<label className="field">{target==='search'?'搜索关键词':target==='content'?'正文地址':'列表地址（留空使用源地址）'}<input aria-label="订阅调试输入" value={input} maxLength={target==='search'?256:65536} onChange={event=>setInput(event.target.value)}/></label>}
        <div className="rss-debug-controls"><button className="primary" type="submit">{busy?'重新开始':'开始调试'}</button><button type="button" disabled={!busy} onClick={()=>{stop();setStatus('调试已停止');}}>停止调试</button><button type="button" onClick={()=>{stop();setEntries([]);setResult(null);setError('');setDetail(null);setStatus('已清空调试');committed.current=null;}}>清空调试</button></div>
      </form>
      <p role="status">{status}</p>{error&&<p role="alert">{error}</p>}
      {!!result?.categories&&<div className="rss-debug-results">{result.categories.map((category,index)=><button key={index} onClick={()=>choose('list',category.url)}>{category.name}<small>{category.url}</small></button>)}</div>}
      {!!result?.list&&<div className="rss-debug-results"><p>{result.list.articles.length?`${result.list.articles.length} 篇文章`:'没有文章'}{result.list.notice&&' · '+result.list.notice}</p>{result.list.articles.map((article,index)=><button key={index} aria-label={'调试正文 '+article.title} disabled={!committed.current?.feed.legacy?.ruleContent} onClick={()=>choose('content',article.url)}>{article.title}<small>{article.pubDate} {article.url}</small><small>{article.content.slice(0,200)}</small></button>)}{result.list.next&&<button className="outlined" onClick={()=>void start(result.list!.next)}>调试下一页</button>}</div>}
      <label className="field">日志筛选<select aria-label="订阅调试日志筛选" value={filter} onChange={event=>setFilter(event.target.value)}><option value="all">全部</option><option value="response">响应</option><option value="rule">规则</option><option value="log">脚本</option><option value="result">结果</option><option value="error">错误</option></select></label>
      <p className="subtle">最多显示最近 {RSS_DEBUG_ENTRY_LIMIT} 条，每条预览最多 16000 字符；点击查看详情。</p>
      <div className="rss-debug-log">{shown.map(entry=><button key={entry.id} onClick={()=>setDetail(entry)}><strong>{entry.title}</strong><small>{entry.text.slice(0,160)}</small></button>)}</div>
      {!shown.length&&<p className="subtle">暂无匹配日志</p>}
    </Modal>
    {detail&&<Modal title="调试详情" close={()=>setDetail(null)} wide bodyClassName="rss-debug-detail"><p>{detail.title}</p><pre>{detail.text}</pre></Modal>}
  </>;
}
