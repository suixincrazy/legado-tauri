import {useEffect,useRef,useState} from 'react';
import {Download,Trash2} from 'lucide-react';
import {isTauri} from '@tauri-apps/api/core';
import {Modal,IconButton} from './ui';
import {saveFile} from './files';
import {remoteBookLog,remoteBookLogIssue,subscribeRemoteBookLog,clearRemoteBookLog,remoteBookLogText,remoteLogOperations,remoteLogStatuses,type RemoteBookLogEntry,type RemoteLogStatus} from './remote-book-log';
import './remote-books.css';

export function RemoteBookLog({close}:{close:()=>void}){
  const [rows,setRows]=useState<RemoteBookLogEntry[]>([]),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [query,setQuery]=useState(''),[status,setStatus]=useState<RemoteLogStatus|'all'>('all'),[detail,setDetail]=useState<RemoteBookLogEntry|null>(null),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false);
  const active=useRef(false),alive=useRef(true);
  useEffect(()=>{
    alive.current=true;let generation=0;
    const load=async()=>{const id=++generation;try{const next=await remoteBookLog();if(alive.current&&id===generation){setRows(next);setError(remoteBookLogIssue());setLoaded(true);}}catch{if(alive.current&&id===generation){setLoaded(true);setError('无法读取日志，请重新打开后重试');}}};
    const unsubscribe=subscribeRemoteBookLog(()=>void load());void load();return()=>{alive.current=false;unsubscribe();};
  },[]);
  const text=query.trim().toLocaleLowerCase(),visible=rows.filter(row=>(status==='all'||row.status===status)&&(!text||[row.server,row.target,row.detail,remoteLogOperations[row.operation]].join(' ').toLocaleLowerCase().includes(text)));
  const run=async(work:()=>Promise<void>)=>{if(active.current)return;active.current=true;setBusy(true);setError('');setNotice('');try{await work();}catch{if(alive.current)setError('操作失败，日志未清空；请检查存储空间后重试');}finally{active.current=false;if(alive.current)setBusy(false);}};
  const exportLogs=()=>run(async()=>{const snapshot=[...visible];try{const saved=await saveFile('remote-book-log.txt',remoteBookLogText(snapshot));if(alive.current)setNotice(saved?isTauri()?`已导出 ${snapshot.length} 条日志`:`已发起导出 ${snapshot.length} 条日志，请在浏览器下载列表确认保存`:'已取消导出，日志保持不变');}catch{if(alive.current)setError('导出失败，请重新选择保存位置后重试');}});
  return <Modal title="远程书籍日志" close={()=>{if(!active.current)close();}} bodyClassName="remote-log-body" actions={<><IconButton label="导出当前日志" disabled={busy||!visible.length} onClick={()=>void exportLogs()}><Download/></IconButton><IconButton label="清空远程书籍日志" disabled={busy||!rows.length} onClick={()=>setConfirm(true)}><Trash2/></IconButton></>}>
    <p className="remote-log-note">仅保留本机最近 200 条结果，重启后保留，不随书库备份或恢复。</p>
    <div className="remote-filter"><input aria-label="筛选操作日志" placeholder="筛选服务器、文件或操作" value={query} onChange={event=>setQuery(event.target.value)}/><select aria-label="日志结果筛选" value={status} onChange={event=>setStatus(event.target.value as typeof status)}><option value="all">全部结果</option>{Object.entries(remoteLogStatuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></div>
    <p className="remote-log-note" role="status" aria-live="polite">{loaded?`显示 ${visible.length} / ${rows.length} 条 · 导出当前筛选结果`:'正在读取日志'}{notice&&` · ${notice}`}</p>
    {error&&<p className="remote-log-note" role="alert">{error}</p>}
    <ol className="remote-log-list" aria-label="远程操作日志列表">{!visible.length&&loaded?<li>{rows.length?'没有匹配的日志':'暂无远程书籍日志'}</li>:visible.map(row=><li key={row.id}><button onClick={()=>setDetail(row)}><time dateTime={new Date(row.time).toISOString()}>{new Date(row.time).toLocaleString()}</time><strong>{remoteLogOperations[row.operation]} · {remoteLogStatuses[row.status]}</strong><span>{[row.server,row.target].filter(Boolean).join(' · ')}</span></button></li>)}</ol>
    {detail&&<Modal title="操作日志详情" close={()=>setDetail(null)} page={false} centered bodyClassName="remote-log-detail"><pre>{remoteBookLogText([detail])}</pre><div className="remote-actions"><button onClick={()=>setDetail(null)}>返回日志</button></div></Modal>}
    {confirm&&<Modal title="清空远程书籍日志？" close={()=>{if(!active.current)setConfirm(false);}} page={false} centered bodyClassName="remote-confirm"><p>清空全部 {rows.length} 条操作日志，包括当前筛选隐藏的条目？书籍、原文、服务器配置、阅读进度和书签保持不变。</p>{error&&<p role="alert">{error}</p>}<div className="remote-actions"><button disabled={busy} onClick={()=>setConfirm(false)}>取消</button><button disabled={busy} onClick={()=>void run(async()=>{await clearRemoteBookLog();if(alive.current){setRows([]);setConfirm(false);setNotice('日志已清空');}})}>清空全部日志</button></div></Modal>}
  </Modal>;
}
