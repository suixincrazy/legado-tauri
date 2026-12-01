import {useEffect,useRef,useState} from 'react';
import {Folder,FileText,ArrowUp,RefreshCw,CheckSquare,Square} from 'lucide-react';
import {Modal,IconButton} from './ui';
import type {Book} from './model';
import {LOCAL_BOOK_LIMIT,pickLocalFolder,scanLocalFolder,visibleLocalFiles,localBookSupported,localEntryKey,type LocalFolder,type LocalFolderEntry} from './local-folder';
import {LocalFolderBatch,localImportLabels} from './local-folder-batch';
import './local-folder.css';
import {FilenameRuleSettings} from './FilenameRuleSettings';

const message=(error:unknown)=>error instanceof Error?error.message:String(error);
const size=(value:number)=>value<1024?`${value} B`:value<1024*1024?`${(value/1024).toFixed(1)} KB`:`${(value/1024/1024).toFixed(1)} MB`;
const selectable=(entry:LocalFolderEntry)=>!entry.directory&&localBookSupported(entry.name)&&entry.size<=LOCAL_BOOK_LIMIT;
export function LocalFolderImport({books,close,refresh,notify}:{books:Book[];close:()=>void;refresh:()=>Promise<void>;notify:(text:string)=>void}) {
  const [folder,setFolder]=useState<LocalFolder|null>(null),[path,setPath]=useState<string[]>([]),[recursive,setRecursive]=useState(false);
  const [entries,setEntries]=useState<LocalFolderEntry[]>([]),[query,setQuery]=useState(''),[sort,setSort]=useState<'name'|'size'|'time'>('name'),[chosen,setChosen]=useState<Set<string>>(new Set());
  const [picking,setPicking]=useState(false),[listing,setListing]=useState(false),[count,setCount]=useState(0),[error,setError]=useState(''),[notice,setNotice]=useState(''),[warnings,setWarnings]=useState<string[]>([]);
  const [batch,setBatch]=useState<LocalFolderBatch|null>(null),[editingRule,setEditingRule]=useState(false);
  const active=useRef<AbortController|null>(null),folderRef=useRef<LocalFolder|null>(null),batchRef=useRef<LocalFolderBatch|null>(null),alive=useRef(true),pickRef=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;active.current?.abort();batchRef.current?.cancel();void folderRef.current?.close().catch(()=>{});};},[]);
  const scan=async(current:LocalFolder,nextPath:string[],deep:boolean)=>{
    active.current?.abort();const controller=new AbortController();active.current=controller;
    setListing(true);setCount(0);setEntries([]);setChosen(new Set());setWarnings([]);setError('');setNotice('');setPath(nextPath);setRecursive(deep);setQuery('');
    try{const result=await scanLocalFolder(current,nextPath,deep,controller.signal,n=>{if(alive.current&&!controller.signal.aborted)setCount(n);});if(alive.current&&!controller.signal.aborted){setEntries(result.entries);setWarnings(result.errors);setCount(result.scanned);}}
    catch(error){if(alive.current&&!controller.signal.aborted)setError(message(error));}
    finally{if(active.current===controller){active.current=null;if(alive.current)setListing(false);}}
  };
  const pick=async()=>{
    if(pickRef.current)return;pickRef.current=true;setPicking(true);setError('');
    try{
      const next=await pickLocalFolder();
      if(!alive.current){await next?.close();return;}
      if(!next){setNotice('已取消选择，书库和当前目录保持不变');return;}
      active.current?.abort();const previous=folderRef.current;folderRef.current=next;setFolder(next);await previous?.close();
      if(alive.current)void scan(next,[],false);else await next.close();
    }catch(error){if(alive.current)setError(message(error));}
    finally{pickRef.current=false;if(alive.current)setPicking(false);}
  };
  const stopScan=()=>{active.current?.abort();active.current=null;setListing(false);setEntries([]);setChosen(new Set());setNotice('扫描已取消，未导入任何书籍；可重新扫描');};
  const visible=visibleLocalFiles(entries,query,sort),files=visible.filter(selectable),selected=files.filter(entry=>chosen.has(localEntryKey(entry)));
  const choose=(entry:LocalFolderEntry)=>setChosen(old=>{const next=new Set(old),key=localEntryKey(entry);if(next.has(key))next.delete(key);else next.add(key);return next;});
  const confirm=()=>{if(!folder||!selected.length||listing||batchRef.current)return;const next=new LocalFolderBatch(folder,selected,recursive?undefined:path.at(-1)||folder.name);batchRef.current=next;setBatch(next);setChosen(new Set());};
  const busy=picking||listing;
  return <Modal title="本地目录导入" close={close} bodyClassName="local-folder-body" actions={<><IconButton label="文件名规则" disabled={busy} onClick={()=>setEditingRule(true)}><FileText/></IconButton><button className="local-folder-pick" disabled={busy} onClick={()=>void pick()}>{picking?'正在选择':'选择目录'}</button></>}>
    {!folder?<div className="local-folder-empty"><p>选择一个目录，扫描 TXT 与文字 EPUB，核对清单后批量导入。</p><p>每本最多 50 MB；原文件保留不动，导入创建独立副本。</p><button className="primary" disabled={picking} onClick={()=>void pick()}>选择本地目录</button></div>:<>
      <div className="local-folder-path"><IconButton label="返回上级目录" disabled={busy||!path.length} onClick={()=>void scan(folder,path.slice(0,-1),recursive)}><ArrowUp/></IconButton><button className="local-folder-root" title={[folder.name,...path].join('/')} disabled={busy} onClick={()=>void scan(folder,[],recursive)} aria-label="返回所选根目录">{[folder.name,...path].join('/')}</button><IconButton label="重新扫描目录" disabled={busy} onClick={()=>void scan(folder,path,recursive)}><RefreshCw/></IconButton></div>
      <div className="local-folder-filter"><input aria-label="筛选本地文件" placeholder="筛选名称或相对路径" value={query} disabled={busy} onChange={event=>{setQuery(event.target.value);setChosen(new Set());}}/><select aria-label="本地文件排序" value={sort} disabled={busy} onChange={event=>setSort(event.target.value as typeof sort)}><option value="name">名称排序</option><option value="size">大小降序</option><option value="time">修改时间降序</option></select></div>
      <div className="local-folder-scope"><select aria-label="扫描范围" disabled={busy} value={recursive?'recursive':'current'} onChange={event=>void scan(folder,path,event.target.value==='recursive')}><option value="current">当前目录</option><option value="recursive">含子目录扫描</option></select><span role="status">{listing?`已扫描 ${count} 项`:`显示 ${visible.length} 项 · 已选 ${selected.length}`}</span>{listing&&<button onClick={stopScan}>取消扫描</button>}</div>
      <div className="local-folder-list">
        <details className="local-folder-help"><summary>范围与选择说明</summary><p>{folder.note}</p><p>更换目录、扫描范围、刷新或筛选会清空选择；排序保留选择。全选与反选仅处理当前可见的可导入文件。最多扫描 10000 项。</p></details>
        {!!warnings.length&&<div role="alert"><p>部分目录未扫描：</p><ul>{warnings.map((value,i)=><li key={i}>{value}</li>)}</ul></div>}
        {!listing&&!visible.length&&!error&&<p>{notice?'重新扫描以查看文件':query?'没有匹配的文件':'此范围没有文件'}</p>}
        <ul aria-label="本地目录文件">{visible.map(entry=>{
          const key=localEntryKey(entry),copies=books.filter(book=>book.localFileName===entry.name||book.name===entry.name.replace(/\.(txt|epub)$/i,'')).length;
          return <li key={key}><button className="local-folder-entry" role={selectable(entry)?'checkbox':undefined} aria-checked={selectable(entry)?chosen.has(key):undefined} disabled={!entry.directory&&!selectable(entry)} onClick={()=>entry.directory?void scan(folder,entry.path,recursive):choose(entry)}>
            {entry.directory?<Folder aria-hidden="true"/>:selectable(entry)?chosen.has(key)?<CheckSquare aria-hidden="true"/>:<Square aria-hidden="true"/>:<FileText aria-hidden="true"/>}
            <span><strong>{entry.name}</strong><small>{entry.path.join('/')}</small><small>{entry.directory?'文件夹':`${entry.name.split('.').pop()?.toUpperCase()} · ${size(entry.size)} · ${entry.modified?new Date(entry.modified).toLocaleString():'修改时间未知'}`}</small>{!entry.directory&&<small>{!localBookSupported(entry.name)?'暂不支持此格式':entry.size>LOCAL_BOOK_LIMIT?'超过 50 MB，无法导入':copies?`书架已有 ${copies} 本同名或同文件名书籍；导入新副本`:''}</small>}</span>
          </button></li>;
        })}</ul>
      </div>
      <div className="local-folder-actions"><button disabled={busy||!files.length} onClick={()=>setChosen(new Set(files.map(localEntryKey)))}>全选可见</button><button disabled={busy||!files.length} onClick={()=>setChosen(new Set(files.filter(entry=>!chosen.has(localEntryKey(entry))).map(localEntryKey)))}>反选可见</button><button className="primary" disabled={busy||!selected.length} onClick={confirm}>导入所选（{selected.length}）</button></div>
    </>}
    {error&&<p className="local-folder-message" role="alert">{error}</p>}{notice&&<p className="local-folder-message" role="status">{notice}</p>}
    {editingRule&&<FilenameRuleSettings close={()=>setEditingRule(false)} notify={notify}/>}
    {batch&&<LocalFolderBatchDialog batch={batch} close={()=>{if(!batch.running){batchRef.current=null;setBatch(null);}}} refresh={refresh} notify={notify}/>}
  </Modal>;
}

