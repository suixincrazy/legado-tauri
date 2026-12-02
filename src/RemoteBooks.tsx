import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ArrowUp,Folder,FileText,Plus,Pencil,Trash2,RefreshCw,ListChecks,CheckSquare,Square,HelpCircle,ScrollText} from 'lucide-react';
import {Modal,IconButton} from './ui';
import {createId,type Book} from './model';
import * as storage from './storage';
import {defaultTxtRules,type TxtTocRule} from './txt-rules';
import {emptyRemoteBooksConfig,remoteBookRoot,validateRemoteBooksConfig,type RemoteBooksConfig,type RemoteBookServer} from './remote-books-model';
import {RemoteBookClient,remoteBookSupported,remoteZipSupported,visibleRemoteBooks,type RemoteBookEntry,type RemoteBookSort} from './remote-books';
import {RemoteZipImport} from './RemoteZipImport';
import {RemoteBookBatch} from './remote-book-batch';
import {RemoteBookBatchDialog} from './RemoteBookBatch';
import {RemoteBookDelete} from './remote-book-write';
import {RemoteBookDeleteDialog} from './RemoteBookDelete';
import './remote-books.css';
import {FILENAME_RULE_KEY} from './filename-rule-model';
import {RemoteBookHelp} from './RemoteBookHelp';
import {RemoteBookLog} from './RemoteBookLog';
import {recordRemoteBookEvent,remoteLogTarget} from './remote-book-log';

