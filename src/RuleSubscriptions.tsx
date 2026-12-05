import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {LegadoIcon} from './LegadoIcon';
import {Modal} from './ui';
import {useSourceGestures} from './useSourceGestures';
import {canUpdateSubscription,filterSubscriptions,SUBSCRIPTION_ERRORS,subscriptionKey,subscriptionTypeName,type SourceSubscription} from './source-subscriptions';
import {safeSourceError} from './source-management';
import {SubscriptionImport} from './SubscriptionImport';
import './rule-subscriptions.css';

type EditorState={baseline:SourceSubscription|null;draft:SourceSubscription;intervalText:string};

export function RuleSubscriptions({entries,toolbar,busy,error,clearError,saveEntry,reorder,renumber,remove,refresh,update,imported,close}:{entries:SourceSubscription[];toolbar:HTMLElement|null;busy:string;error:string;clearError?:()=>void;saveEntry:(baseline:SourceSubscription|null,draft:SourceSubscription)=>Promise<{changed:boolean}>;reorder:(key:string,target:string,after:boolean,baselineOrder:readonly string[])=>Promise<{changed:boolean}>;renumber:(baselineOrder:readonly string[])=>Promise<{entries:SourceSubscription[];changedCount:number}>;remove:(targets:SourceSubscription[],query:string)=>Promise<string[]>;refresh?:()=>Promise<void>;update:(entry:SourceSubscription)=>void;imported:(entries:SourceSubscription[])=>Promise<void>;close:()=>void}) {
  const [menu,setMenu]=useState(''),[editor,setEditor]=useState<EditorState|null>(null),[editorError,setEditorError]=useState(''),[listError,setListError]=useState(''),[deleteError,setDeleteError]=useState(''),[saving,setSaving]=useState(false);
  const [importEntry,setImportEntry]=useState<SourceSubscription|null>(null);
  const [query,setQuery]=useState(''),[selected,setSelected]=useState(new Set<string>()),[message,setMessage]=useState('');
  const [confirmDelete,setConfirmDelete]=useState<{targets:SourceSubscription[];query:string}|null>(null);
  const submitting=useRef(false),pendingFocusKey=useRef('');
  const ordered=filterSubscriptions(entries,query),chosen=ordered.filter(row=>selected.has(subscriptionKey(row))),disabled=!!busy||saving;
  const keyCounts=new Map<string,number>();
  for(const row of ordered){const key=subscriptionKey(row);keyCounts.set(key,(keyCounts.get(key)||0)+1);}
  const hasDuplicateKeys=[...keyCounts.values()].some(count=>count>1);
  useEffect(()=>{setSelected(old=>new Set([...old].filter(key=>entries.some(row=>subscriptionKey(row)===key))));},[entries]);
  const clearBanner=()=>{setListError('');setMessage('');clearError?.();};
  const closeEditor=()=>{if(saving||submitting.current)return;setEditor(null);setEditorError('');};
  const closeConfirmDelete=()=>{if(saving||submitting.current)return;setConfirmDelete(null);setDeleteError('');};
  const moveRow=async(key:string,target:string,after:boolean)=>{
    if(disabled||submitting.current||query.trim()||selected.size||hasDuplicateKeys||key===target)return;
    const fromKeyboard=!!(gestures.list.current&&document.activeElement&&gestures.list.current.contains(document.activeElement));
    pendingFocusKey.current=fromKeyboard?key:'';
    submitting.current=true;setSaving(true);clearBanner();
    try{
      const result=await reorder(key,target,after,ordered.map(subscriptionKey));
      setMessage(result.changed?'已调整订阅顺序':'订阅顺序未变');
    }catch(e){
      pendingFocusKey.current='';setListError(safeSourceError(e));
    }finally{submitting.current=false;setSaving(false);}
  };
  const renumberList=async()=>{
    setMenu('');
    if(disabled||submitting.current||!entries.length||query.trim()||selected.size)return;
    submitting.current=true;setSaving(true);clearBanner();
    try{
      const result=await renumber(ordered.map(subscriptionKey));
      setMessage(!result.entries.length?'没有可重新编号的规则订阅':result.changedCount?`已重新编号 ${result.changedCount} 条订阅`:'订阅编号已是连续顺序');
    }catch(e){setListError(safeSourceError(e));}finally{submitting.current=false;setSaving(false);}
  };
  const gestures=useSourceGestures({order:ordered.map(subscriptionKey),selected,canDrag:!query.trim()&&!selected.size&&!hasDuplicateKeys,disabled:disabled||!!editor||!!menu||!!importEntry||!!confirmDelete,select:setSelected,move:(key,target,after)=>{void moveRow(key,target,after);}});
  const byKey=hasDuplicateKeys?null:new Map(ordered.map(row=>[subscriptionKey(row),row]));
  const displayed=gestures.preview&&byKey?gestures.preview.map(key=>byKey.get(key)).filter((row):row is SourceSubscription=>!!row):ordered;
  useEffect(()=>{
    const targetKey=pendingFocusKey.current,container=gestures.list.current;
    if(!targetKey||!container||disabled)return;
    pendingFocusKey.current='';
    for(const node of container.querySelectorAll<HTMLElement>('.subscription-row')) {
      if(node.dataset.sourceKey===targetKey){node.querySelector<HTMLButtonElement>('button.source-title')?.focus();break;}
    }
  },[entries,disabled,gestures.list]);
  useEffect(()=>{
    const back=(event:Event)=>{event.preventDefault();event.stopImmediatePropagation();if(importEntry||saving||submitting.current)return;if(confirmDelete)closeConfirmDelete();else if(editor)closeEditor();else if(menu)setMenu('');else if(selected.size)setSelected(new Set());else if(query)setQuery('');else close();};
    const page=toolbar?.closest('[role="dialog"]');page?.addEventListener('legado-page-back',back);
    return()=>page?.removeEventListener('legado-page-back',back);
  },[toolbar,editor,menu,saving,importEntry,confirmDelete,selected,query,close]);
  const openCreate=()=>{setEditorError('');clearBanner();setMenu('');setEditor({baseline:null,draft:{name:'',url:'',type:0,autoUpdate:false,updateInterval:0,silentUpdate:false},intervalText:'0'});};
  const openEdit=(entry:SourceSubscription)=>{setEditorError('');clearBanner();setMenu('');setEditor({baseline:entry,draft:{...entry},intervalText:String(entry.updateInterval??0)});};
  const patch=(value:Partial<SourceSubscription>,intervalText?:string)=>setEditor(current=>current?{...current,draft:{...current.draft,...value},intervalText:intervalText??current.intervalText}:null);
  const toggle=(key:string)=>setSelected(old=>{const next=new Set(old);next.has(key)?next.delete(key):next.add(key);return next;});
  const requestDelete=(targets:SourceSubscription[])=>{setMenu('');clearBanner();setDeleteError('');if(targets.length)setConfirmDelete({targets,query});};
  const deleteSelected=async()=>{
    if(disabled||submitting.current||!confirmDelete)return;
    submitting.current=true;setSaving(true);setDeleteError('');setListError('');
    try{const deleted=await remove(confirmDelete.targets,confirmDelete.query),skipped=confirmDelete.targets.length-deleted.length;setMessage(`已删除 ${deleted.length} 条订阅${skipped?`，${skipped} 条已变化或不存在，已跳过`:''}`);setSelected(new Set());setConfirmDelete(null);}catch(e){setDeleteError(safeSourceError(e));}finally{submitting.current=false;setSaving(false);}
  };
  const submitEditor=async()=>{
    if(!editor||disabled||submitting.current)return;
    setEditorError('');
    let updateInterval=editor.draft.updateInterval;
    if(editor.draft.autoUpdate) {
      const raw=editor.intervalText.trim();
      if(!/^\d+$/.test(raw)){setEditorError(SUBSCRIPTION_ERRORS.invalidInterval);return;}
      updateInterval=Number(raw);
      if(!Number.isInteger(updateInterval)||updateInterval<0||updateInterval>2147483647){setEditorError(SUBSCRIPTION_ERRORS.invalidInterval);return;}
    }
    submitting.current=true;setSaving(true);
    try{
      const result=await saveEntry(editor.baseline,{...editor.draft,updateInterval});
      const created=!editor.baseline;
      setEditor(null);setEditorError('');
      setMessage(created?'已新增规则订阅':result.changed?'已保存规则订阅':'订阅内容未变');
    }catch(e){setEditorError(safeSourceError(e));}finally{submitting.current=false;setSaving(false);}
  };
  const typeOptions=editor?[...new Set([0,1,2,3,editor.baseline?.type,editor.draft.type].filter((value):value is number=>typeof value==='number'&&Number.isInteger(value)))]:[0,1,2,3];
  return <div className="rule-subscriptions">
    {toolbar&&createPortal(<><span className="source-manager-title">规则订阅</span><button className="icon-button" aria-label="新增规则订阅" disabled={disabled} onClick={openCreate}><LegadoIcon name="ic_add"/></button><button className="icon-button" aria-label="规则订阅菜单" disabled={disabled} onClick={()=>setMenu(menu==='list'?'':'list')}><LegadoIcon name="ic_more_vert"/></button></>,toolbar)}
    {menu&&<><button className="source-panel-dismiss" aria-label="关闭订阅菜单" onClick={()=>setMenu('')}/><div className="source-popup">{menu==='list'?<button disabled={disabled||!entries.length||!!query.trim()||!!selected.size} onClick={()=>void renumberList()}>重新编号</button>:<button disabled={disabled} onClick={()=>requestDelete(ordered.filter(row=>subscriptionKey(row)===menu))}>删除</button>}</div></>}
    <div className="subscription-search"><input type="search" aria-label="搜索规则订阅" placeholder="搜索名称或地址" value={query} disabled={disabled} onChange={event=>{setQuery(event.target.value);clearBanner();}}/>{query&&<button className="text-button" aria-label="清空订阅搜索" disabled={disabled} onClick={()=>{setQuery('');clearBanner();}}>清空</button>}</div>
    <div className="subscription-selection"><label><input type="checkbox" aria-label="全选可见订阅" disabled={disabled||!ordered.length} checked={!!ordered.length&&chosen.length===ordered.length} onChange={event=>setSelected(event.target.checked?new Set(ordered.map(subscriptionKey)):new Set())}/>全选（{chosen.length}/{ordered.length}）</label><button className="text-button" disabled={disabled||!ordered.length} onClick={()=>setSelected(new Set(ordered.filter(row=>!selected.has(subscriptionKey(row))).map(subscriptionKey)))}>反选订阅</button><button className="text-button" disabled={disabled||!chosen.length} onClick={()=>requestDelete(chosen)}>删除所选</button></div>
    {!editor&&!confirmDelete&&!importEntry&&(listError||error)&&<p className="warning" role="alert">{listError||error}</p>}{busy&&<p role="status">{busy}</p>}{message&&<p role="status">{message}</p>}
    <div className="subscription-list" ref={gestures.list} {...gestures.handlers}>{displayed.map((entry,index)=>{
      const key=subscriptionKey(entry),reactKey=(keyCounts.get(key)||0)>1?`${key}#${index}`:key,name=entry.name||entry.url,canUpdate=canUpdateSubscription(entry);
      return <article className="subscription-row" key={reactKey} data-source-key={key} data-dragging={gestures.dragging===key}>
        <label className="subscription-select"><input type="checkbox" aria-label={`选择订阅 ${name}`} disabled={disabled} checked={selected.has(key)} onChange={()=>toggle(key)}/></label>
        <button className="source-title" aria-label={canUpdate?`检查更新 ${name}`:name} disabled={disabled} onClick={()=>{if(canUpdate){clearBanner();if((entry.type??0)===0)update(entry);else setImportEntry(entry);}}}><strong>{name}</strong><span className="subscription-description"><span className="subscription-type">{subscriptionTypeName(entry)}</span><span className="subscription-url">{entry.url}</span></span>{Number.isFinite(entry.updated??entry.update)&&<small>{new Date((entry.updated??entry.update)!).toLocaleString()}{entry.count!==undefined?` · ${entry.count} 项`:''}</small>}{!canUpdate&&<small>暂不支持更新，订阅已保留</small>}</button>
        <button className="icon-button" aria-label={`编辑 ${name}`} disabled={disabled} onClick={()=>openEdit(entry)}><LegadoIcon name="ic_edit"/></button><button className="icon-button" aria-label={`订阅操作 ${name}`} disabled={disabled} onClick={()=>setMenu(menu===key?'':key)}><LegadoIcon name="ic_more_vert"/></button>
      </article>;
    })}{!ordered.length&&<div className="legado-empty">{entries.length?'没有匹配的规则订阅':'没有规则订阅'}</div>}</div>
    {confirmDelete&&<Modal title="删除规则订阅" page={false} centered close={closeConfirmDelete}><p>删除选中的 {confirmDelete.targets.length} 条订阅？已导入的规则、书籍和阅读数据会保留。</p><p className="subtle">筛选隐藏项不会删除。确认前已变化或不存在的订阅会跳过。</p>{deleteError&&<p className="warning" role="alert">{deleteError}</p>}<div className="source-actions"><button className="text-button" disabled={disabled} onClick={closeConfirmDelete}>取消</button><button className="danger-button" disabled={disabled} onClick={()=>void deleteSelected()}>确认删除订阅</button></div></Modal>}
    {importEntry&&<SubscriptionImport entry={importEntry} close={()=>setImportEntry(null)} imported={imported} refresh={refresh}/>}
    {editor&&<Modal title={editor.baseline?'编辑规则订阅':'新增规则订阅'} page={false} centered close={closeEditor}><form className="subscription-editor" noValidate onSubmit={event=>{event.preventDefault();void submitEditor();}}><label className="field">类型<select aria-label="订阅类型" disabled={disabled} value={editor.draft.type??0} onChange={event=>patch({type:Number(event.target.value)})}>{typeOptions.map(type=><option key={type} value={type}>{subscriptionTypeName({url:'',type})}</option>)}</select></label>
      <label className="field">名称<input aria-label="订阅名称" disabled={disabled} value={editor.draft.name??''} onChange={event=>patch({name:event.target.value})}/></label><label className="field">URL<input aria-label="订阅地址" disabled={disabled} value={editor.draft.url} onChange={event=>patch({url:event.target.value})}/></label>
      <div className="subscription-update-options"><label className="check-line"><input type="checkbox" aria-label="自动更新" disabled={disabled} checked={!!editor.draft.autoUpdate} onChange={event=>{if(event.target.checked){const parsed=Number(editor.intervalText),nextInterval=Number.isInteger(parsed)&&parsed>0?parsed:24;patch({autoUpdate:true,updateInterval:nextInterval},String(nextInterval));}else patch({autoUpdate:false,updateInterval:0,silentUpdate:false},'0');}}/>自动更新</label><label className="check-line"><input type="checkbox" aria-label="静默更新" disabled={disabled||!editor.draft.autoUpdate} checked={!!editor.draft.silentUpdate} onChange={event=>patch({silentUpdate:event.target.checked})}/>静默更新</label><label className="check-line">间隔<input aria-label="更新间隔（小时）" type="number" min="0" max="2147483647" step="1" disabled={disabled||!editor.draft.autoUpdate} value={editor.intervalText} onChange={event=>{const raw=event.target.value;if(raw===''){patch({},'');return;}if(raw.trim()==='0'){patch({autoUpdate:false,updateInterval:0,silentUpdate:false},'0');return;}const parsed=Number(raw.trim());patch(/^\d+$/.test(raw.trim())&&Number.isInteger(parsed)?{updateInterval:parsed}:{},raw);}}/>小时</label></div>
      <p className="subtle">自动更新设置仅保存，定时更新尚未启用。</p>{editorError&&<p className="warning" role="alert">{editorError}</p>}<div className="source-actions"><button type="button" className="text-button" disabled={disabled} onClick={closeEditor}>取消</button><button className="text-button" disabled={disabled}>保存</button></div>
    </form></Modal>}
  </div>;
}