export function LocalFolderBatchDialog({batch,close,refresh,notify}:{batch:LocalFolderBatch;close:()=>void;refresh:()=>Promise<void>;notify:(text:string)=>void}) {
  const [items,setItems]=useState(()=>batch.snapshot()),[started,setStarted]=useState(false),[stopping,setStopping]=useState(false),[confirmStop,setConfirmStop]=useState(false),[refreshing,setRefreshing]=useState(false);
  const [grouped,setGrouped]=useState(false),[groupName,setGroupName]=useState(batch.suggestedGroupName||''),[preparing,setPreparing]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),working=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;batch.cancel();};},[batch]);
  const success=items.filter(item=>item.status==='success').length,failed=items.filter(item=>item.status==='failed').length,cancelled=items.filter(item=>item.status==='cancelled').length;
  const run=async(mode:'pending'|'failed'|'cancelled')=>{
    if(working.current)return;working.current=true;setStopping(false);setError('');
    try{
      if(!started){setPreparing(true);await batch.configureGroup(grouped?groupName:null);if(!alive.current)return;setPreparing(false);setStarted(true);}
      await batch.run(mode,next=>{if(alive.current)setItems(next);});if(alive.current)setRefreshing(true);await refresh().catch(()=>{if(alive.current)notify('书籍已保存，重新打开书架后可见');});
    }catch(error){if(alive.current)setError(message(error));}
    finally{working.current=false;if(alive.current){setRefreshing(false);setPreparing(false);}}
  };
  const stop=()=>{batch.cancel();setStopping(true);setConfirmStop(false);};
  const leave=()=>batch.running?setConfirmStop(true):close();
  const kind=batch.archive?'ZIP':'目录';
  return <Modal title={started?`${kind}导入结果`:`确认${kind}导入`} close={leave} bodyClassName="local-batch-body">
    <p>{batch.name} · {started?'取消会停止后续处理，已成功的副本保留。':`为每个${batch.archive?'成员':'文件'}创建新的书架副本，保留已有书、进度和书签。`}</p>
    <p role="status" aria-live="polite">{batch.running?stopping?'正在取消':'正在导入':preparing?'正在检查分组':refreshing?'正在更新书架':started?'本次已结束':'等待确认'} · 共 {items.length} 本 · 成功 {success} · 失败 {failed} · 取消 {cancelled}</p>
    <div className="local-batch-content">
      {!started&&batch.suggestedGroupName&&<div className="local-directory-group"><label><input type="checkbox" aria-label="创建目录分组" checked={grouped} disabled={preparing} onChange={event=>{setGrouped(event.target.checked);setError('');}}/>创建目录分组</label>{grouped&&<><input aria-label="新分组名称" placeholder="新分组名称" value={groupName} disabled={preparing} onChange={event=>{setGroupName(event.target.value);setError('');}}/><p>默认使用当前目录名，可修改。仅本次成功的新副本入组；同名组不会合并，全部失败或取消时不创建空组。</p></>}</div>}
      {started&&batch.group&&<p className="local-directory-group-summary" role="status">{batch.group.created?'成功副本已加入新分组':'首本成功导入后创建分组'}：{batch.group.name}。重试和继续使用本批次分组。</p>}
      {error&&<p role="alert">{error}</p>}
      <ol className="local-batch-list" aria-label={`${kind}导入清单与结果`}>{items.map(item=><li key={localEntryKey(item.entry)} data-status={item.status}><strong>{item.entry.name}</strong><small>{item.entry.path.join('/')} · {size(item.entry.size)}</small><span>{batch.archive&&item.status==='reading'?'正在解压':localImportLabels[item.status]}{item.bookName?` · 《${item.bookName}》的新副本`:''}</span>{item.warning&&<p>{item.warning}</p>}{item.error&&<p>{item.error}</p>}</li>)}</ol>
    </div>
    <div className="local-batch-actions">{batch.running?<button disabled={stopping} onClick={stop}>{stopping?'正在取消':'取消剩余导入'}</button>:<><button onClick={leave}>{started?'完成':'返回选择'}</button>{!started&&<button className="primary" disabled={preparing} onClick={()=>void run('pending')}>开始批量导入</button>}{!!failed&&<button disabled={refreshing} onClick={()=>void run('failed')}>重试失败项（{failed}）</button>}{!!cancelled&&<button disabled={refreshing} onClick={()=>void run('cancelled')}>继续已取消项（{cancelled}）</button>}</>}</div>
    {confirmStop&&<Modal title={`停止${kind}导入？`} close={()=>setConfirmStop(false)} page={false} centered><p>已成功的 {success} 本会保留，停止后显示逐项结果。</p><div className="local-batch-actions"><button onClick={()=>setConfirmStop(false)}>继续导入</button><button onClick={stop}>停止并查看结果</button></div></Modal>}
  </Modal>;
}
