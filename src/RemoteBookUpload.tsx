import {useEffect,useRef,useState} from 'react';
import {ArrowUp,Folder,RefreshCw} from 'lucide-react';
import {Modal,IconButton} from './ui';
import type {Book} from './model';
import * as storage from './storage';
import {originalBookBytes} from './local-book-file';
import {RemoteBookClient,type RemoteBookEntry} from './remote-books';
import {emptyRemoteBooksConfig,remoteBookRoot,validateRemoteBooksConfig,type RemoteBooksConfig} from './remote-books-model';
import {RemoteBookUpload,type UploadState} from './remote-book-write';
import './remote-books.css';

const message=(error:unknown)=>error instanceof Error?error.message:String(error);
export function RemoteBookUploadDialog({book,close}:{book:Book;close:()=>void}) {
  const [config,setConfig]=useState<RemoteBooksConfig>(emptyRemoteBooksConfig),[selected,setSelected]=useState(''),[loaded,setLoaded]=useState(false),[unavailable,setUnavailable]=useState('');
  const [directory,setDirectory]=useState(''),[entries,setEntries]=useState<RemoteBookEntry[]>([]),[listing,setListing]=useState(false),[reload,setReload]=useState(0),[error,setError]=useState('');
  const [name,setName]=useState(book.originalFile?.name||book.localFileName||`${book.name}.${book.kind}`),[state,setState]=useState<UploadState|null>(null),[stopping,setStopping]=useState(false);
  const session=useRef<RemoteBookUpload|null>(null),listingRef=useRef<AbortController|null>(null),alive=useRef(true);
  const server=config.servers.find(item=>item.id===selected),root=server?remoteBookRoot(server.url):'',current=directory||root;
  useEffect(()=>{
    alive.current=true;
    try{originalBookBytes(book);}catch(problem){setUnavailable(message(problem));}
    void storage.preference('remoteBooks',emptyRemoteBooksConfig).then(value=>{validateRemoteBooksConfig(value);if(alive.current){setConfig(value);setSelected(value.selectedId||value.servers[0]?.id||'');}}).catch(problem=>{if(alive.current)setError(message(problem));}).finally(()=>{if(alive.current)setLoaded(true);});
    return()=>{alive.current=false;listingRef.current?.abort();session.current?.cancel();};
  },[book]);
  useEffect(()=>{
    if(!server||!current||unavailable)return;
    const controller=new AbortController();listingRef.current=controller;setListing(true);setEntries([]);setError('');
    void new RemoteBookClient(server).list(current,controller.signal).then(value=>{if(!controller.signal.aborted)setEntries(value.filter(entry=>entry.directory));}).catch(problem=>{if(!controller.signal.aborted)setError(message(problem));}).finally(()=>{if(listingRef.current===controller){listingRef.current=null;setListing(false);}});
    return()=>{controller.abort();if(listingRef.current===controller)listingRef.current=null;};
  },[server,current,reload,unavailable]);
  const changed=(next:UploadState)=>{if(alive.current)setState(next);};
  const leave=()=>{if(session.current?.running){setStopping(true);return;}listingRef.current?.abort();close();};
  const prepare=async()=>{
    if(!server||session.current?.running)return;setError('');
    try{
      const next=new RemoteBookUpload(server,current,name,book);session.current=next;setState(next.snapshot());await next.prepare(changed);
    }catch(problem){setError(message(problem));}
  };
  const busy=!!session.current?.running,relative=root&&current.startsWith(root)?decodeURIComponent(current.slice(root.length)):'';
  const parent=current===root?root:current.slice(0,-1).slice(0,current.slice(0,-1).lastIndexOf('/')+1);
  return <Modal title="上传原始书籍" close={leave} bodyClassName="remote-upload-body">
    {!loaded?<p role="status">正在读取服务器配置</p>:unavailable?<p role="alert">{unavailable}</p>:state?<>
      <p className="remote-batch-location">服务器：{session.current?.server.name}<br/>{state.target}</p>
      <p className="remote-batch-description">只上传导入时保存的原始文件；阅读中的正文编辑不会改动原文件。本地书籍、进度、书签和记录保留。</p>
      <div className="remote-write-result" role="status" aria-live="polite"><p>{state.status==='checking'?'正在检查目标':state.status==='writing'?'正在上传，完成前可停止传输':state.status==='verifying'?'正在读取复核':state.status==='success'?'上传完成':state.status==='conflict'?'远端文件已变化':state.status==='unknown'?'上传结果未知':state.status==='cancelled'?'检查已取消':state.status==='failed'?'无法上传':state.existing?'确认覆盖文件':'确认上传新文件'}</p>{state.detail&&<p>{state.detail}</p>}{state.error&&<p role="alert">{state.error}</p>}{state.existing&&state.status==='ready'&&<p>已检查文件：{state.existing.size===null?'大小未知':`${state.existing.size} 字节`}{state.existing.modified?` · ${new Date(state.existing.modified).toLocaleString()}`:''}</p>}</div>
      <div className="remote-batch-actions">
        {busy?<button disabled={state.status==='verifying'} onClick={()=>{session.current?.cancel();setStopping(false);}}>停止传输并复核</button>:<>
          <button onClick={leave}>{state.status==='success'?'完成':'关闭'}</button>
          {state.status!=='success'&&<button onClick={()=>{session.current=null;setState(null);}}>修改目标</button>}
          {state.status==='ready'?<button className="primary" onClick={()=>void session.current?.run(changed)}>{state.existing?'确认覆盖此版本':'确认上传新文件'}</button>:state.status!=='success'&&<button onClick={()=>void session.current?.prepare(changed)}>重新检查目标</button>}
        </>}
      </div>
    </>:!config.servers.length?<p>尚未添加远程书籍服务器。请先在“远程书籍”添加连接配置，再从书籍详情上传。</p>:<>
      <p className="remote-batch-description">上传保存的原始 TXT 或 EPUB，单文件不超过 50 MB。先选择目录并检查目标，再确认上传。</p>
      <label className="remote-upload-field">服务器<select aria-label="上传服务器" value={selected} onChange={event=>{listingRef.current?.abort();setSelected(event.target.value);setDirectory('');}}>{config.servers.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <nav className="remote-path" aria-label="上传目录导航"><IconButton label="上传返回上级目录" disabled={current===root} onClick={()=>setDirectory(parent)}><ArrowUp/></IconButton><button className="remote-root" aria-label="上传返回根目录" onClick={()=>setDirectory(root)}>根目录{relative&&` / ${relative}`}</button><IconButton label="刷新上传目录" onClick={()=>setReload(value=>value+1)}><RefreshCw/></IconButton></nav>
      <div className="remote-upload-folders" aria-label="上传目标文件夹" aria-busy={listing}>{listing?<p role="status">正在读取文件夹</p>:!entries.length?<p>当前目录没有子文件夹，可直接上传到此目录。</p>:entries.map(entry=><button className="remote-entry" key={entry.url} onClick={()=>setDirectory(entry.url)}><Folder aria-hidden="true"/><span>{entry.name}</span></button>)}</div>
      <label className="remote-upload-field">文件名<input aria-label="上传文件名" value={name} onChange={event=>setName(event.target.value)} autoCapitalize="none" spellCheck={false}/></label>
      {error&&<p role="alert">{error}</p>}
      <div className="remote-batch-actions"><button onClick={leave}>取消</button><button className="primary" disabled={listing||!server||!name.trim()} onClick={()=>void prepare()}>检查上传目标</button></div>
    </>}
    {stopping&&<Modal title="停止上传？" page={false} centered close={()=>setStopping(false)} bodyClassName="remote-confirm"><p>停止在途请求后会读取复核。服务器可能已经写入，取消不会撤回文件；请查看最终结果。</p><div className="remote-actions"><button onClick={()=>setStopping(false)}>继续等待</button><button onClick={()=>{session.current?.cancel();setStopping(false);}}>停止并查看结果</button></div></Modal>}
  </Modal>;
}
