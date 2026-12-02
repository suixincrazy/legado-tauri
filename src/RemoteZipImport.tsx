import {useEffect,useRef,useState} from 'react';
import {Modal} from './ui';
import type {Book} from './model';
import type {DavProgress} from './backup-transport';
import {RemoteBookClient,type RemoteBookEntry} from './remote-books';
import type {RemoteBookServer} from './remote-books-model';
import {openLocalZip,type LocalZip} from './local-zip';
import {LocalZipImport} from './LocalZipImport';
import {recordRemoteBookEvent,remoteLogOutcome} from './remote-book-log';

const size=(value:number)=>value<1024?`${value} B`:value<1024*1024?`${(value/1024).toFixed(1)} KB`:`${(value/1024/1024).toFixed(1)} MB`;
export function RemoteZipImport({server,entry,books,close,refresh,notify}:{server:RemoteBookServer;entry:RemoteBookEntry;books:Book[];close:()=>void;refresh:()=>Promise<void>;notify:(text:string)=>void}) {
  const [phase,setPhase]=useState<'ready'|'downloading'|'checking'|'cancelled'|'failed'>('ready'),[progress,setProgress]=useState<DavProgress>({received:0,total:null}),[error,setError]=useState(''),[archive,setArchive]=useState<LocalZip|null>(null);
  const active=useRef<AbortController|null>(null),archiveRef=useRef<LocalZip|null>(null),alive=useRef(true),client=useRef(new RemoteBookClient(server));
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;active.current?.abort();void archiveRef.current?.close();};},[]);
  const cancel=()=>{active.current?.abort();active.current=null;setPhase('cancelled');setError('');};
  const leave=()=>{active.current?.abort();active.current=null;close();};
  const download=async()=>{
    if(active.current)return;
    const controller=new AbortController();active.current=controller;setPhase('downloading');setProgress({received:0,total:null});setError('');
    const current=()=>alive.current&&active.current===controller&&!controller.signal.aborted;
    try{
      const file=await client.current.zip(entry,controller.signal,value=>{if(current())setProgress(value);});
      if(!current()){void recordRemoteBookEvent('zipDownload','cancelled',server,entry.name);return;}setPhase('checking');
      const next=await openLocalZip(file.name,file.bytes,controller.signal);
      if(!current()){await next.close();void recordRemoteBookEvent('zipDownload','cancelled',server,entry.name);return;}
      void recordRemoteBookEvent('zipDownload','success',server,entry.name,`已下载并检查 ${next.members.length} 项，等待选择导入`);
      archiveRef.current=next;setArchive(next);
    }catch(error){void recordRemoteBookEvent('zipDownload',controller.signal.aborted?'cancelled':'error',server,entry.name,'',controller.signal.aborted?undefined:error);if(current()){setError(error instanceof Error?error.message:String(error));setPhase('failed');}}
    finally{if(active.current===controller)active.current=null;}
  };
  if(archive)return <LocalZipImport initialArchive={archive} books={books} close={leave} refresh={refresh} notify={notify} onImported={items=>{for(const item of items)void recordRemoteBookEvent('zipImport',remoteLogOutcome(item.status),server,`${entry.name} / ${item.entry.path.join('/')}`,item.status==='success'?'已创建新副本':item.status==='cancelled'?'未导入此项；已成功的副本保留':'',item.error);}}/>;
  const busy=phase==='downloading'||phase==='checking';
  return <Modal title="下载远程 ZIP" close={leave} page={false} centered bodyClassName="remote-confirm remote-zip-download">
    <p>{entry.name}</p><p>{entry.size===null?'大小未知':`目录标注 ${size(entry.size)}`} · 最多 50 MB</p>
    <p>下载完成后选择 TXT 或文字 EPUB 成员，再确认导入新副本。远程 ZIP 和已有书籍保持不变。</p>
    {phase==='downloading'&&<div role="status" aria-live="polite"><p>正在下载 · {size(progress.received)}{progress.total===null?' · 总大小未知':` / ${size(progress.total)}`}</p><progress aria-label="ZIP 下载进度" value={progress.total?progress.received:undefined} max={progress.total||undefined}/></div>}
    {phase==='checking'&&<p role="status">下载完成，正在检查 ZIP 成员</p>}
    {phase==='cancelled'&&<p role="status">已取消，尚未导入书籍；可重新下载</p>}
    {error&&<p role="alert">{error}</p>}
    <div className="remote-actions"><button onClick={busy?cancel:leave}>{busy?'取消下载':'返回目录'}</button><button className="primary" disabled={busy} onClick={()=>void download()}>{phase==='failed'?'重试下载':phase==='cancelled'?'重新下载':'下载并查看成员'}</button></div>
  </Modal>;
}
