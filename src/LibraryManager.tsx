import { useEffect, useId, useRef, useState } from 'react';
import { bookSourceCover, hasCoverOverrides, type Book, type BookGroup, type Settings, type Source } from './model';
import {changeLibrarySources,type SaveLibraryBook} from './library-source-change';
import type {refreshLibraryCatalogs} from './library-catalog-update';
import {defaultSourceFilter,filterSources,safeSourceError} from './source-management';
import {newBookGroupId} from './legacy-book-groups';
import { LegadoIcon } from './LegadoIcon';
import {selectSourceInterval} from './source-gestures';
import {Modal} from './ui';
import {booksForShelfUpdate,groupBookSort,groupOnlyUpdateRead,isUserBookGroup,shelfGroupBooks,shelfSortOptions} from './bookshelf-model';
import {GroupCover} from './GroupCover';
import {prepareGroupCover,validateGroupCover} from './group-cover';
import {pickFiles} from './files';
import type {CoverAction,CoverBatchResult,CoverPersistenceProgress} from './book-cover-persistence';
import './group-cover.css';

export function GroupManager({ groups, save }: { groups: BookGroup[]; save: (groups: BookGroup[], removed?: string) => Promise<void> }) {
  const [name, setName] = useState(''), [editing, setEditing] = useState(''), [error, setError] = useState('');
  const [sort,setSort]=useState(-1),[onlyRead,setOnlyRead]=useState(false),[cover,setCover]=useState<string>(),[picking,setPicking]=useState(false),[saving,setSaving]=useState(false);
  const active=useRef<AbortController|null>(null),savingRef=useRef(false),alive=useRef(true),form=useRef<HTMLFormElement>(null);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;active.current?.abort();active.current=null;};},[]);
  const cancelImage=()=>{active.current?.abort();active.current=null;setPicking(false);};
  const reset=()=>{cancelImage();setName('');setEditing('');setSort(-1);setOnlyRead(false);setCover(undefined);setError('');};
  const chooseCover=async()=>{
    if(active.current||savingRef.current)return;const controller=new AbortController();active.current=controller;setPicking(true);setError('');
    try{const files=await pickFiles(['png','jpg','jpeg','webp']);if(active.current!==controller||!files[0])return;const data=await prepareGroupCover(files[0].bytes,controller.signal);if(alive.current&&active.current===controller)setCover(data);}
    catch(error){if(alive.current&&active.current===controller)setError(error instanceof Error?error.message:String(error));}
    finally{if(active.current===controller){active.current=null;if(alive.current)setPicking(false);}}
  };
  const run = async (next: BookGroup[], removed?: string) => { if(savingRef.current)return;savingRef.current=true;setSaving(true);try { await save(next, removed); if(alive.current)setError(''); } catch (e) { if(alive.current)setError(String(e)); }finally{savingRef.current=false;if(alive.current)setSaving(false);} };
  const withCover=(group:BookGroup)=>{const next={...group};if(cover===undefined)delete next.cover;else next.cover=cover;return next;};
  return <div className="group-manager"><form ref={form} className="group-editor" aria-label={editing?'编辑分组':'新建分组'} onSubmit={async e => {
    e.preventDefault();if(savingRef.current||active.current)return;const value=name.trim();if(!value)return;
    if(groups.some(g=>g.id!==editing&&g.name===value)){setError('分组名称已存在');return;}
    if(editing&&!groups.some(g=>g.id===editing)){setError('分组已不存在，请重新选择');return;}
    const next=editing?groups.map(g=>g.id===editing?withCover({...g,name:value,bookSort:sort,onlyUpdateRead:onlyRead}):g):[...groups,withCover({id:newBookGroupId(groups),name:value,order:groups.length,show:true,enableRefresh:true,bookSort:sort,onlyUpdateRead:onlyRead})];
    savingRef.current=true;setSaving(true);try{validateGroupCover(cover);await save(next);if(alive.current)reset();}catch(e){if(alive.current)setError(String(e));}finally{savingRef.current=false;if(alive.current)setSaving(false);}
  }}><input aria-label="分组名称" placeholder="分组名称" value={name} onChange={e=>setName(e.target.value)} disabled={saving} required/>
    <label>书籍排序<select aria-label="分组书籍排序" value={sort} disabled={saving} onChange={e=>setSort(Number(e.target.value))}><option value={-1}>默认（跟随书架）</option>{shelfSortOptions.map(([key,label],i)=><option key={key} value={i}>{label}</option>)}</select></label>
    <label><input type="checkbox" checked={onlyRead} disabled={saving} onChange={e=>setOnlyRead(e.target.checked)}/>只更新已读</label>
    <div className="group-cover-editor"><GroupCover cover={cover} name={name.trim()||'当前分组'}/><div><button type="button" disabled={picking||saving} onClick={()=>void chooseCover()}>{picking?'正在读取封面':'选择封面'}</button><button type="button" disabled={!cover||saving} onClick={()=>{cancelImage();setCover('');setError('');}}>移除封面</button><p>PNG、JPEG 或 WebP，不超过 5 MB，宽和高均不超过 4096 像素。{editing?'选择或移除后点“保存”生效。':'封面随新分组一起保存。'}</p></div></div>
    <div className="group-editor-actions"><button type="button" className="text-button" disabled={saving} onClick={reset}>取消</button><button className="text-button" disabled={picking||saving}>{saving?'正在保存':editing?'保存':'新建'}</button></div></form>{error&&<p role="alert">{error}</p>}
    {groups.map((group,index) => <div className="book-group-row" key={group.id}><button aria-label={`编辑分组 ${group.name}`} disabled={saving} onClick={() => { cancelImage();setEditing(group.id);setName(group.name);setSort(groupBookSort(group));setOnlyRead(groupOnlyUpdateRead(group));setCover(group.cover);setError('');form.current?.scrollIntoView?.({block:'start'});form.current?.querySelector('input')?.focus(); }}><GroupCover cover={group.cover} name={group.name}/><span>{group.name}</span></button><label><input type="checkbox" checked={group.show} disabled={saving||picking} onChange={e => run(groups.map(g => g.id === group.id ? { ...g, show:e.target.checked } : g))} />显示</label><label><input type="checkbox" checked={group.enableRefresh} disabled={saving||picking} onChange={e => run(groups.map(g => g.id === group.id ? { ...g, enableRefresh:e.target.checked } : g))} />下拉刷新</label><button disabled={saving||picking||index === 0} className="text-button" onClick={() => { const next=[...groups]; [next[index-1],next[index]]=[next[index],next[index-1]]; run(next.map((g,order)=>({...g,order}))); }}>上移</button>{isUserBookGroup(group)&&<button disabled={saving||picking} className="text-button" onClick={()=>{if(editing===group.id)reset();void run(groups.filter(g=>g.id!==group.id),group.id);}}>删除</button>}</div>)}
  </div>;
}

