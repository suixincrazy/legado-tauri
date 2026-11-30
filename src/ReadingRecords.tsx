import {useEffect,useMemo,useRef,useState} from 'react';
import {ChartColumn,MoreVertical,Pencil,Trash2} from 'lucide-react';
import {IconButton,Modal} from './ui';
import {ReadingPeriodOverview} from './ReadingPeriodOverview';
import {ReadingHeatmap} from './ReadingHeatmap';
import {RecordCover} from './RecordCover';
import type {ReadingPeriodView} from './reading-period';
import {filterReadingRecordRows,formatReadingBucketDuration,formatReadingDuration,localReadingDate,readingRecordsOnDate,readingRecordRows,sortReadingRecordRows,type ReadingRecordRow} from './reading-records';
import type {Book,ReadingRecord,RecordDisplay,Settings} from './model';

function RecordOpenButton({row,selecting,checked,disabled,activate,select}:{row:ReadingRecordRow;selecting:boolean;checked:boolean;disabled:boolean;activate:()=>void;select:()=>void}){
  const timer=useRef<ReturnType<typeof setTimeout>>(undefined),origin=useRef([0,0]),held=useRef(false);
  const stop=()=>{clearTimeout(timer.current);timer.current=undefined;};
  useEffect(()=>stop,[]);
  return <button type="button" className="record-open" data-record-key={row.key} role={selecting?'checkbox':undefined} aria-checked={selecting?checked:undefined} aria-label={`${selecting?'选择':'打开'}《${row.name}》 · ${row.author||'未知作者'}`} disabled={disabled}
    onPointerDown={event=>{stop();held.current=false;if(event.button!==0||disabled)return;origin.current=[event.clientX,event.clientY];if(!selecting)timer.current=setTimeout(()=>{held.current=true;select();},500);}}
    onPointerMove={event=>{if(timer.current&&Math.hypot(event.clientX-origin.current[0],event.clientY-origin.current[1])>10){stop();held.current=true;}}}
    onPointerUp={stop} onPointerCancel={()=>{stop();held.current=true;}} onPointerLeave={stop}
    onContextMenu={event=>{event.preventDefault();stop();if(!selecting&&!disabled&&!held.current){held.current=true;select();}}}
    onClick={event=>{stop();if(held.current&&event.detail!==0){held.current=false;return;}held.current=false;activate();}}>
    {selecting&&<span className="record-selection-mark" aria-hidden="true">{checked?'✓':''}</span>}
  </button>;
}
const durationOptions=[['recordDurationShowSeconds','显示秒',true],['recordDurationUseDays','使用天数',false]] as const;
const sortOptions=[['name','按书名排序'],['duration','按阅读时长排序'],['recent','按最近阅读排序']] as const;
export type ReadingRecordView={query:string;day?:string;scrollTop:number;key:string;overview?:ReadingPeriodView;selection?:{keys:string[];focusKey?:string}};
export function ReadingRecords({records,books,prefs,save,clear,removeBook,removeSelected,editBook,open,returnView,close}:{records:ReadingRecord[];books:Book[];prefs:Settings;save:(prefs:Settings)=>void;clear:()=>Promise<number>;removeBook:(key:string)=>Promise<number>;removeSelected:(keys:readonly string[])=>Promise<number>;editBook:(key:string,display:RecordDisplay)=>Promise<{count:number;matched:number}>;open:(row:Pick<ReadingRecordRow,'key'|'name'|'author'>,view:ReadingRecordView)=>Promise<void>;returnView?:ReadingRecordView;close:()=>void}){
  const [menu,setMenu]=useState(false),[overview,setOverview]=useState(!!returnView?.overview),simple=prefs.readRecordSimpleLayout!==false;
  const [day,setDay]=useState(returnView?.day??''),[dateDialog,setDateDialog]=useState(false);
  const rows=useMemo(()=>readingRecordRows(records,books),[records,books]);
  const dayRows=useMemo(()=>day?readingRecordRows(readingRecordsOnDate(records,day),books):rows,[records,books,rows,day]);
  const overviewReturn=useRef(returnView?.overview),overviewEntry=useRef<HTMLButtonElement>(null),wasOverview=useRef(overview);
  const [heatmap,setHeatmap]=useState(false),menuEntry=useRef<HTMLButtonElement>(null);
  useEffect(()=>{if(!overview&&wasOverview.current)overviewEntry.current?.focus({preventScroll:true});wasOverview.current=overview;},[overview]);
  const [query,setQuery]=useState(returnView?.query??''),search=useRef<HTMLInputElement>(null),list=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!returnView||!list.current)return;
    list.current.scrollTop=returnView.scrollTop;
    if(!returnView.overview)[...list.current.querySelectorAll<HTMLButtonElement>('[data-record-key]')].find(button=>button.dataset.recordKey===returnView.key)?.focus({preventScroll:true});
  },[]);
  const recording=prefs.readingRecordEnabled!==false,summaryPinned=prefs.recordSummaryPinned!==false;
  const fixedSummary=simple||summaryPinned;
  const sort=prefs.readRecordSort??'recent',ordered=sortReadingRecordRows(filterReadingRecordRows(dayRows,query),sort);
  const summaryRows=day?ordered:rows,total=summaryRows.reduce((n,row)=>n+row.seconds,0),top=[...summaryRows].sort((a,b)=>b.seconds-a.seconds).slice(0,3);
  const [pending,setPending]=useState<'all'|Pick<ReadingRecordRow,'key'|'name'|'author'>|Pick<ReadingRecordRow,'key'|'name'|'author'>[]|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState('');
  const submitting=useRef(false);
  const [selecting,setSelecting]=useState(!!returnView?.selection),[selected,setSelected]=useState<Set<string>>(()=>new Set(returnView?.selection?.keys));
  const chosen=rows.filter(row=>selected.has(row.key)),hiddenSelected=chosen.length-ordered.filter(row=>selected.has(row.key)).length;
  const selectionFocus=useRef<{key?:string;scroll:number}>(undefined);
  useEffect(()=>{
    const target=selectionFocus.current;if(!target||!list.current)return;
    list.current.scrollTop=target.scroll;
    ([...list.current.querySelectorAll<HTMLButtonElement>('[data-record-key]')].find(button=>button.dataset.recordKey===target.key)||list.current).focus({preventScroll:true});
  },[selecting]);
  function beginSelection(key?:string){
    if(submitting.current)return;
    selectionFocus.current={key,scroll:list.current?.scrollTop??0};
    setSelected(new Set(key?[key]:[]));setSelecting(true);setMenu(false);setResult('');
  }
  function endSelection(){
    if(submitting.current)return;
    selectionFocus.current={key:selectionFocus.current?.key??returnView?.selection?.focusKey,scroll:list.current?.scrollTop??0};
    setSelecting(false);setSelected(new Set());setMenu(false);
  }
  function toggleSelection(key:string){
    if(submitting.current)return;
    setSelected(previous=>{const next=new Set(previous);if(next.has(key))next.delete(key);else next.add(key);return next;});
  }
  function selectVisible(invert:boolean){
    if(submitting.current)return;
    setSelected(previous=>{const next=new Set(previous);for(const row of ordered){if(invert&&next.has(row.key))next.delete(row.key);else next.add(row.key);}return next;});
  }
  function exit(){
    if(submitting.current)return;
    if(menu)setMenu(false);else if(selecting)endSelection();else close();
  }

  const [editing,setEditing]=useState<Pick<ReadingRecordRow,'key'|'name'|'author'>|null>(null);
  const [name,setName]=useState(''),[author,setAuthor]=useState(''),[authorChanged,setAuthorChanged]=useState(false),editInput=useRef<HTMLInputElement>(null);
  const display:RecordDisplay={name:name.trim(),author:authorChanged?author.trim():editing?.author};
  const collision=editing&&display.author!==undefined&&rows.some(row=>row.key!==editing.key&&row.name===display.name&&row.author===display.author);
  const focusAfterEdit=useRef(false);
  useEffect(()=>{
    if(editing)editInput.current?.focus();
    else if(focusAfterEdit.current){
      focusAfterEdit.current=false;
      if(!list.current?.contains(document.activeElement))search.current?.focus({preventScroll:true});
    }
  },[editing]);
  function changeDay(value:string){
    setDay(value);setDateDialog(false);setHeatmap(false);setResult('');if(list.current)list.current.scrollTop=0;
  }
  function edit(row:ReadingRecordRow){
    if(day)return;
    setEditing({key:row.key,name:row.name,author:row.author});setName(row.name);setAuthor(row.author??'');setAuthorChanged(false);setError('');setResult('');
  }
  function cancelEdit(){if(!submitting.current){setEditing(null);setError('');}}
  async function confirmEdit(){
    if(day||!editing||submitting.current)return;
    if(!display.name){setError('书名不能为空');editInput.current?.focus();return;}
    submitting.current=true;setBusy(true);setError('');
    try{
      const result=await editBook(editing.key,display);
      setResult(result.count?`已更新 ${result.count} 段阅读记录的显示信息`:result.matched?'显示信息没有变化':'这本书已没有阅读记录');
      focusAfterEdit.current=true;setEditing(null);
    }catch(error){setError('保存失败：'+(error instanceof Error?error.message:String(error)));}
    finally{submitting.current=false;setBusy(false);}
  }
  async function activate(row:ReadingRecordRow){
    if(submitting.current)return;
    if(selecting){toggleSelection(row.key);return;}
    submitting.current=true;setBusy(true);setResult('');
    try{await open({key:row.key,name:row.name,author:row.author},{key:row.key,query,...(day?{day}:{}),scrollTop:list.current?.scrollTop??0});}
    catch(error){setResult('打开失败：'+(error instanceof Error?error.message:String(error)));}
    finally{submitting.current=false;setBusy(false);}
  }
  function openRank(row:Pick<ReadingRecordRow,'key'|'name'|'author'>,view:ReadingPeriodView) {
    return open(row,{key:row.key,query,...(day?{day}:{}),scrollTop:list.current?.scrollTop??0,overview:view,
      ...(selecting?{selection:{keys:[...selected],focusKey:selectionFocus.current?.key??returnView?.selection?.focusKey}}:{})});
  }
  function ask(scope:NonNullable<typeof pending>){if(day)return;setMenu(false);setPending(scope);setError('');setResult('');}
  function cancel(){if(!submitting.current){setPending(null);setError('');}}
  async function confirm(){
    if(day||!pending||submitting.current)return;
    submitting.current=true;setBusy(true);setError('');setResult('');
    try{
      if(pending==='all'){
        const count=await clear();setQuery('');setResult(count?`已清除 ${count} 段阅读记录`:'当前没有阅读记录，无需清除');
      }else if(Array.isArray(pending)){
        const count=await removeSelected(pending.map(row=>row.key));
        setResult(count?`已删除所选的 ${count} 段阅读记录`:'所选书籍已没有阅读记录');
        selectionFocus.current={scroll:list.current?.scrollTop??0};setSelected(new Set());setSelecting(false);
      }else{
        const count=await removeBook(pending.key);setResult(count?`已删除《${pending.name}》的 ${count} 段阅读记录`:'这本书已没有阅读记录');
      }
      setPending(null);
    }catch(error){setError((pending==='all'?'清除失败：':'删除失败：')+(error instanceof Error?error.message:String(error)));}
    finally{submitting.current=false;setBusy(false);}
  }
  const summary=<div className={'record-overview'+(simple?' simple':'')}><div>{day&&<small>当日搜索结果</small>}<strong>{summaryRows.length}</strong> 本书<p>{day?'当日阅读时长':'总阅读时长'} {day?formatReadingBucketDuration(total,prefs):formatReadingDuration(total,prefs)}</p></div>{!simple&&<div className="record-cover-stack">{top.map(row=><RecordCover key={row.key} row={row} prefs={prefs}/>)}</div>}</div>;
  return <><Modal title={selecting?`已选 ${chosen.length} 本`:"阅读记录"} close={exit} wide bodyClassName={'reading-record-body'+(day?' record-day-filtered':'')} actions={<div className="record-layout-actions"><button ref={overviewEntry} type="button" className="icon-button" aria-label="阅读统计概览" title="阅读统计概览" aria-haspopup="dialog" disabled={busy} onClick={event=>{event.currentTarget.focus({preventScroll:true});setMenu(false);setOverview(true);}}><ChartColumn aria-hidden="true"/></button><button ref={menuEntry} type="button" className="icon-button" aria-label="阅读记录菜单" title="阅读记录菜单" aria-haspopup="menu" aria-expanded={menu} disabled={busy} onClick={()=>setMenu(!menu)}><MoreVertical/></button>
    {menu&&<div className="record-layout-menu" role="menu"><button role="menuitem" disabled={!rows.length||busy} onClick={()=>selecting?endSelection():beginSelection()}>{selecting?'退出多选':'多选记录'}</button>{sortOptions.map(([value,label])=><button key={value} role="menuitemradio" aria-checked={sort===value} onClick={()=>{save({...prefs,readRecordSort:value});setMenu(false);}}><span>{label}</span><span aria-hidden="true">{sort===value?'✓':''}</span></button>)}<button role="menuitemcheckbox" aria-checked={simple} onClick={()=>{save({...prefs,readRecordSimpleLayout:!simple});setMenu(false);}}><span>简洁布局</span><span aria-hidden="true">{simple?'✓':''}</span></button><button role="menuitemcheckbox" aria-checked={recording} onClick={()=>{save({...prefs,readingRecordEnabled:!recording});setMenu(false);}}><span>开启阅读记录</span><span aria-hidden="true">{recording?'✓':''}</span></button>
      {durationOptions.map(([key,label,fallback])=>{const checked=prefs[key]??fallback;return <button key={key} role="menuitemcheckbox" aria-checked={checked} onClick={()=>{save({...prefs,[key]:!checked});setMenu(false);}}><span>{label}</span><span aria-hidden="true">{checked?'✓':''}</span></button>;})}
      <button role="menuitemcheckbox" aria-checked={summaryPinned} onClick={()=>{save({...prefs,recordSummaryPinned:!summaryPinned});setMenu(false);}}><span>固定统计卡片</span><span aria-hidden="true">{summaryPinned?'✓':''}</span></button>
      <button role="menuitem" aria-haspopup="dialog" onClick={()=>{menuEntry.current?.focus({preventScroll:true});setMenu(false);setHeatmap(true);}}>阅读热图</button>
      <button role="menuitem" aria-haspopup="dialog" onClick={()=>{menuEntry.current?.focus({preventScroll:true});setMenu(false);setDateDialog(true);}}>按日期筛选</button>
      <button role="menuitem" disabled={!!day||!records.length||busy||selecting} onClick={()=>ask('all')}>清除全部阅读记录</button></div>}</div>}>
    <form className="record-search" role="search" aria-label="阅读记录搜索" onSubmit={event=>{event.preventDefault();search.current?.blur();}}><div><input ref={search} type="search" aria-label="搜索阅读记录" placeholder="搜索书名或作者" value={query} onChange={event=>setQuery(event.target.value)}/><button type="button" disabled={!query} onClick={()=>{setQuery('');search.current?.focus();}}>清除搜索</button></div><small role="status">当前 {ordered.length} / {dayRows.length} 本{day?'（当日）':''}</small>
      {day&&<div className="record-day-active"><span aria-label={'筛选日期：'+day}>{day} · 只读</span><button type="button" onClick={()=>{changeDay('');search.current?.focus({preventScroll:true});}}>清除日期筛选</button></div>}</form>
    {selecting&&<div className="record-selection-tools" role="group" aria-label="批量选择阅读记录">
      <small role="status">已选 {chosen.length} 本{hiddenSelected>0?`，其中 ${hiddenSelected} 本不在当前结果`:''}</small>
      <div><button disabled={!ordered.length||busy} onClick={()=>selectVisible(false)}>全选当前</button><button disabled={!ordered.length||busy} onClick={()=>selectVisible(true)}>反选当前</button><button className="danger-button" disabled={!!day||!chosen.length||busy} onClick={()=>ask(chosen.map(({key,name,author})=>({key,name,author})))}>删除所选</button></div>
    </div>}
    {fixedSummary&&summary}
    <div ref={list} className="record-list-scroll" role="region" aria-label="阅读记录列表" tabIndex={0}>
    {!fixedSummary&&summary}
    {ordered.map(row=><article className={'reading-record'+(simple?' simple':'')+(selecting?' selecting':'')+(selecting&&selected.has(row.key)?' record-selected':'')} key={row.key}>
      <div className="record-open-content">
        {!simple&&<RecordCover row={row} prefs={prefs}/>}<div className="reading-record-text"><h3>{row.name}</h3><p>{row.author||'未知作者'}</p>{!simple&&<p>{row.chapter||'暂无章节信息'}</p>}<small>{day?'当日时长':'阅读时长'} {day?formatReadingBucketDuration(row.seconds,prefs):formatReadingDuration(row.seconds,prefs)}{row.started>0?' · '+new Date(row.started).toLocaleDateString('zh-CN'):''}</small></div>
        <RecordOpenButton row={row} selecting={selecting} checked={selected.has(row.key)} disabled={busy} activate={()=>void activate(row)} select={()=>beginSelection(row.key)}/>
      </div>
      {!selecting&&<div className="record-row-actions">
        <IconButton label={`编辑《${row.name}》 · ${row.author||'未知作者'}的阅读记录`} disabled={busy||!!day} onClick={()=>edit(row)}><Pencil aria-hidden="true"/></IconButton>
        <IconButton label={`删除《${row.name}》 · ${row.author||'未知作者'}的阅读记录`} disabled={busy||!!day} onClick={()=>ask({key:row.key,name:row.name,author:row.author})}><Trash2 aria-hidden="true"/></IconButton>
      </div>}
    </article>)}
    {!ordered.length&&<p className="empty">{day?(dayRows.length?'当日没有匹配的阅读记录':'当日没有阅读记录'):rows.length?'没有匹配的阅读记录':'还没有阅读记录'}</p>}
    </div>
    {result&&<p className="record-result" role="status">{result}</p>}
  </Modal>
  {dateDialog&&<Modal title="按日期筛选" page={false} centered close={()=>setDateDialog(false)}>
    <form className="record-day-form" onSubmit={event=>{event.preventDefault();const date=new FormData(event.currentTarget).get('day');if(typeof date==='string'&&date)changeDay(date);}}>
      <label>筛选日期<input type="date" required name="day" defaultValue={day||localReadingDate(new Date())}/></label>
      <p>按阅读开始的本地日期筛选。搜索同时缩小列表和当日统计；清除日期筛选后可编辑或删除。</p>
      <div className="favorite-controls"><button type="button" onClick={()=>setDateDialog(false)}>取消</button><button type="submit">应用日期筛选</button></div>
    </form>
  </Modal>}
  {heatmap&&<Modal title="阅读热图" page={false} wide close={()=>setHeatmap(false)}><ReadingHeatmap records={records} prefs={prefs} switchable applyDay={changeDay}/></Modal>}
  {overview&&<ReadingPeriodOverview records={records} books={books} prefs={prefs} open={openRank} returnView={overviewReturn.current} close={()=>{overviewReturn.current=undefined;setOverview(false);}}/>}
  {editing&&<Modal title="编辑阅读记录" page={false} centered close={cancelEdit}>
    <form className="record-edit-form" onSubmit={event=>{event.preventDefault();void confirmEdit();}}>
      <p>修改已有阅读记录的显示信息，保留书架和原始阅读时段。</p>
      <label>书名<input ref={editInput} aria-label="记录显示书名" value={name} disabled={busy} onChange={event=>{setName(event.target.value);setError('');}}/></label>
      <label>作者<input aria-label="记录显示作者" placeholder="未知作者" value={author} disabled={busy} onChange={event=>{setAuthor(event.target.value);setAuthorChanged(true);setError('');}}/></label>
      {collision&&<p role="status">已有相同书名和作者的记录，保存后将合并显示。</p>}
      {error&&<p role="alert">{error}</p>}
      <div className="favorite-controls"><button type="button" disabled={busy} onClick={cancelEdit}>取消</button><button type="submit" disabled={busy}>{busy?'正在保存…':'保存显示信息'}</button></div>
    </form>
  </Modal>}
  {pending&&<Modal title={pending==='all'?'清除全部阅读记录':Array.isArray(pending)?'删除所选阅读记录':'删除本书阅读记录'} page={false} centered close={cancel}>
    {pending==='all'?<><p>当前共 {rows.length} 本书、{records.length} 段阅读记录。</p>
    <p>将清除所有阅读记录，包含搜索未显示的记录和确认前新增的记录。书库、阅读进度、书签及其他数据保持。</p></>:Array.isArray(pending)?<>
      <p>将删除所选 {pending.length} 本的阅读记录，包含当前搜索未显示的所选项。</p>
      <ul className="record-delete-selection">{pending.map(row=><li key={row.key}>《{row.name}》 · {row.author||'未知作者'}</li>)}</ul>
      <p>删除确认时仍属于这些书的全部时段，包含新增加的时段。未选记录、书库、进度和书签保持。</p></>:<>
      <p className="record-delete-identity">《{pending.name}》 · {pending.author||'未知作者'}</p>
      <p>将删除确认时仍属于这本书的全部阅读记录，包括新增加的时段。书籍、阅读进度和书签会保留。</p></>}
    {error&&<p role="alert">{error}</p>}
    <div className="favorite-controls"><button disabled={busy} onClick={cancel}>取消</button><button className="danger-button" disabled={busy} onClick={()=>void confirm()}>{pending==='all'?(busy?'正在清除…':'确认清除全部记录'):(busy?'正在删除…':Array.isArray(pending)?'确认删除所选记录':'确认删除本书记录')}</button></div>
  </Modal>}</>;
}
