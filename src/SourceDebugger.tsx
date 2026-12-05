import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Source } from './model';
import { debugSource } from './source-debug';
import { exploreKinds, type ExploreKind } from './sources';
import {clearExploreCache} from './source-explore-cache';
import type { SourceEvent } from './source-trace';
import { safeSourceError } from './source-management';
import { SourceHelp } from './SourceHelp';
import { IconButton, Modal } from './ui';
import { LegadoIcon } from './LegadoIcon';
import { QrScanner } from './QrScanner';
import {sourceSnapshot} from './source-check-model';
import {sourceDebugInput} from './source-keyword';
import './source-debugger.css';

const phaseNames = { search: '搜索', explore: '发现', info: '详情', toc: '目录', content: '正文' };
const rawNames = { search: '搜索源码', info: '书籍源码', toc: '目录源码', content: '正文源码' };
type RawKey = keyof typeof rawNames;
type ResponseEvent = Extract<SourceEvent, { type: 'response' }>;
type LogRow = { time: number; text: string };

export function SourceDebugger({ source, close }: { source: Source; close: () => void }) {
  const [toolbar, setToolbar] = useState<HTMLElement | null>(null);
  const [input, setInput] = useState(()=>sourceDebugInput(source)), [showHints, setShowHints] = useState(true);
  const inputState=useRef({sourceUrl:source.bookSourceUrl,edited:false});
  const changeInput=(value:string)=>{inputState.current.edited=true;setInput(value);};
  const [activity,setActivity]=useState<''|'debug'|'discovery'>('');
  const [menu, setMenu] = useState(false), [help, setHelp] = useState(false), [raw, setRaw] = useState<RawKey | null>(null);
  const [scan, setScan] = useState(false);
  const [responses, setResponses] = useState<Partial<Record<RawKey, ResponseEvent>>>({}), [rows, setRows] = useState<LogRow[]>([]);
  const [kinds, setKinds] = useState<ExploreKind[]>([]), [kind, setKind] = useState(0), [exploreError, setExploreError] = useState('');
  const controller = useRef<AbortController | null>(null), sequence = useRef(0);
  const pending = useRef<Promise<unknown> | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const add = (text: string, time = Date.now()) => setRows(previous => [...previous.slice(-299), { time, text }]);
  const cancelWork=()=>{sequence.current++;controller.current?.abort();controller.current=null;};
  const execute=async(mode:'debug'|'discovery',action:(signal:AbortSignal,current:()=>boolean)=>Promise<void>)=>{
    const previous=pending.current;cancelWork();const token=sequence.current,next=new AbortController();controller.current=next;setActivity(mode);
    const current=()=>token===sequence.current&&!next.signal.aborted;
    const task=(async()=>{await previous?.catch(()=>{});if(current())await action(next.signal,current);})();pending.current=task;
    try{await task;}
    catch(error){if(current()){if(mode==='discovery')setExploreError(safeSourceError(error));else add(`︽${safeSourceError(error)}`);}}
    finally{if(pending.current===task)pending.current=null;if(current()){controller.current=null;setActivity('');}}
  };
  const refreshExplore=(force=false)=>{
    setExploreError('');return execute('discovery',async(signal,current)=>{
      if(force)await clearExploreCache([source.bookSourceUrl]);if(!current())return;
      const values=await exploreKinds(source,{signal});if(current()){setKinds(values.filter(item=>item.url));setKind(0);}
    });
  };
  const sourceKey=sourceSnapshot(source);
  useEffect(() => {
    if(inputState.current.sourceUrl!==source.bookSourceUrl)inputState.current={sourceUrl:source.bookSourceUrl,edited:false};
    if(!inputState.current.edited)setInput(sourceDebugInput(source));
    setToolbar(document.getElementById('source-debug-toolbar'));setRows([]);setResponses({});setKinds([]);setKind(0);setRaw(null);setMenu(false);setScan(false);setHelp(false);setShowHints(true);void refreshExplore();
    return cancelWork;
  }, [sourceKey]);
  const stop = () => {cancelWork();setActivity('');if(activity==='discovery')setExploreError('已停止加载发现');else if(activity==='debug')add('︽已停止调试');};
  const leave = () => {cancelWork();close();};
  useEffect(() => {
    const page = toolbar?.closest('[role="dialog"]');
    const back = (event: Event) => { if (menu) { event.preventDefault(); setMenu(false); } };
    page?.addEventListener('legado-page-back', back);
    return () => page?.removeEventListener('legado-page-back', back);
  }, [toolbar, menu]);
  const run = async (value = input) => {
    if (!value.trim()) { field.current?.focus(); return; }
    changeInput(value); setMenu(false); setShowHints(false); field.current?.blur(); setRows([]); setResponses({});setRaw(null);
    let phase = '';
    add('︾开始解析');
    await execute('debug',async(signal,current)=>{
      const result = await debugSource(source, value, { signal, onEvent: event => {
        if (!current()) return;
        if (phase !== event.phase) { phase = event.phase; add(`︾开始解析${phaseNames[event.phase]}页`, event.time); }
        if (event.type === 'response') {
          const key = event.phase === 'explore' ? 'search' : event.phase;
          setResponses(previous => event.origin === 'request' && previous[key]?.origin === 'page' ? previous : { ...previous, [key]: event });
          if (event.origin !== 'page') add(`≡获取成功:${event.url}${event.status === undefined ? '' : ` (${event.status})`}`, event.time);
        } else if (event.type === 'log') add(event.text, event.time);
        else add(`┌${event.type === 'rule' ? event.rule : event.name}\n└${event.value}`, event.time);
      } });
      if(current())add(`︽正文页解析完成\n${result.book.chapters[result.book.chapter].title}\n${result.content.slice(0, 12000)}`);
    });
  };
  const prefix = (value: string) => { const next = input.startsWith(value) ? input : value + input; changeInput(next); if (input.length > 2) void run(next); else field.current?.focus(); };
  const actions = <><form className="source-debug-search" onSubmit={event => { event.preventDefault(); void run(); }}><input ref={field} aria-label="调试输入" placeholder="搜索关键字或调试地址" value={input} onFocus={() => setShowHints(true)} onChange={event => changeInput(event.target.value)} spellCheck={false} autoCorrect="off" autoCapitalize="off" /><button type="submit" className="icon-button" aria-label="开始调试"><LegadoIcon name="ic_search" /></button></form>{activity && <IconButton label={activity==='discovery'?'停止加载发现':'停止调试'} onClick={stop}><LegadoIcon name="ic_stop_black_24dp" /></IconButton>}<IconButton label="扫描二维码" onClick={() => {stop();setMenu(false);setScan(true);}}><LegadoIcon name="ic_scan" /></IconButton><IconButton label="调试菜单" onClick={() => setMenu(!menu)}><LegadoIcon name="ic_more_vert" /></IconButton></>;
  return <Modal title="调试源" toolbarId="source-debug-toolbar" bodyClassName="source-debug-body" close={leave}>
    {toolbar && createPortal(actions, toolbar)}
    <div className="source-debugger">
      {menu && <><button className="source-panel-dismiss" aria-label="关闭调试菜单" onClick={() => setMenu(false)} /><div className="source-popup" role="menu" aria-label="调试菜单">{(Object.keys(rawNames) as RawKey[]).map(key => <button key={key} role="menuitem" onClick={() => { setRaw(key); setMenu(false); }}>{rawNames[key]}</button>)}<button role="menuitem" onClick={() => { setMenu(false); setShowHints(true); void refreshExplore(true); }}>刷新发现</button><button role="menuitem" onClick={() => { setMenu(false); setHelp(true); }}>帮助</button></div></>}
      {showHints ? <div className="source-debug-hints">
        <p>调试搜索&gt;&gt;输入关键字，如：</p><div><button onClick={() => void run(sourceDebugInput(source))}>{sourceDebugInput(source)}</button><button onClick={() => void run('系统')}>系统</button></div>
        <p>调试发现&gt;&gt;输入发现URL，如：</p>{activity==='discovery'&&<p role="status">正在加载发现…</p>}{exploreError && <><p role="alert" className="warning">{exploreError}</p><button onClick={()=>void refreshExplore(true)}>重新加载发现</button></>}{kinds.length > 1 && <select aria-label="选择发现" value={kind} onChange={event => setKind(Number(event.target.value))}>{kinds.map((item, index) => <option key={index} value={index}>{item.title}</option>)}</select>}<button disabled={!kinds[kind]} onClick={() => { const item = kinds[kind]; if (item) void run(`${item.title}::${item.url}`); }}>{kinds[kind] ? `${kinds[kind].title}::${kinds[kind].url}` : '未配置发现'}</button>
        <p>调试详情页&gt;&gt;输入详情页URL，如：</p><button onClick={() => { if (input.trim()) void run(); else field.current?.focus(); }}>https://m.qidian.com/book/1015609210</button>
        <p>调试目录页&gt;&gt;输入目录页URL，如：</p><button onClick={() => prefix('++')}>++https://www.zhaishuyuan.com/read/30394</button>
        <p>调试正文页&gt;&gt;输入正文页URL，如：</p><button onClick={() => prefix('--')}>--https://www.zhaishuyuan.com/chapter/30394/20940996</button>
        {!!rows.length && <button onClick={() => { field.current?.blur(); setShowHints(false); }}>返回调试日志</button>}
      </div> : <><p className="source-debug-state" role="status">{activity==='debug' ? '正在解析…' : '调试结束'}</p><ol className="source-debug-log">{rows.map((row, index) => <li key={index}><time>{new Date(row.time).toLocaleTimeString('zh-CN', { hour12: false })}</time><pre>{row.text}</pre></li>)}</ol></>}
    </div>
    {raw && <Modal title={rawNames[raw]} close={() => setRaw(null)}><div className="source-debug-raw">{responses[raw] ? <><p>{responses[raw]!.url}</p><pre>{responses[raw]!.body}</pre></> : <p>暂无源码</p>}</div></Modal>}
    {scan && <QrScanner close={() => setScan(false)} scanned={text => { setScan(false); void run(text); }} />}
    {help && <SourceHelp topic="debug" close={() => setHelp(false)} />}
  </Modal>;
}