function LibrarySourcePicker({books,sources,prefs,savePrefs,save,close}:{
  books:Book[];sources:Source[];prefs:Settings;savePrefs:(prefs:Settings)=>void;save:SaveLibraryBook;close:()=>void;
}){
  const [query,setQuery]=useState(''),[seconds,setSeconds]=useState(String(prefs.batchChangeSourceDelay));
  const [progress,setProgress]=useState(''),[summary,setSummary]=useState<Awaited<ReturnType<typeof changeLibrarySources>>>();
  const [target,setTarget]=useState('');
  const running=useRef<AbortController|null>(null);
  useEffect(()=>()=>{running.current?.abort();running.current=null;},[]);
  const valid=/^\d{1,4}$/.test(seconds);
  const saveDelay=()=>{
    if(valid&&Number(seconds)!==prefs.batchChangeSourceDelay)savePrefs({...prefs,batchChangeSourceDelay:Number(seconds)});
  };
  const start=async(source:Source)=>{
    if(running.current||!valid||!books.length)return;
    const controller=new AbortController();
    running.current=controller;
    saveDelay();
    setTarget(source.bookSourceName||source.bookSourceUrl);
    const result=await changeLibrarySources(books,source,Number(seconds),controller.signal,save,setProgress);
    if(running.current===controller){
      running.current=null;
      setSummary(result);
    }
  };
  const choices=target?[]:filterSources(sources,{...defaultSourceFilter,query,status:'enabled'});
  return <Modal title={target?'批量换源':'选择目标书源'} close={close} bodyClassName="library-source-picker">
    {!target?<><p>已选 {books.length} 本。选择书源后逐本匹配书名和作者。本地书和已在目标源的书会跳过，匹配不唯一时保留原书。</p>
      <input type="search" aria-label="筛选目标书源" placeholder="搜索书源名称、分组或网址" value={query} onChange={e=>setQuery(e.target.value)}/>
      <label>换源间隔（秒）<input type="text" inputMode="numeric" aria-invalid={!valid} value={seconds} onChange={e=>setSeconds(e.target.value)} onBlur={saveDelay}/></label>
      {!valid&&<p role="alert">请填写 0 到 9999 之间的整数</p>}
      {!choices.length&&<p className="muted">{query?'没有匹配的已启用书源':'请先在书源管理中启用书源'}</p>}
      {choices.map(source=><button className="library-source-row" key={source.bookSourceUrl} disabled={!valid||!books.length} onClick={()=>void start(source)}>
        <span>{source.bookSourceName||source.bookSourceUrl}{source.bookSourceGroup&&' · '+source.bookSourceGroup}</span>
        <small>{source.bookSourceUrl}</small>
      </button>)}</>:<>
      <p>目标书源 · {target}</p>
      {summary?<><p role="status">{summary.remaining?'已停止':'换源结束'}。成功 {summary.changed} 本，跳过 {summary.skipped} 本，失败 {summary.failures.length} 本{summary.remaining>0&&`，未处理 ${summary.remaining} 本`}。</p>
        <button className="text-button" onClick={close}>返回书架管理</button>
        {summary.failures.map(({book,error})=><p key={book.id}>《{book.name}》{book.author} · {safeSourceError(error)}</p>)}</>:<>
        <p role="status">{progress}</p>
        <button className="text-button" onClick={()=>running.current?.abort()}>停止换源</button>
        <p className="muted">停止或返回会保留已完成的换源。</p>
      </>}
    </>}
  </Modal>;
}

