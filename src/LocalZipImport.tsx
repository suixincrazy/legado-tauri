import {useEffect,useRef,useState} from 'react';
import {FileText,CheckSquare,Square} from 'lucide-react';
import {Modal,IconButton} from './ui';
import type {Book} from './model';
import {localEntryKey} from './local-folder';
import {LocalFolderBatch,type LocalImportItem} from './local-folder-batch';
import {LocalFolderBatchDialog} from './LocalFolderImport';
import {FilenameRuleSettings} from './FilenameRuleSettings';
import {openLocalZip,visibleZipMembers,type LocalZip} from './local-zip';
import {pickZipSource} from './local-zip-picker';
import './local-folder.css';

const message=(error:unknown)=>error instanceof Error?error.message:String(error);
const size=(value:number)=>value<1024?`${value} B`:value<1024*1024?`${(value/1024).toFixed(1)} KB`:`${(value/1024/1024).toFixed(1)} MB`;
export function LocalZipImport({books,close,refresh,notify,initialArchive,onImported}:{books:Book[];close:()=>void;refresh:()=>Promise<void>;notify:(text:string)=>void;initialArchive?:LocalZip;onImported?:(items:LocalImportItem[])=>void}) {
  const [archive,setArchive]=useState<LocalZip|null>(initialArchive||null),[query,setQuery]=useState(''),[type,setType]=useState<'all'|'txt'|'epub'>('all'),[sort,setSort]=useState<'name'|'size'>('name'),[chosen,setChosen]=useState<Set<string>>(new Set());
  const [picking,setPicking]=useState(false),[loading,setLoading]=useState(false),[count,setCount]=useState(0),[error,setError]=useState(''),[notice,setNotice]=useState(''),[editingRule,setEditingRule]=useState(false),[batch,setBatch]=useState<LocalFolderBatch|null>(null);
  const active=useRef<AbortController|null>(null),archiveRef=useRef<LocalZip|null>(initialArchive||null),batchRef=useRef<LocalFolderBatch|null>(null),alive=useRef(true),pickRef=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;active.current?.abort();batchRef.current?.cancel();if(!initialArchive)void archiveRef.current?.close();};},[]);
  const pick=async()=>{
    if(pickRef.current)return;pickRef.current=true;setPicking(true);setError('');setNotice('');
    const controller=new AbortController();active.current=controller;
    try{
      const file=await pickZipSource();if(!alive.current||controller.signal.aborted)return;
      setPicking(false);if(!file){setNotice('已取消选择，当前清单与书库保持不变');return;}
      setLoading(true);setCount(0);const bytes=await file.read(controller.signal,n=>{if(alive.current&&!controller.signal.aborted)setCount(n);});
      if(controller.signal.aborted)return;const next=await openLocalZip(file.name,bytes,controller.signal);
      if(!alive.current||controller.signal.aborted){await next.close();return;}
      await archiveRef.current?.close();archiveRef.current=next;setArchive(next);setChosen(new Set());setQuery('');setType('all');
    }catch(error){if(alive.current&&!controller.signal.aborted)setError(message(error));}
    finally{pickRef.current=false;if(active.current===controller)active.current=null;if(alive.current){setPicking(false);setLoading(false);}}
  };
  const stop=()=>{active.current?.abort();setNotice('已取消读取，当前清单与书库保持不变');};
  const visible=visibleZipMembers(archive?.members||[],query,type,sort),files=visible.filter(item=>!item.blocked),selected=files.filter(item=>chosen.has(localEntryKey(item))),busy=picking||loading;
  const confirm=()=>{if(!archive||!selected.length||batchRef.current||busy)return;const next=new LocalFolderBatch(archive,selected,undefined,onImported);batchRef.current=next;setBatch(next);setChosen(new Set());};
  return <Modal title={initialArchive?'远程 ZIP 成员':'本地 ZIP 导入'} close={close} bodyClassName="local-folder-body local-zip-body" actions={<><IconButton label="文件名规则" disabled={busy} onClick={()=>setEditingRule(true)}><FileText/></IconButton>{!initialArchive&&<button className="local-folder-pick" disabled={busy} onClick={()=>void pick()}>选择 ZIP</button>}</>}>
    {loading&&<div className="local-folder-scope"><span role="status">正在读取 ZIP · {size(count)}</span><button onClick={stop}>取消读取</button></div>}
    {!archive?<div className="local-folder-empty"><p>选择 ZIP，按路径或类型筛选成员，核对清单后导入 TXT 与文字 EPUB。</p><p>ZIP 最多 50 MB、1000 项；单本解压后最多 50 MB，总量最多 200 MB。原 ZIP 保留不动。</p><button className="primary" disabled={busy} onClick={()=>void pick()}>{picking?'正在选择':'选择本地 ZIP'}</button></div>:<>
      <p className="local-zip-name" title={archive.name}>{archive.name}</p>
      <div className="local-folder-filter"><input aria-label="筛选 ZIP 成员" placeholder="筛选名称或成员路径" value={query} disabled={busy} onChange={event=>{setQuery(event.target.value);setChosen(new Set());}}/><select aria-label="ZIP 成员排序" value={sort} disabled={busy} onChange={event=>setSort(event.target.value as typeof sort)}><option value="name">路径排序</option><option value="size">大小降序</option></select></div>
      <div className="local-folder-scope"><select aria-label="ZIP 成员类型" value={type} disabled={busy} onChange={event=>{setType(event.target.value as typeof type);setChosen(new Set());}}><option value="all">所有类型</option><option value="txt">TXT</option><option value="epub">EPUB</option></select><span role="status">显示 {visible.length} 项 · 已选 {selected.length}</span></div>
      <div className="local-folder-list">
        <details className="local-folder-help"><summary>范围与选择说明</summary><p>{archive.note}</p><p>筛选和更换 ZIP 会清空选择；排序保留选择。全选与反选仅处理可见且受支持的成员。不支持密码、分卷、ZIP64、嵌套压缩包或媒体格式。</p><p>同名文件分别创建副本；确认后校验并解压所选成员，损坏或存储失败不会影响后续项目。失败可重试，取消后可继续。</p></details>
        {!visible.length&&<p>{query||type!=='all'?'没有匹配的成员':'ZIP 内没有文件成员'}</p>}
        <ul aria-label="ZIP 成员">{visible.map(item=>{const key=localEntryKey(item),copies=books.filter(book=>book.localFileName===item.name||book.name===item.name.replace(/\.(txt|epub)$/i,'')).length;return <li key={item.index}><button className="local-folder-entry" role={!item.blocked?'checkbox':undefined} aria-checked={!item.blocked?chosen.has(key):undefined} disabled={busy||!!item.blocked} onClick={()=>setChosen(old=>{const next=new Set(old);if(next.has(key))next.delete(key);else next.add(key);return next;})}>
          {item.blocked?<FileText aria-hidden="true"/>:chosen.has(key)?<CheckSquare aria-hidden="true"/>:<Square aria-hidden="true"/>}<span><strong>{item.name}</strong><small>{item.memberPath}</small><small>{item.name.split('.').pop()?.toUpperCase()} · 解压后 {size(item.size)} · 压缩后 {size(item.compressedSize)}</small><small>{item.blocked|| (copies?`书架已有 ${copies} 本同名或同文件名书籍；导入新副本`:'')}</small></span>
        </button></li>;})}</ul>
      </div>
      <div className="local-folder-actions"><button disabled={busy||!files.length} onClick={()=>setChosen(new Set(files.map(localEntryKey)))}>全选可见</button><button disabled={busy||!files.length} onClick={()=>setChosen(new Set(files.filter(item=>!chosen.has(localEntryKey(item))).map(localEntryKey)))}>反选可见</button><button className="primary" disabled={busy||!selected.length} onClick={confirm}>导入所选（{selected.length}）</button></div>
    </>}
    {error&&<p className="local-folder-message" role="alert">{error}</p>}{notice&&<p className="local-folder-message" role="status">{notice}</p>}
    {editingRule&&<FilenameRuleSettings close={()=>setEditingRule(false)} notify={notify}/>}
    {batch&&<LocalFolderBatchDialog batch={batch} close={()=>{if(!batch.running){batchRef.current=null;setBatch(null);}}} refresh={refresh} notify={notify}/>}
  </Modal>;
}
