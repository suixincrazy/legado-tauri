import { useEffect, useId, useRef, useState } from 'react';
import { type Book, type BookGroup, type Settings } from './model';
import {newBookGroupId} from './legacy-book-groups';
import { LegadoIcon } from './LegadoIcon';
import {selectSourceInterval} from './source-gestures';
import {Modal} from './ui';
import {groupBookSort,groupOnlyUpdateRead,isUserBookGroup,shelfGroupBooks,shelfSortOptions} from './bookshelf-model';
import {GroupCover} from './GroupCover';
import {prepareGroupCover,validateGroupCover} from './group-cover';
import {pickFiles} from './files';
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

export function LibraryManager({ books, groups, prefs, initialGroup='全部', saveGroups, savePrefs, detail, save, remove }: {
  books: Book[]; groups: BookGroup[]; prefs: Settings; initialGroup?:string;
  saveGroups: (groups:BookGroup[],removed?:string)=>Promise<void>;
  savePrefs: (prefs:Settings)=>void; detail: (id:string)=>void;
  save: (book: Book) => Promise<void>; remove: (ids: string[]) => Promise<void>;
}) {
  const [selected,setSelected] = useState(new Set<string>()), [query,setQuery] = useState(''), [group,setGroup] = useState(''), [confirm,setConfirm] = useState(false), [error,setError] = useState('');
  const [scope,setScope]=useState(initialGroup);
  const [managingGroups,setManagingGroups]=useState(false);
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
  return <><div className="library-manager">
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
    <div className="input-row"><input aria-label="搜索书架" placeholder="搜索书架" value={query} onChange={e=>{setQuery(e.target.value);setConfirm(false);}}/><button className="text-button" onClick={()=>selectVisible(false)}>全选</button><button className="text-button" onClick={()=>selectVisible(true)}>反选</button></div>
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
      <div className="source-actions"><button onClick={()=>batch(b=>({...b,canUpdate:true}))}>允许更新</button><button onClick={()=>batch(b=>({...b,canUpdate:false}))}>禁止更新</button><button onClick={()=>batch(b=>b.kind==='online'?({...b,chapters:b.chapters.map(c=>({...c,content:undefined,originalContent:undefined,reversedOriginal:undefined}))}):b)}>清理缓存</button><button onClick={()=>batch(b=>({...b,finished:true}))}>标为已读</button><button onClick={()=>setConfirm(true)}>删除</button></div>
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
  {managingGroups&&<Modal title="分组管理" bodyClassName="group-manager-body" close={()=>setManagingGroups(false)}>
    <GroupManager groups={groups} save={editGroups}/>
  </Modal>}</>;
}