type UpdateCatalogs=(books:Book[],signal:AbortSignal,progress:(current:number,total:number,book:Book)=>void)=>ReturnType<typeof refreshLibraryCatalogs>;

function LibraryCatalogDialog({books,update,close}:{books:Book[];update:UpdateCatalogs;close:()=>void}){
  const count=booksForShelfUpdate(books,undefined).length;
  const running=useRef<AbortController|null>(null);
  const [progress,setProgress]=useState(''),[error,setError]=useState('');
  const [result,setResult]=useState<Awaited<ReturnType<UpdateCatalogs>>>();
  useEffect(()=>()=>{running.current?.abort();running.current=null;},[]);
  const dismiss=()=>{if(running.current)running.current.abort();else close();};
  const start=async()=>{
    if(running.current||!count)return;
    const controller=new AbortController();
    running.current=controller;
    setProgress('正在更新…');
    try{
      const summary=await update(books,controller.signal,(i,total,book)=>setProgress(`${i} / ${total} · 《${book.name}》`));
      if(running.current===controller)setResult(summary);
    }catch(e){if(running.current===controller)setError(safeSourceError(e));}
    finally{if(running.current===controller)running.current=null;}
  };
  return <div className="library-batch-dialog">
    <Modal title="更新详情和目录" page={false} centered close={dismiss}>
      {error||result||!count?<>{error?<p role="alert">{error}</p>:result?<><p role="status">
        {result.remaining?'已停止。':'已完成。'}更新 {result.updated} 本，跳过 {result.skipped} 本，失败 {result.failures.length} 本{result.remaining>0&&`，未处理 ${result.remaining} 本`}。
      </p>{result.failures.map(({book,error})=><p key={book.id}>《{book.name}》{book.author}：{safeSourceError(error)}</p>)}</>
        :<p role="status">没有可更新的书籍。请选择允许更新的网络书籍。</p>}
        <button className="text-button" onClick={close}>完成</button>
      </>:progress?<>
        <p role="status">{progress}</p>
        <button className="text-button" onClick={dismiss}>停止</button>
        <p className="muted">停止后保留已完成的更新。</p>
      </>:<>
        <p>已选 {books.length} 本，将更新其中 {count} 本网络书籍的详情和目录，不下载正文。</p>
        <div className="source-actions">
          <button className="text-button" onClick={close}>取消</button>
          <button className="text-button" onClick={()=>void start()}>确认更新</button>
        </div>
      </>}
    </Modal>
  </div>;
}