const message=(error:unknown)=>error instanceof Error?error.message:String(error);
export function RemoteBooks({books,close,refresh,notify}:{books:Book[];close:()=>void;refresh:()=>Promise<void>;notify:(text:string)=>void}) {
  const [help,setHelp]=useState(false),[log,setLog]=useState(false);
  const [config,setConfig]=useState<RemoteBooksConfig>(emptyRemoteBooksConfig),[loaded,setLoaded]=useState(false);
  const [directory,setDirectory]=useState(''),[entries,setEntries]=useState<RemoteBookEntry[]>([]),[query,setQuery]=useState(''),[sort,setSort]=useState<RemoteBookSort>('name');
  const [reload,setReload]=useState(0),[listing,setListing]=useState(false),[listError,setListError]=useState(''),[notice,setNotice]=useState('');
  const [editor,setEditor]=useState<RemoteBookServer|null>(null),[deleting,setDeleting]=useState(false),[configBusy,setConfigBusy]=useState(false),[configError,setConfigError]=useState('');
  const [selected,setSelected]=useState<RemoteBookEntry|null>(null),[importing,setImporting]=useState(false),[importError,setImportError]=useState('');
  const [zip,setZip]=useState<{entry:RemoteBookEntry;server:RemoteBookServer}|null>(null);
  const [multiple,setMultiple]=useState(false),[chosen,setChosen]=useState<Set<string>>(new Set()),[batch,setBatch]=useState<{session:RemoteBookBatch;directory:string}|null>(null);
  const [deletion,setDeletion]=useState<{session:RemoteBookDelete;directory:string}|null>(null),deletionRef=useRef<RemoteBookDelete|null>(null);
  const batchRef=useRef<RemoteBookBatch|null>(null);
  const listingRef=useRef<AbortController|null>(null),importRef=useRef<AbortController|null>(null),savingConfig=useRef(false),alive=useRef(true);
  const server=config.servers.find(item=>item.id===config.selectedId),root=server?remoteBookRoot(server.url):'',current=directory||root;
  useEffect(()=>{
    alive.current=true;
    storage.preference('remoteBooks',emptyRemoteBooksConfig).then(value=>{validateRemoteBooksConfig(value);if(alive.current){setConfig(value);setLoaded(true);}}).catch(error=>{if(alive.current){setListError(message(error));setLoaded(true);}});
    storage.preference('remoteBookHelpSeen',false).then(seen=>{if(alive.current&&!seen)setHelp(true);}).catch(()=>{if(alive.current)setHelp(true);});
    return()=>{alive.current=false;listingRef.current?.abort();importRef.current?.abort();batchRef.current?.cancel();deletionRef.current?.cancel();};
  },[]);
  useEffect(()=>{
    if(!server||!current)return;
    const controller=new AbortController();listingRef.current=controller;setListing(true);setEntries([]);setListError('');
    let finished=false;const cancelled=()=>{if(!finished){finished=true;void recordRemoteBookEvent('directory','cancelled',server,remoteLogTarget(current),'目录读取已取消');}};controller.signal.addEventListener('abort',cancelled,{once:true});
    void new RemoteBookClient(server).list(current,controller.signal).then(next=>{if(!controller.signal.aborted){finished=true;setEntries(next);void recordRemoteBookEvent('directory','success',server,remoteLogTarget(current),`读取 ${next.length} 项`);}}).catch(error=>{if(!controller.signal.aborted){finished=true;setListError(message(error));void recordRemoteBookEvent('directory','error',server,remoteLogTarget(current),'',error);}}).finally(()=>{controller.signal.removeEventListener('abort',cancelled);if(listingRef.current===controller){listingRef.current=null;setListing(false);}});
    return()=>{controller.abort();if(listingRef.current===controller)listingRef.current=null;};
  },[server,current,reload]);
  const cancelImport=()=>{importRef.current?.abort();importRef.current=null;setImporting(false);setImportError('');setSelected(null);setZip(null);};
  const cancelList=()=>{listingRef.current?.abort();listingRef.current=null;setListing(false);};
  const cancelBatch=()=>{batchRef.current?.cancel();batchRef.current=null;setBatch(null);setChosen(new Set());};
  const leave=()=>{cancelList();cancelImport();cancelBatch();close();};
  const navigate=(url:string)=>{cancelList();cancelImport();cancelBatch();setDirectory(url);setQuery('');setNotice('');};
  const persist=async(next:RemoteBooksConfig)=>{
    if(savingConfig.current)return false;savingConfig.current=true;setConfigBusy(true);setConfigError('');
    try{
      validateRemoteBooksConfig(next);cancelList();cancelImport();cancelBatch();await storage.put('settings','remoteBooks',next);
      if(alive.current){setEntries([]);setDirectory('');setQuery('');setNotice('');setListError('');setConfig(next);}return true;
    }catch(error){if(alive.current)setConfigError(message(error));return false;}
    finally{savingConfig.current=false;if(alive.current)setConfigBusy(false);}
  };
  const edit=(value:RemoteBookServer)=>{setConfigError('');setEditor(value);};
  const saveServer=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();if(!editor||savingConfig.current)return;
    const data=new FormData(event.currentTarget);
    try{
      const saved={id:editor.id,name:String(data.get('name')||'').trim(),url:remoteBookRoot(String(data.get('url')||'')),username:String(data.get('username')||''),password:String(data.get('password')||'')};
      const servers=config.servers.some(item=>item.id===saved.id)?config.servers.map(item=>item.id===saved.id?saved:item):[...config.servers,saved];
      if(await persist({servers,selectedId:saved.id}))setEditor(null);
    }catch(error){setConfigError(message(error));}
  };
  const removeServer=async()=>{
    if(!server)return;const servers=config.servers.filter(item=>item.id!==server.id);
    if(await persist({servers,selectedId:servers[0]?.id||''}))setDeleting(false);
  };
  const importBook=async()=>{
    if(!server||!selected||importRef.current)return;
    const controller=new AbortController();importRef.current=controller;setImporting(true);setImportError('');
    try{
      const rules=await storage.preference<TxtTocRule[]>('txtTocRules',defaultTxtRules);
      const filenameRule=await storage.preference(FILENAME_RULE_KEY,'');let warning='';
      const book=await new RemoteBookClient(server).book(selected,rules,controller.signal,undefined,{filenameRule,onWarning:value=>{warning=value;}});
      await storage.addBookCopy(book,controller.signal);
      void recordRemoteBookEvent('import','success',server,selected.name,warning?'已创建新副本；文件名规则未完全执行':'已创建新副本');
      if(alive.current&&!controller.signal.aborted){const message=`已导入《${book.name}》的新副本${warning?`；${warning}`:''}`;setNotice(message);setSelected(null);notify(message);}
      await refresh().catch(()=>{if(alive.current)notify('书籍已导入，重新打开书架后可见');});
    }catch(error){void recordRemoteBookEvent('import',controller.signal.aborted?'cancelled':'error',server,selected.name,'',controller.signal.aborted?undefined:error);if(alive.current&&!controller.signal.aborted)setImportError(message(error));}
    finally{if(importRef.current===controller){importRef.current=null;if(alive.current)setImporting(false);}}
  };
  const visible=visibleRemoteBooks(entries,query,sort),relative=root&&current.startsWith(root)?decodeURIComponent(current.slice(root.length)):'';
  const selectable=visible.filter(entry=>!entry.directory&&remoteBookSupported(entry.name));
  const chosenEntries=selectable.filter(entry=>chosen.has(entry.url));
  const choose=(url:string)=>setChosen(old=>{const next=new Set(old);if(next.has(url))next.delete(url);else next.add(url);return next;});
  const openBatch=()=>{
    if(!server||!chosenEntries.length||listing||batchRef.current)return;
    const session=new RemoteBookBatch({...server},chosenEntries);batchRef.current=session;setBatch({session,directory:current});setChosen(new Set());
  };
  const openDelete=(targets:RemoteBookEntry[])=>{
    if(!server||!targets.length||listing||deletionRef.current)return;
    const session=new RemoteBookDelete({...server},targets);deletionRef.current=session;setDeletion({session,directory:current});setChosen(new Set());
  };
  const closeDelete=()=>{if(deletionRef.current?.running)return;deletionRef.current=null;setDeletion(null);setChosen(new Set());setReload(value=>value+1);};
  const parent=current===root?root:current.slice(0,-1).slice(0,current.slice(0,-1).lastIndexOf('/')+1);
  const copies=selected?books.filter(book=>book.localFileName===selected.name||book.name===selected.name.replace(/\.(txt|epub)$/i,'')).length:0;
  return <Modal title="远程书籍" close={leave} bodyClassName="remote-books-body" actions={<><IconButton label={multiple?'结束多选':'多选文件'} active={multiple} disabled={!server||configBusy} onClick={()=>{setMultiple(!multiple);setChosen(new Set());}}><ListChecks/></IconButton><IconButton label="远程书籍日志" onClick={()=>setLog(true)}><ScrollText/></IconButton><IconButton label="远程书籍帮助" onClick={()=>setHelp(true)}><HelpCircle/></IconButton></>}>
    {!loaded?<p role="status">正在读取服务器配置</p>:<>
      <div className="remote-server">
        <label><span>服务器</span><select aria-label="远程书籍服务器" value={config.selectedId} disabled={configBusy||!config.servers.length} onChange={event=>void persist({...config,selectedId:event.target.value})}>{!config.servers.length&&<option value="">尚未添加</option>}{config.servers.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <IconButton label="添加服务器" disabled={configBusy} onClick={()=>edit({id:createId(),name:'',url:'',username:'',password:''})}><Plus/></IconButton>
        <IconButton label="编辑服务器" disabled={configBusy||!server} onClick={()=>server&&edit(server)}><Pencil/></IconButton>
        <IconButton label="删除服务器" disabled={configBusy||!server} onClick={()=>{setConfigError('');setDeleting(true);}}><Trash2/></IconButton>
      </div>
      {!editor&&!deleting&&configError&&<p role="alert">{configError}</p>}
      {server?<>
        <nav className="remote-path" aria-label="远程目录导航"><IconButton label="返回上级目录" disabled={current===root} onClick={()=>navigate(parent)}><ArrowUp/></IconButton><button className="remote-root" onClick={()=>navigate(root)} aria-label="返回根目录" title={relative||'根目录'}>根目录{relative&&` / ${relative}`}</button><IconButton label="刷新目录" onClick={()=>{cancelList();setChosen(new Set());setReload(value=>value+1);}}><RefreshCw/></IconButton></nav>
        <div className="remote-filter"><input aria-label="筛选远程文件" placeholder="筛选名称" value={query} onChange={event=>{setQuery(event.target.value);setChosen(new Set());}}/><select aria-label="远程文件排序" value={sort} onChange={event=>setSort(event.target.value as RemoteBookSort)}><option value="name">名称</option><option value="newest">修改时间：新到旧</option><option value="oldest">修改时间：旧到新</option></select></div>
        <div className="remote-status" role="status" aria-live="polite">{listing?<><span>正在读取目录</span><button onClick={()=>{cancelList();setNotice('目录读取已取消，可刷新重试');}}>取消读取</button></>:multiple?`已选 ${chosenEntries.length} / ${selectable.length} 本 · 筛选、刷新或切换目录会清空选择`:notice||`${visible.length} 项 · 支持 TXT、文字 EPUB、ZIP`}</div>
        {multiple&&<div className="remote-selection"><button disabled={listing||!selectable.length} onClick={()=>setChosen(new Set(selectable.map(entry=>entry.url)))}>全选可见</button><button disabled={listing||!selectable.length} onClick={()=>setChosen(new Set(selectable.filter(entry=>!chosen.has(entry.url)).map(entry=>entry.url)))}>反选可见</button><button className="primary" disabled={listing||!chosenEntries.length} onClick={openBatch}>导入所选（{chosenEntries.length}）</button><button disabled={listing||!chosenEntries.length} onClick={()=>openDelete(chosenEntries)}>删除所选（{chosenEntries.length}）</button></div>}
        <div className="remote-list" aria-label="远程文件列表" aria-busy={listing}>
          {listError?<div role="alert"><p>{listError}</p><button className="text-button" onClick={()=>setReload(value=>value+1)}>重试目录</button></div>:!listing&&!visible.length?<p>{notice.startsWith('目录读取已取消')?'刷新以重新读取目录':query.trim()?'没有匹配的文件':'此目录为空'}</p>:<ul>{visible.map(entry=><li key={entry.url} className={entry.directory?'':'remote-file-row'}>
            {entry.directory?<button className="remote-entry" onClick={()=>navigate(entry.url)}><Folder aria-hidden="true"/><span><strong>{entry.name}</strong><small>文件夹</small></span></button>:<button className="remote-entry" role={multiple&&remoteBookSupported(entry.name)?'checkbox':undefined} aria-checked={multiple&&remoteBookSupported(entry.name)?chosen.has(entry.url):undefined} disabled={!remoteBookSupported(entry.name)&&(!remoteZipSupported(entry.name)||multiple)} onClick={()=>{if(multiple)choose(entry.url);else if(remoteZipSupported(entry.name)&&server)setZip({entry:{...entry},server:{...server}});else{setImportError('');setSelected(entry);}}}>{multiple?(chosen.has(entry.url)?<CheckSquare aria-hidden="true"/>:<Square aria-hidden="true"/>):<FileText aria-hidden="true"/>}<span><strong>{entry.name}</strong><small>{remoteBookSupported(entry.name)||remoteZipSupported(entry.name)?`${entry.size===null?'大小未知':entry.size<1024?`${entry.size} B`:`${(entry.size/1024).toFixed(1)} KB`}${entry.modified?` · ${new Date(entry.modified).toLocaleDateString()}`:''}${remoteZipSupported(entry.name)?multiple?' · 结束多选后打开':' · 下载并选择成员':multiple?'':' · 下载并导入'}`:'暂不支持此格式'}</small></span></button>}{!entry.directory&&!multiple&&<IconButton label={`删除远程文件 ${entry.name}`} onClick={()=>openDelete([entry])}><Trash2/></IconButton>}
          </li>)}</ul>}
        </div>
      </>:<div className="remote-list"><p>添加 WebDAV 服务器后，可浏览目录，导入 TXT、文字 EPUB，或下载 ZIP 后选择成员。</p>{listError&&<p role="alert">{listError}</p>}</div>}
    </>}
    {editor&&<Modal title={config.servers.some(item=>item.id===editor.id)?'编辑服务器':'添加服务器'} close={()=>{if(!configBusy)setEditor(null);}} page={false} centered bodyClassName="remote-editor">
      <form onSubmit={saveServer}>
        <label>名称<input name="name" required defaultValue={editor.name} autoComplete="off"/></label>
        <label>WebDAV 根目录<input name="url" type="url" required defaultValue={editor.url} placeholder="https://example.com/books/" autoCapitalize="none" spellCheck={false}/></label>
        <label>账号<input name="username" defaultValue={editor.username} autoComplete="off" autoCapitalize="none" spellCheck={false}/></label>
        <label>密码<input name="password" type="password" defaultValue={editor.password} autoComplete="off"/></label>
        {configError&&<p role="alert">{configError}</p>}
        <div className="remote-actions"><button type="button" disabled={configBusy} onClick={()=>setEditor(null)}>取消</button><button className="primary" disabled={configBusy}>保存并浏览</button></div>
      </form>
    </Modal>}
    {deleting&&server&&<Modal title="删除服务器" close={()=>{if(!configBusy)setDeleting(false);}} page={false} centered bodyClassName="remote-confirm"><p>删除“{server.name}”的连接配置？已导入的书架副本和远程文件会保留。</p>{configError&&<p role="alert">{configError}</p>}<div className="remote-actions"><button disabled={configBusy} onClick={()=>setDeleting(false)}>取消</button><button disabled={configBusy} onClick={()=>void removeServer()}>删除配置</button></div></Modal>}
    {selected&&<Modal title="导入远程书籍" close={cancelImport} page={false} centered bodyClassName="remote-confirm"><p>{selected.name}</p><p>{copies?`书架已有 ${copies} 本同名或同文件名书籍。`:''}本次将创建新的书架副本，已有书籍、阅读进度和书签会保留。</p>{importError&&<p role="alert">{importError}</p>}{importing&&<p role="status">正在下载并解析，完成前可取消</p>}<div className="remote-actions"><button onClick={cancelImport}>{importing?'取消导入':'取消'}</button><button className="primary" disabled={importing} onClick={()=>void importBook()}>{importError?'重试导入副本':'下载并导入副本'}</button></div></Modal>}
    {deletion&&<RemoteBookDeleteDialog batch={deletion.session} directory={deletion.directory} close={closeDelete}/>}
    {batch&&<RemoteBookBatchDialog batch={batch.session} directory={batch.directory} close={cancelBatch} refresh={refresh} notify={notify}/>}
    {zip&&<RemoteZipImport server={zip.server} entry={zip.entry} books={books} close={()=>setZip(null)} refresh={refresh} notify={notify}/>}
    {log&&<RemoteBookLog close={()=>setLog(false)}/>}
    {help&&<RemoteBookHelp close={()=>setHelp(false)}/>}
  </Modal>;
}
