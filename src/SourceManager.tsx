import { useEffect, useRef, useState } from 'react';
import './source-check.css';
import { createPortal } from 'react-dom';
import { LegadoIcon } from './LegadoIcon';
import { RefreshCw } from 'lucide-react';
import type { Book, Source } from './model';
import * as storage from './storage';
import { decodeText } from './import';
import { pickFiles, saveFile } from './files';
import { parseSources, sourceSupport } from './sources';
import { fetchText } from './network';
import { SourceEditor } from './SourceEditor';
import { SourceHelp } from './SourceHelp';
import { QrScanner } from './QrScanner';
import { shareFile, sourceExport } from './sharing';
import { moveSourceRelative, selectSourceInterval } from './source-gestures';
import { useSourceGestures } from './useSourceGestures';
import {subscriptionKey,type SourceSubscription} from './source-subscriptions';
import {RuleSubscriptions} from './RuleSubscriptions';
import {readSubscriptionText} from './rule-subscription-import';
import {SourceCheckConfig} from './SourceCheckConfig';
import {defaultSourceCheckOptions,sourceCheckConcurrency,sourceCheckOptionLabels} from './source-check-options';
import {sourceCheckKeyword} from './source-keyword';
import {checkSourceBatch} from './source-check-batch';
import { changeGroups, defaultSourceFilter, filterSources, mergeSourceImport, moveSources, safeSourceError, sourceGroups, sourceHost, type SourceFilter } from './source-management';