export function LibraryManager({ books, groups, sources=[], prefs, initialGroup='全部', saveGroups, savePrefs, detail, save, remove, updateCovers, updateCatalogs }: {
  books: Book[]; groups: BookGroup[]; sources?:Source[]; prefs: Settings; initialGroup?:string;
  saveGroups: (groups:BookGroup[],removed?:string)=>Promise<void>;
  savePrefs: (prefs:Settings)=>void; detail: (id:string)=>void;
  save: SaveLibraryBook; remove: (ids: string[]) => Promise<void>;
  updateCatalogs?: UpdateCatalogs;
  updateCovers?: (action:CoverAction,books:readonly Book[],signal:AbortSignal,onProgress?:CoverPersistenceProgress)=>Promise<CoverBatchResult>;
}) {
  const [selected,setSelected] = useState(new Set<string>()), [query,setQuery] = useState(''), [group,setGroup] = useState(''), [confirm,setConfirm] = useState(false), [error,setError] = useState('');
  const [scope,setScope]=useState(initialGroup);
  const [managingGroups,setManagingGroups]=useState(false);
  const [choosingSource,setChoosingSource]=useState(false);
  const [catalogBooks,setCatalogBooks]=useState<Book[]>();
  const [coverDialog,setCoverDialog]=useState<
    {step:'confirm';action:'restore'|'restore-source';books:Book[];count:number;missing:number}|{step:'running';action:CoverAction;progress:string}|{step:'done';action:CoverAction;result:CoverBatchResult}
  >();
  const coverRun=useRef<AbortController|null>(null);
  useEffect(()=>()=>{coverRun.current?.abort();coverRun.current=null;},[]);
  const editGroups=async(next:BookGroup[],removed?:string)=>{
    await saveGroups(next,removed);
    // A new group can reuse the deleted group's ID.
    if(removed){
      setScope(current=>current===removed?'':current);
      setGroup(current=>current===removed?'':current);
    }
  };
  const rowId=useId();
  const filters=groups.filter(g=>g.id!=='legado-group--1'&&g.id!=='legado-group--100').sort((a,b)=>a.order-b.order);
  const smart=prefs.shelfSmartGroups?['未读','在读','已读']:[];
  const active=scope==='全部'||smart.includes(scope)||filters.some(g=>g.id===scope);
  const visible=active?shelfGroupBooks(books,scope,groups,prefs,query):[];
  const assignable=filters.filter(isUserBookGroup);
  const target=assignable.some(g=>g.id===group)?group:'';
  const picked=visible.filter(book=>selected.has(book.id));
  const run=async (action:()=>Promise<void>)=>{try {await action();setError('');}catch(e){setError(String(e));}};
  const batch=(change:(book:Book)=>Book)=>run(async()=>{for(const book of picked)await save(change(book));});
  const selectVisible=(invert:boolean)=>setSelected(old=>{
    const next=new Set(old);
    for(const {id} of visible)invert&&old.has(id)?next.delete(id):next.add(id);
    return next;
  });
  const deletePicked=()=>run(async()=>{
    const ids=picked.map(book=>book.id);
    await remove(ids);
    setSelected(old=>{const next=new Set(old);for(const id of ids)next.delete(id);return next;});
    setConfirm(false);
  });
  const startCoverAction=async(action:CoverAction,books:readonly Book[])=>{
    if(!updateCovers||coverRun.current||!books.length)return;
    const controller=new AbortController();coverRun.current=controller;
    setCoverDialog({step:'running',action,progress:''});setError('');
    try{
      const result=await updateCovers(action,books,controller.signal,(current,total,book)=>
        setCoverDialog({step:'running',action,progress:`${current} / ${total} · 《${book.name}》`}));
      setCoverDialog({step:'done',action,result});
    }
    catch(error){setCoverDialog(undefined);if((error as DOMException)?.name!=='AbortError')setError(safeSourceError(error));}
    finally{if(coverRun.current===controller)coverRun.current=null;}
  };
  const closeCoverDialog=()=>{if(coverRun.current)coverRun.current.abort();else setCoverDialog(undefined);};
  const confirmRestore=(action:'restore'|'restore-source')=>{
    const affected=picked.filter(book=>action==='restore-source'?hasCoverOverrides(book):!!book.persistedCoverUrl);
    setCoverDialog({step:'confirm',action,books:picked,count:affected.length,missing:affected.filter(book=>!bookSourceCover(book)).length});
  };
  const sourceRestore=coverDialog?.action==='restore-source';
  return <><div className="library-manager" inert={choosingSource||!!coverDialog||!!catalogBooks}>
    <div className="library-filter">
      <label htmlFor={rowId}>分组</label>
      <select id={rowId} aria-label="分组筛选" value={scope} onChange={e=>{setScope(e.target.value);setConfirm(false);}}>
        <option value="全部">{groups.find(g=>g.id==='legado-group--1')?.name||'全部'}</option>
        {smart.map(id=><option key={id} value={id}>{id}</option>)}
        {filters.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
        {!active&&<option value={scope} disabled>分组已移除</option>}
      </select>
      <button className="text-button" onClick={()=>setManagingGroups(true)}>分组管理</button>
    </div>
    <div className="input-row"><input aria-label="搜索书架" placeholder="书名、作者或标签" value={query} onChange={e=>{setQuery(e.target.value);setConfirm(false);}}/><button className="text-button" onClick={()=>selectVisible(false)}>全选</button><button className="text-button" onClick={()=>selectVisible(true)}>反选</button></div>
    <button className="setting-row library-title-setting" role="switch" aria-checked={prefs.shelfTitleOpensDetails} onClick={()=>savePrefs({...prefs,shelfTitleOpensDetails:!prefs.shelfTitleOpensDetails})}>
      <span>点击书名打开详情</span><span className="switch" aria-hidden="true" data-on={prefs.shelfTitleOpensDetails}/>
    </button>
    <div className="library-selection"><span role="status">已选 {picked.length} / {visible.length} 本</span>
      <button className="text-button" disabled={picked.length<2} onClick={()=>setSelected(old=>selectSourceInterval(visible.map(b=>b.id),old))} title="补选当前列表中首尾已选书籍之间的书">选中所选区间</button>
    </div>
    {visible.map((book,index)=>{
      const id=rowId+'-'+index;
      const title=book.author?book.name+' · '+book.author:book.name;
      return <div className="library-manage-row" key={book.id}>
        <label className="library-check"><input id={id} aria-label={'选择 '+title} type="checkbox" checked={selected.has(book.id)} onChange={()=>setSelected(old=>{const next=new Set(old);next.has(book.id)?next.delete(book.id):next.add(book.id);return next;})}/></label>
        {prefs.shelfTitleOpensDetails
          ? <button className="library-title" aria-label={'查看详情 '+title} onClick={()=>detail(book.id)}>{book.name}</button>
          : <label className="library-title" htmlFor={id}>{book.name}</label>}
        <label className="library-summary" htmlFor={id}><small>{book.author} · {book.chapters.length} 章</small></label>
      </div>;
    })}
    {!visible.length&&<p className="muted">{query?'当前分组没有匹配的书籍':'当前分组没有书籍'}</p>}
    {picked.length>0&&<div className="library-batch">
      <div className="source-actions">
        <button onClick={()=>batch(b=>({...b,canUpdate:true}))}>允许更新</button><button onClick={()=>batch(b=>({...b,canUpdate:false}))}>禁止更新</button><button onClick={()=>batch(b=>b.kind==='online'?({...b,chapters:b.chapters.map(c=>({...c,content:undefined,originalContent:undefined,reversedOriginal:undefined}))}):b)}>清理缓存</button><button onClick={()=>batch(b=>({...b,finished:true}))}>标为已读</button><button onClick={()=>setConfirm(true)}>删除</button><button onClick={()=>setChoosingSource(true)}>批量换源</button>
        <button disabled={!updateCovers} onClick={()=>void startCoverAction('save',picked)}>保存网络封面到本地</button>
        <button disabled={!updateCovers} onClick={()=>confirmRestore('restore')}>恢复网络封面</button>
        <button disabled={!updateCovers} onClick={()=>confirmRestore('restore-source')}>恢复书源封面</button>
        <button disabled={!updateCatalogs} onClick={()=>setCatalogBooks(picked)}>更新详情和目录</button>
      </div>
      <div className="input-row">
        <select aria-label="书籍分组" value={target} onChange={e=>setGroup(e.target.value)}>
          <option value="">选择分组</option>{assignable.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <button disabled={!target} onClick={()=>batch(b=>({...b,groups:[...new Set([...(b.groups||[]),target])]}))}>添加到分组</button>
        <button disabled={!target} onClick={()=>batch(b=>({...b,groups:(b.groups||[]).filter(g=>g!==target)}))}>移除分组</button>
      </div>
    </div>}
    {confirm&&picked.length>0&&<Modal title="删除所选书籍" page={false} centered close={()=>setConfirm(false)}>
      <p>删除选中的 {picked.length} 本书及其进度？书签会保留在“我的 → 书签”。</p>
      <div className="source-actions"><button className="text-button" onClick={()=>setConfirm(false)}>取消</button><button className="text-button" onClick={deletePicked}><LegadoIcon name="ic_exit"/>确认删除</button></div>
    </Modal>}{error&&<p role="alert">{error}</p>}
  </div>
  {catalogBooks&&updateCatalogs&&<LibraryCatalogDialog books={catalogBooks} update={updateCatalogs} close={()=>setCatalogBooks(undefined)}/>}
  {coverDialog&&<div className="library-cover-dialog library-batch-dialog">
    <Modal title={sourceRestore?'恢复书源封面':coverDialog.action==='restore'?'恢复网络封面':'保存网络封面到本地'} page={false} centered close={closeCoverDialog}>
      {coverDialog.step==='confirm'&&!coverDialog.count?<>
        <p role="status">所选 {coverDialog.books.length} 本书都没有{sourceRestore?'自定义封面或本地副本':'保存到本地的网络封面'}。</p>
        <button className="text-button" onClick={closeCoverDialog}>完成</button>
      </>:coverDialog.step==='confirm'?<>
        {sourceRestore?<p>所选 {coverDialog.books.length} 本书中，有 {coverDialog.count} 本使用了自定义封面或本地副本。清除这两类封面，恢复书源封面？{coverDialog.missing>0&&<>其中 {coverDialog.missing} 本没有书源原图，将显示默认封面。</>}</p>
          :<p>所选 {coverDialog.books.length} 本书中，有 {coverDialog.count} 本保存了本地副本。清除这些副本，重新显示网络封面？自定义封面会保留。</p>}
        <div className="source-actions">
          <button className="text-button" onClick={closeCoverDialog}>取消</button>
          <button className="text-button" onClick={()=>void startCoverAction(coverDialog.action,coverDialog.books)}>确认恢复</button>
        </div>
      </>:coverDialog.step==='running'?<>
        <p className="library-cover-progress" role="status">{coverDialog.progress||'正在处理网络封面…'}</p>
        <button className="text-button" onClick={closeCoverDialog}>停止</button>
      </>:<>
        <p className="library-cover-summary" role="status">{coverDialog.result.cancelled?'已停止。':'已完成。'}{coverDialog.action==='save'?'保存':'恢复'} {coverDialog.result.changed} 本，跳过 {coverDialog.result.skipped} 本，失败 {coverDialog.result.failures.length} 本。</p>
        {coverDialog.result.failures.map(({book,error})=><p key={book.id}>《{book.name}》{book.author}：{safeSourceError(error)}</p>)}
        <button className="text-button" onClick={closeCoverDialog}>完成</button>
      </>}
    </Modal>
  </div>}
  {choosingSource&&<LibrarySourcePicker books={picked} sources={sources} prefs={prefs} savePrefs={savePrefs} save={save} close={()=>setChoosingSource(false)}/>}
  {managingGroups&&<Modal title="分组管理" bodyClassName="group-manager-body" close={()=>setManagingGroups(false)}>
    <GroupManager groups={groups} save={editGroups}/>
  </Modal>}</>;
}