export function SourceManager({ sources, books, refresh, notify, login, search, initialEditor }: { initialEditor?:Source|null;sources: Source[]; books: Book[]; refresh: () => Promise<void>; notify: (text: string) => void; login: (source: Source) => void; search: (source: Source) => void }) {
  const [toolsPanel, updateToolsPanel] = useState('');
  const setToolsPanel=(value:string)=>{if(toolsPanel==='check'&&value!=='check')stopCheck();updateToolsPanel(value);};
  const [subscriptionsPage,setSubscriptionsPage]=useState(false);
  const subscriptionRequest=useRef(0),subscriptionSync=useRef(0),activeRun=useRef(0),subscriptionAbort=useRef<AbortController|null>(null);
  const [scan, setScan] = useState(false);
  const [toolbar, setToolbar] = useState<HTMLElement | null>(null);
  useEffect(() => { setToolbar(document.getElementById('source-toolbar')); }, []);
  const [filter, setFilter] = useState<SourceFilter>(defaultSourceFilter);
  const [selected, setSelected] = useState(new Set<string>()), [rowMenu, setRowMenu] = useState('');
  const [editor, setEditor] = useState<Source | null>(initialEditor||null), [originalKey, setOriginalKey] = useState(initialEditor?.bookSourceUrl||'');
  const [busy, setBusy] = useState(''), [error, setError] = useState('');
  const [incoming, setIncoming] = useState<Source[] | null>(null), [importKeys, setImportKeys] = useState(new Set<string>());
  const [overwrite, setOverwrite] = useState(true), [preserveState, setPreserveState] = useState(true);
  const [url, setUrl] = useState(''), [json, setJson] = useState(''), [keepSubscription, setKeepSubscription] = useState(false), [importSaveSubscription, setImportSaveSubscription] = useState(false);
  const [subscriptions, setSubscriptions] = useState<SourceSubscription[]>([]), [importUrl, setImportUrl] = useState(''), [importSubscriptionKey,setImportSubscriptionKey] = useState('');
  const [importSubscriptionBaseline,setImportSubscriptionBaseline]=useState<SourceSubscription|null>(null);
  const [groupName, setGroupName] = useState(''), [newGroup, setNewGroup] = useState(''), [confirmDelete, setConfirmDelete] = useState(false);
  const [checkWord, setCheckWord] = useState('我的'), [checkOptions,setCheckOptions]=useState(defaultSourceCheckOptions),[checkOptionsReady,setCheckOptionsReady]=useState(false),[checkLog, setCheckLog] = useState<string[]>([]);
  const closeImport = () => { setIncoming(null); setImportUrl(''); setImportSubscriptionKey(''); setImportSubscriptionBaseline(null); setImportSaveSubscription(false); setKeepSubscription(false); setError(''); };
  useEffect(() => {
    const back = (event: Event) => {
      if(subscriptionsPage&&!incoming)return;
      if(toolsPanel==='checkConfig')setToolsPanel('check');
      else if (confirmDelete) setConfirmDelete(false);
      else if (toolsPanel) { if (toolsPanel === 'import') setKeepSubscription(false); setToolsPanel(''); }
      else if (rowMenu) setRowMenu('');
      else if (incoming) { if (!busy) closeImport(); }
      else return;
      event.preventDefault(); event.stopImmediatePropagation();
    };
    const page = toolbar?.closest('[role="dialog"]');
    page?.addEventListener('legado-page-back', back);
    return () => page?.removeEventListener('legado-page-back', back);
  }, [toolbar, toolsPanel, rowMenu, incoming, confirmDelete, subscriptionsPage, busy]);
  const mounted = useRef(true),checkController=useRef<AbortController|null>(null),checkSequence=useRef(0),pendingCheck=useRef<Promise<void>|null>(null);
  const [checking,setChecking]=useState(false);
  const stopCheck=()=>{if(!checkController.current)return;checkSequence.current++;checkController.current.abort();checkController.current=null;activeRun.current++;setChecking(false);setBusy('');setCheckLog(old=>[...old,'已停止校验']);};
  useEffect(()=>{
    const leave=()=>stopCheck();
    window.addEventListener('pagehide',leave);window.addEventListener('beforeunload',leave);
    return()=>{window.removeEventListener('pagehide',leave);window.removeEventListener('beforeunload',leave);};
  },[]);
  const applySubscriptions = (next: SourceSubscription[]) => { subscriptionSync.current++; if (mounted.current) setSubscriptions(next); };
  const syncSubscriptions = async () => {
    const token = ++subscriptionSync.current;
    const latest = await storage.sourceSubscriptions();
    if (mounted.current && token === subscriptionSync.current) setSubscriptions(latest);
    return latest;
  };
  useEffect(() => { mounted.current = true; storage.preference('sourceManager', defaultSourceFilter).then(value=>{if(mounted.current)setFilter({...defaultSourceFilter,...value});}); syncSubscriptions().catch(e=>{if(mounted.current)setError(safeSourceError(e));}); return () => { mounted.current = false; checkSequence.current++;checkController.current?.abort();checkController.current=null; subscriptionAbort.current?.abort(); subscriptionAbort.current = null; }; }, []);
  useEffect(() => { if (subscriptionsPage && !incoming) syncSubscriptions().catch(e => { if (mounted.current) setError(safeSourceError(e)); }); }, [subscriptionsPage, incoming]);
  useEffect(()=>{let active=true;storage.sourceCheckOptions().then(value=>{if(active){setCheckOptions(value);setCheckOptionsReady(true);}}).catch(error=>{if(active)setError(safeSourceError(error));});return()=>{active=false;};},[]);
  const configure = (next: SourceFilter) => { setFilter(next); storage.put('settings', 'sourceManager', next).catch(e => setError(safeSourceError(e))); };
  const groups = [...new Set(sources.flatMap(sourceGroups))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const visible = filterSources(sources, filter), chosen = visible.filter(s => selected.has(s.bookSourceUrl)), chosenKeys = new Set(chosen.map(source => source.bookSourceUrl));
  const run = async (label: string, action: () => Promise<void>, ignoreAbort = false) => {
    stopCheck();const token = ++activeRun.current;
    setBusy(label); setError('');
    try { await action(); }
    catch (e) { if (mounted.current && token === activeRun.current && !(ignoreAbort && e instanceof Error && e.name === 'AbortError')) setError(safeSourceError(e)); }
    finally { if (mounted.current && token === activeRun.current) setBusy(''); }
  };
  const save = async (changes: Source[], remove: string[] = []) => { await storage.saveSources(changes, remove); await refresh(); };
  const gestures = useSourceGestures({ order: visible.map(source => source.bookSourceUrl), selected, canDrag: filter.sort === 'customOrder' && !filter.domainGroups, disabled: !!busy || !!editor || !!incoming || !!toolsPanel || !!rowMenu || confirmDelete || subscriptionsPage, select: setSelected, move: (key, target, after) => {
    run('正在保存排序', async () => { const current = await storage.all<Source>('sources'); await save(moveSourceRelative(current, key, target, after, filter.descending)); });
  } });
  const displayed = gestures.preview ? gestures.preview.flatMap(key => { const source = visible.find(item => item.bookSourceUrl === key); return source ? [source] : []; }) : visible;
  const preview = (text: string, address = '', subscription?:SourceSubscription, saveSubscription = !!subscription) => { const parsed = parseSources(text); setIncoming(parsed); setImportKeys(new Set(parsed.map(s => s.bookSourceUrl))); setImportUrl(address); setImportSubscriptionKey(subscription?subscriptionKey(subscription):'');setImportSubscriptionBaseline(subscription??null);setImportSaveSubscription(saveSubscription); };
  const exportSources = (items: Source[]) => run('正在导出', async () => { const file = sourceExport(items); if (await saveFile(file.name, file.text)) notify(`已导出 ${items.length} 个书源`); });
  const shareSources = () => { setToolsPanel(''); return run('正在打开分享', async () => { await shareFile(sourceExport(chosen)); }); };
  const batch = (patch: Partial<Source>) => { setToolsPanel(''); return run('正在保存', () => save(chosen.map(s => ({ ...s, ...patch })))); };
  const edit = (source: Source, original = source.bookSourceUrl) => { stopCheck();setToolsPanel('');setOriginalKey(original); setEditor(source); setRowMenu(''); };
  const inspect = async(items:Source[])=>{
    if(!checkOptionsReady)return;
    checkController.current?.abort();const next=new AbortController(),sequence=++checkSequence.current,previous=pendingCheck.current;checkController.current=next;activeRun.current++;
    const current=()=>mounted.current&&sequence===checkSequence.current&&!next.signal.aborted;
    setChecking(true);setBusy('正在校验');setError('');setCheckLog([]);setRowMenu('');
    const task=(async()=>{
      if(previous)await previous.catch(()=>{});if(!current())return;
      const targets=await storage.sourceCheckTargets(items);if(!current())return;
      if(checkOptions.search&&targets.some(target=>!sourceCheckKeyword(target.source,checkWord).trim())){setError('部分书源未配置有效校验关键词，请输入备用关键词');return;}
      setBusy(`校验 0/${targets.length} · 同时 ${sourceCheckConcurrency(checkOptions)} 个`);
      const result=await checkSourceBatch(targets,checkWord.trim(),checkOptions,next.signal,{
        stage:(target,stage)=>{if(current())setCheckLog(old=>[...old,`${target.source.bookSourceName} · ${stage}`]);},
        result:async(target,written,message,finished)=>{if(written)await refresh();if(current()){setBusy(`校验 ${finished}/${targets.length} · 同时 ${sourceCheckConcurrency(checkOptions)} 个`);setCheckLog(old=>[...old,`${target.source.bookSourceName}：${written?message:'书源已变更或删除，未保存校验结果'}`]);}}
      });
      const saved=result.saved,skipped=items.length-targets.length+result.skipped;
      if(!current())return;await refresh();if(current())notify(`校验完成，已保存 ${saved} 个结果${skipped?`，跳过 ${skipped} 个已变更或删除的书源`:''}`);
    })();pendingCheck.current=task;
    try{await task;}catch(error){if(current()&&!(error instanceof Error&&error.name==='AbortError'))setError(safeSourceError(error));}
    finally{if(pendingCheck.current===task)pendingCheck.current=null;if(sequence===checkSequence.current&&mounted.current){checkController.current=null;setChecking(false);setBusy('');}}
  };
  const toggle = (key: string) => setSelected(old => { const next = new Set(old); next.has(key) ? next.delete(key) : next.add(key); return next; });
  const importSelected = () => run('正在导入', async () => {
    let importedCount=0;
    try{
      if(importSubscriptionBaseline&&importSaveSubscription){
        const next=await storage.importSubscribedRules({type:0,items:incoming||[]},importKeys,subscriptionKey(importSubscriptionBaseline),preserveState,importSubscriptionBaseline,overwrite);
        importedCount=next.find(row=>subscriptionKey(row)===subscriptionKey(importSubscriptionBaseline))!.count!;applySubscriptions(next);await refresh();
      }else if(importUrl&&importSaveSubscription){
        const result=await storage.importBookSourcesWithSubscription(incoming||[],importKeys,overwrite,preserveState,importUrl,importSubscriptionKey);
        importedCount=result.count;if(result.entries)applySubscriptions(result.entries);await refresh();
      }else{
        const changes=mergeSourceImport(sources,(incoming||[]).filter(s=>importKeys.has(s.bookSourceUrl)),overwrite,preserveState);
        importedCount=changes.length;await save(changes);
      }
    }catch(e){try{await syncSubscriptions();}catch{}throw e;}
    closeImport(); setToolsPanel(''); setJson(''); notify(`已导入 ${importedCount} 个书源`);
  });
  if (editor) return <SourceEditor toolbar={toolbar} source={editor} login={login} search={search} notify={notify} cancel={() => setEditor(null)} save={async source => {
    if (source.bookSourceUrl !== originalKey && sources.some(s => s.bookSourceUrl === source.bookSourceUrl)) throw new Error('此书源标识已存在，请使用其他标识');
    await storage.saveEditedSource(source, originalKey); setOriginalKey(source.bookSourceUrl); setEditor(source); await refresh();
  }} />;
  if (incoming) return <div className="source-import-preview">{toolbar && createPortal(<span className="source-manager-title">导入书源</span>,toolbar)}<div className="source-actions"><button className="outlined" disabled={!!busy} onClick={closeImport}>取消导入</button><button className="primary" disabled={!!busy || !importKeys.size} onClick={importSelected}>导入选中 {importKeys.size} 项</button><button disabled={!!busy} onClick={() => setImportKeys(new Set(incoming.map(s => s.bookSourceUrl)))}>全选</button><button disabled={!!busy} onClick={() => setImportKeys(new Set())}>全不选</button></div>
    <p>共 {incoming.length} 项，已有 {incoming.filter(s => sources.some(o => o.bookSourceUrl === s.bookSourceUrl)).length} 项。</p><label className="check-line"><input type="checkbox" disabled={!!busy} checked={overwrite} onChange={e => setOverwrite(e.target.checked)} />更新已有书源</label><label className="check-line"><input type="checkbox" disabled={!!busy} checked={preserveState} onChange={e => setPreserveState(e.target.checked)} />保留已有启用状态、分组和排序</label>{error && <p className="warning" role="alert">{error}</p>}
    {incoming.map((s, i) => <label className="source-import-item" key={s.bookSourceUrl + i}><input type="checkbox" disabled={!!busy} checked={importKeys.has(s.bookSourceUrl)} onChange={() => setImportKeys(old => { const next = new Set(old); next.has(s.bookSourceUrl) ? next.delete(s.bookSourceUrl) : next.add(s.bookSourceUrl); return next; })} /><span><strong>{s.bookSourceName}</strong><small>{sources.some(o => o.bookSourceUrl === s.bookSourceUrl) ? '已有' : '新增'} · {sourceGroups(s).join(' / ')}</small></span></label>)}
  </div>;
  if(subscriptionsPage)return <RuleSubscriptions entries={subscriptions} toolbar={toolbar} busy={busy} error={error} clearError={()=>setError('')} close={()=>{subscriptionRequest.current++;subscriptionAbort.current?.abort();subscriptionAbort.current=null;activeRun.current++;setBusy('');setError('');setSubscriptionsPage(false);}} saveEntry={async(baseline,draft)=>{setError('');try{const result=await storage.saveSourceSubscription(baseline,draft);applySubscriptions(result.entries);return {changed:result.changed};}catch(e){try{await syncSubscriptions();}catch{}throw e;}}} reorder={async(key,target,after,baselineOrder)=>{setError('');try{const result=await storage.reorderSourceSubscriptions(key,target,after,baselineOrder);applySubscriptions(result.entries);return {changed:result.changed};}catch(e){try{await syncSubscriptions();}catch{}throw e;}}} renumber={async baselineOrder=>{setError('');try{const result=await storage.renumberSourceSubscriptions(baselineOrder);applySubscriptions(result.entries);return result;}catch(e){try{await syncSubscriptions();}catch{}throw e;}}} remove={async(targets,query)=>{setError('');try{const result=await storage.deleteSourceSubscriptions(targets,query);applySubscriptions(result.entries);return result.deletedKeys;}catch(e){try{await syncSubscriptions();}catch{}throw e;}}} refresh={async()=>{await syncSubscriptions();}} imported={async next=>{setError('');applySubscriptions(next);await refresh();notify('规则已导入');}} update={item=>{const request=++subscriptionRequest.current;subscriptionAbort.current?.abort();const controller=new AbortController();subscriptionAbort.current=controller;void run('更新订阅',async()=>{const text=await readSubscriptionText(item,controller.signal);if(mounted.current&&request===subscriptionRequest.current&&!controller.signal.aborted)preview(text,item.url,item,true);},true);}}/>;
  return <div className="source-manager original-source-manager">
    {toolbar && createPortal(<><label className="source-toolbar-search"><input aria-label="搜索书源" placeholder="搜索书源" value={filter.query} onChange={e => configure({ ...filter, query: e.target.value })} /></label><button className="icon-button" aria-label="排序" onClick={() => setToolsPanel(toolsPanel === 'sort' ? '' : 'sort')}><LegadoIcon name="ic_sort" /></button><button className="icon-button" aria-label="分组" onClick={() => setToolsPanel(toolsPanel === 'group' ? '' : 'group')}><LegadoIcon name="ic_groups" /></button><button className="icon-button" aria-label="书源管理菜单" onClick={() => setToolsPanel(toolsPanel === 'menu' ? '' : 'menu')}><LegadoIcon name="ic_more_vert" /></button></>, toolbar)}
    {toolsPanel && <button className="source-panel-dismiss" aria-label="关闭书源菜单" onClick={() => { if (toolsPanel === 'import') setKeepSubscription(false); setToolsPanel(''); }} />}
    {toolsPanel === 'menu' && <div className="source-popup"><button onClick={() => { setToolsPanel(''); edit({ bookSourceName: '', bookSourceUrl: '', enabled: true, enabledExplore: true, bookSourceType: 0 }, ''); }}>新建书源</button><button onClick={() => { setToolsPanel(''); edit({ bookSourceName:'', bookSourceUrl:'', enabled:true, enabledExplore:true, bookSourceType:0, mainJs:'function search(key, page) {\n  return [];\n}\n\nfunction getChapters(book) {\n  return [];\n}\n\nfunction getContent(chapter, book, nextChapter) {\n  return "";\n}' }, ''); }}>新建 JS 书源</button><button disabled={!!busy} onClick={() => { setToolsPanel(''); run('读取书源', async () => { const files = await pickFiles(['json']); if (files[0]) preview(decodeText(files[0].bytes), '', undefined, false); }); }}>本地导入</button><button disabled={!!busy} onClick={() => setToolsPanel('import')}>网络导入</button><button disabled={!!busy} onClick={() => { setToolsPanel(''); setScan(true); }}>二维码导入</button><button disabled={!!busy} onClick={() => setToolsPanel('import')}>粘贴导入</button><button onClick={() => {stopCheck();setToolsPanel('');setError('');setSubscriptionsPage(true);}}>书源订阅</button><button onClick={() => setToolsPanel('groups')}>分组管理</button><button onClick={() => setToolsPanel('check')}>校验书源</button><button disabled={!!busy} onClick={() => { setToolsPanel(''); exportSources(sources); }}>导出全部</button><label><input type="checkbox" checked={!!filter.domainGroups} onChange={e => configure({...filter,domainGroups:e.target.checked})} />按域名分组显示</label><label><input type="checkbox" checked={!!filter.showCheckStatus} onChange={e => configure({...filter,showCheckStatus:e.target.checked})} />显示校验状态</label><label><input type="checkbox" checked={!!filter.showBookshelfCount} onChange={e => configure({...filter,showBookshelfCount:e.target.checked})} />显示书架数量</label><button onClick={()=>setToolsPanel('help')}>帮助</button></div>}
    {['sort', 'group'].includes(toolsPanel) && <div className="source-popup">{toolsPanel === 'sort' ? <><label><input type="checkbox" checked={filter.descending} onChange={e => configure({ ...filter, descending: e.target.checked })} />倒序排列</label>{[['customOrder', '手动排序'], ['weight', '智能排序'], ['bookSourceName', '名称'], ['bookSourceUrl', '地址'], ['lastUpdateTime', '更新时间'], ['respondTime', '响应耗时'], ['enabled', '启用状态']].map(([value, label]) => <button key={value} onClick={() => { configure({ ...filter, sort: value }); setToolsPanel(''); }}>{filter.sort === value ? '● ' : '○ '}{label}</button>)}</> : <><button onClick={() => setToolsPanel('groups')}>分组管理</button>{[['', '全部'], ['enabled', '已启用'], ['disabled', '已禁用'], ['login', '需要登录'], ['explore', '启用发现'], ['noExplore', '未启用发现'], ['ok', '校验通过'], ['failed', '校验失败']].map(([value, label]) => <button key={value} onClick={() => { configure({ ...filter, status: value, group: '' }); setToolsPanel(''); }}>{label}</button>)}{['$none', ...groups].map(g => <button key={g} onClick={() => { configure({ ...filter, group: g, status: '' }); setToolsPanel(''); }}>{g === '$none' ? '未分组' : g}</button>)}</>}</div>}
    {toolsPanel === 'import' && <div className="source-tool-dialog" role="dialog" aria-label="导入书源"><h3>导入书源</h3><form className="input-row" onSubmit={e => { e.preventDefault(); const saveSub = keepSubscription; run('获取书源', async () => preview((await fetchText({ url })).body, url, undefined, saveSub)); }}><input aria-label="书源链接" type="url" placeholder="书源 JSON 链接" required value={url} onChange={e => setUrl(e.target.value)} /><button className="primary" disabled={!!busy}>获取</button></form><label className="check-line"><input type="checkbox" checked={keepSubscription} onChange={e => setKeepSubscription(e.target.checked)} />保存为书源订阅</label><label className="field">书源 JSON<textarea aria-label="书源 JSON" value={json} onChange={e => setJson(e.target.value)} /></label><button className="outlined" disabled={!json.trim() || !!busy} onClick={() => run('解析书源', async () => preview(json, '', undefined, false))}>预览 JSON</button>
    <button className="text-button" onClick={() => { setKeepSubscription(false); setToolsPanel(''); }}>关闭</button></div>}
    {toolsPanel === 'groups' && <div className="source-tool-dialog" role="dialog" aria-label="分组管理"><h3>分组管理</h3><div className="input-row"><select aria-label="待管理分组" value={groupName} onChange={e => setGroupName(e.target.value)}><option value="">选择分组</option>{groups.map(g => <option key={g}>{g}</option>)}</select><input aria-label="新分组名称" placeholder="新分组名称" value={newGroup} onChange={e => setNewGroup(e.target.value)} /><button disabled={!groupName || !newGroup.trim() || !!busy} onClick={() => run('重命名分组', async () => { await save(sources.filter(s => sourceGroups(s).includes(groupName)).map(s => changeGroups(changeGroups(s, [groupName], true), [newGroup.trim()]))); setGroupName(''); })}>重命名</button><button disabled={!groupName || !!busy} onClick={() => run('移除分组', async () => { await save(sources.filter(s => sourceGroups(s).includes(groupName)).map(s => changeGroups(s, [groupName], true))); setGroupName(''); })}>移除分组</button></div><button className="text-button" onClick={() => setToolsPanel('')}>关闭</button></div>}
    <div className="source-selection original-select-bar"><label><input type="checkbox" aria-label="全选书源" checked={visible.length>0&&visible.every(source=>selected.has(source.bookSourceUrl))} onChange={e=>{const checked=e.target.checked;setSelected(old=>{const next=new Set(old);for(const source of visible){if(checked)next.add(source.bookSourceUrl);else next.delete(source.bookSourceUrl);}return next;});}}/>{visible.length>0&&visible.every(source=>selected.has(source.bookSourceUrl))?'取消':'全选'}（{chosen.length}/{visible.length}）</label><button className="select-stroke" onClick={()=>setSelected(old=>{const next=new Set(old);for(const source of visible){if(next.has(source.bookSourceUrl))next.delete(source.bookSourceUrl);else next.add(source.bookSourceUrl);}return next;})}>反选</button><button className="select-stroke" disabled={!!busy||!chosen.length} onClick={()=>setConfirmDelete(true)}>删除</button><button className="icon-button" aria-label="选中书源操作" onClick={()=>setToolsPanel(toolsPanel==='batch'?'':'batch')}><LegadoIcon name="ic_more_vert"/></button></div>
    {toolsPanel==='batch'&&<div className="source-popup source-batch-popup"><button disabled={!!busy||!chosen.length} onClick={()=>batch({enabled:true})}>启用所选</button><button disabled={!!busy||!chosen.length} onClick={()=>batch({enabled:false})}>禁用所选</button><button disabled={!chosen.length} onClick={()=>{setNewGroup('');setToolsPanel('addGroup');}}>添加分组</button><button disabled={!chosen.length} onClick={()=>{setNewGroup('');setToolsPanel('removeGroup');}}>移除分组</button><button disabled={!!busy||!chosen.length} onClick={()=>batch({enabledExplore:true})}>启用发现</button><button disabled={!!busy||!chosen.length} onClick={()=>batch({enabledExplore:false})}>禁用发现</button><button disabled={!!busy||!chosen.length} onClick={()=>{setToolsPanel('');run('排序',()=>save(moveSources(sources,chosenKeys,false)));}}>所选置顶</button><button disabled={!!busy||!chosen.length} onClick={()=>{setToolsPanel('');run('排序',()=>save(moveSources(sources,chosenKeys,true)));}}>所选置底</button><button disabled={!!busy||!chosen.length} onClick={()=>{setToolsPanel('');exportSources(chosen);}}>导出所选</button><button disabled={!!busy||!chosen.length} onClick={shareSources}>分享选中源</button><button disabled={!!busy||!chosen.length} onClick={()=>setToolsPanel('check')}>校验所选书源</button><button disabled={!!busy||!chosen.length} onClick={()=>{setSelected(old=>selectSourceInterval(visible.map(source=>source.bookSourceUrl),old));setToolsPanel('');}}>选中所选区间</button></div>}
    {scan && <QrScanner close={() => setScan(false)} scanned={text => { setScan(false); void run('获取书源', async () => { const value = text.trim(); const address = /^https?:\/\//i.test(value) ? value : ''; preview(address ? (await fetchText({ url: address })).body : value, address, undefined, false); }); }} />}
    {toolsPanel === 'help' && <SourceHelp topic="manager" close={() => setToolsPanel('')} />}
    {['addGroup','removeGroup'].includes(toolsPanel)&&<div className="dialog-overlay"><div className="material-dialog" role="dialog" aria-modal="true" aria-label={toolsPanel==='addGroup'?'添加分组':'移除分组'}><h3>{toolsPanel==='addGroup'?'添加分组':'移除分组'}</h3><input aria-label="批量分组" placeholder="分组，多个用逗号隔开" value={newGroup} onChange={e=>setNewGroup(e.target.value)}/><div className="source-group-choices">{groups.map(name=><button key={name} onClick={()=>setNewGroup(name)}>{name}</button>)}</div><footer><button onClick={()=>setToolsPanel('')}>取消</button><button disabled={!!busy||!newGroup.trim()} onClick={()=>run('保存分组',async()=>{await save(chosen.map(source=>changeGroups(source,sourceGroups({...source,bookSourceGroup:newGroup}),toolsPanel==='removeGroup')));setToolsPanel('');})}>确定</button></footer></div></div>}
    {confirmDelete && <div className="source-confirm" role="alert"><p>删除选中的 {chosen.length} 个书源？书籍和已缓存正文会保留。</p><button className="danger-button" disabled={!!busy} onClick={() => run('删除书源', async () => { await save([], chosen.map(s => s.bookSourceUrl)); setSelected(new Set()); setConfirmDelete(false); })}>确认删除书源</button><button onClick={() => setConfirmDelete(false)}>取消</button></div>}
    {toolsPanel === 'check' && <div className="source-tool-dialog source-check" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setToolsPanel('');}}} role="dialog" aria-label="校验书源"><h3>校验书源</h3>{error&&<p className="warning" role="alert">{error}</p>}<p className="subtle">{sourceCheckOptionLabels.filter(([key])=>checkOptions[key]).map(([,label])=>label).join('、')} · {checkOptions.timeoutSeconds} 秒 · 同时 {sourceCheckConcurrency(checkOptions)} 个{checkOptions.quickMode?' · 快速校验':''}</p><div className="input-row"><input aria-label="校验关键词" disabled={checking||!checkOptions.search} value={checkWord} onChange={e => setCheckWord(e.target.value)} placeholder="备用关键词（优先书源配置）" /><button className="outlined" disabled={!!busy || !visible.length || !checkOptionsReady} onClick={() => inspect(chosen.length ? chosen : visible)}>校验{chosen.length ? '选中' : '当前列表'}</button><button className="outlined" disabled={checking||!checkOptionsReady} onClick={()=>setToolsPanel('checkConfig')}>校验设置</button></div>{checking&&<button className="outlined" aria-label="停止校验" onClick={stopCheck}>停止校验</button>}{checkLog.length > 0 && <pre className="source-check-log" aria-label="校验日志">{checkLog.join('\n')}</pre>}<button className="text-button" onClick={() => setToolsPanel('')}>关闭</button></div>}
    {toolsPanel==='checkConfig'&&<SourceCheckConfig options={checkOptions} close={()=>setToolsPanel('check')} saved={(value,changed)=>{setCheckOptions(value);setToolsPanel('check');notify(changed?'校验设置已保存':'校验设置未改变');}}/>}
    {busy && <div className="source-progress" role="status"><RefreshCw size={16} />{busy}{checking&&toolsPanel!=='check'&&<button aria-label="停止校验" onClick={stopCheck}>停止</button>}</div>}{error && toolsPanel!=='check' && <p className="warning" role="alert">{error}</p>}
    <div className="source-list" ref={gestures.list} {...gestures.handlers}>{displayed.map((source,index) => <article className="managed-source" key={source.bookSourceUrl} data-source-key={source.bookSourceUrl} data-dragging={gestures.dragging===source.bookSourceUrl}>{filter.domainGroups&&(index===0||sourceHost(displayed[index-1])!==sourceHost(source))&&<h3 className="source-host-title">{sourceHost(source)}</h3>}<div className="managed-source-main"><span className="source-slide-zone" aria-hidden="true" /><input type="checkbox" aria-label={`选择 ${source.bookSourceName}`} checked={selected.has(source.bookSourceUrl)} onChange={() => toggle(source.bookSourceUrl)} /><button className="source-title" onClick={() => toggle(source.bookSourceUrl)}><strong>{source.bookSourceName}</strong>{filter.showBookshelfCount && books.some(b => b.sourceUrl === source.bookSourceUrl) && <small>书架：{books.filter(b => b.sourceUrl === source.bookSourceUrl).length} 本</small>}{sourceSupport(source) && <small className="warning">{sourceSupport(source)}</small>}{filter.showCheckStatus && source.checkResult && <small className={source.checkResult.status === 'ok' ? 'supported' : 'warning'}>{source.checkResult.message}</small>}</button>{source.mainJs&&<small className="source-js-badge">JS</small>}<label className="source-enable"><input aria-label={`启用 ${source.bookSourceName}`} type="checkbox" role="switch" checked={source.enabled !== false} disabled={!!busy} onChange={e => run('保存', () => save([{ ...source, enabled: e.target.checked }]))} /></label><button className="icon-button" aria-label={`编辑 ${source.bookSourceName}`} onClick={() => edit(source)}><LegadoIcon name="ic_edit" /></button><button className="icon-button" aria-label={`书源操作 ${source.bookSourceName}`} onClick={() => setRowMenu(rowMenu === source.bookSourceUrl ? '' : source.bookSourceUrl)}><LegadoIcon name="ic_more_vert" />{source.enabledExplore !== false && source.exploreUrl && <span className="source-explore-dot" />}</button></div>
      {rowMenu === source.bookSourceUrl && <><button className="source-panel-dismiss" aria-label="关闭书源操作" onClick={() => setRowMenu('')} /><div className="source-row-actions"><button onClick={() => edit(source)}>编辑</button><button onClick={() => { stopCheck();setRowMenu(''); login(source); }}>登录 / 设置</button><button onClick={() => { stopCheck();setRowMenu(''); search(source); }}>搜索</button><button disabled={!!busy} onClick={() => inspect([source])}>校验</button><button onClick={() => edit({ ...source, bookSourceName: source.bookSourceName + ' 副本', bookSourceUrl: source.bookSourceUrl + '#copy-' + Date.now() }, '')}>复制</button><button disabled={!!busy} onClick={() => exportSources([source])}>导出</button><button onClick={() => { setSelected(new Set([source.bookSourceUrl])); setConfirmDelete(true); }}>删除</button>{source.bookSourceComment && <p>{source.bookSourceComment}</p>}</div></>}
    </article>)}</div>{!visible.length && <p className="subtle">没有符合条件的书源。</p>}
  </div>;
}
