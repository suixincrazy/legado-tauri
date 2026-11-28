import {useEffect,useMemo,useRef,useState} from 'react';
import type {Feed} from './model';
import {feedGroups,inFeedScope,sortFeeds,type FeedScope} from './rss-management';
import {applyFeedBatch,deleteFeedSources,moveFeedSources,selectedFeedSources} from './storage';
import {feedExport} from './rss-transfer';
import {saveFile} from './files';
import {shareFile} from './sharing';
import {Modal} from './ui';

const actions={enable:'批量启用',disable:'批量停用',addGroup:'添加分组',removeGroup:'移除分组',top:'置顶所选',bottom:'置底所选',delete:'删除所选'} as const;
const scopes={all:'全部',enabled:'已启用',disabled:'已停用',ungrouped:'未分组'} as const;
type Operation=keyof typeof actions;

export function RssBatchManager({feeds,changed,close,initialQuery=''}:{feeds:Feed[];changed:(ids:string[])=>Promise<void>;close:()=>void;initialQuery?:string}){
  const [scope,setScope]=useState<FeedScope>('all'),[selected,setSelected]=useState<Set<string>>(()=>new Set());
  const [query,setQuery]=useState(initialQuery);
  const [pending,setPending]=useState<{op:Operation;ids:string[];scope:FeedScope;query:string;groups:string[]}|null>(null);
  const [group,setGroup]=useState(''),[result,setResult]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const saving=useRef(false);
  const rows=useMemo(()=>sortFeeds(feeds).filter(f=>inFeedScope(f,scope,query)),[feeds,scope,query]);
  const groups=feedGroups(feeds),picked=rows.filter(f=>selected.has(f.id));
  if(scope.startsWith('group:')&&!groups.includes(scope.slice(6)))groups.push(scope.slice(6));
  useEffect(()=>{
    const visible=new Set(rows.map(f=>f.id));
    setSelected(old=>[...old].every(id=>visible.has(id))?old:new Set([...old].filter(id=>visible.has(id))));
  },[rows]);
  function selectInterval(){
    const positions=rows.flatMap((feed,index)=>selected.has(feed.id)?[index]:[]);
    if(!positions.length)return;
    setSelected(new Set(rows.slice(positions[0],positions[positions.length-1]+1).map(feed=>feed.id)));
  }
  function ask(op:Operation){
    if(!picked.length)return;
    const existing=feedGroups(picked);
    setPending({op,ids:picked.map(f=>f.id),scope,query,groups:existing});setGroup(op==='removeGroup'?existing[0]||'':'');setError('');
  }
  function search(value:string){setQuery(value);setSelected(new Set());setResult('');setError('');}
  function cancel(){if(!saving.current){setPending(null);setError('');}}
  async function transfer(share:boolean){
    if(!picked.length||saving.current)return;
    const ids=picked.map(feed=>feed.id),originalScope=scope,originalQuery=query;
    saving.current=true;setBusy(true);setError('');setResult('');
    try{
      const {feeds:current,skipped}=await selectedFeedSources(ids,originalScope,originalQuery);
      if(!current.length)throw new Error('所选订阅源已移除或移出当前范围，请重新选择');
      const file=feedExport(current),completed=share?await shareFile(file,'分享订阅源'):await saveFile(file.name,file.text);
      setResult(`${completed?(share?'已打开分享面板':'已导出'):(share?'已取消分享':'已取消导出')}：${current.length} 项，跳过 ${skipped} 项`);
    }catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{saving.current=false;setBusy(false);}
  }
  async function apply(){
    if(!pending||saving.current)return;
    const {op,ids,scope:originalScope,query:originalQuery}=pending;
    saving.current=true;setBusy(true);setError('');
    try{
      const ordering=op==='top'||op==='bottom';
      const outcome=await (op==='delete'?deleteFeedSources(ids,originalScope,originalQuery):ordering?moveFeedSources(ids,originalScope,op,originalQuery):applyFeedBatch(ids,originalScope,op==='addGroup'||op==='removeGroup'?{type:op,group}:{type:op},originalQuery));
      const {changedIds,skipped}=outcome;
      setPending(null);setSelected(new Set());setResult(op==='delete'?`已删除 ${changedIds.length} 项，跳过 ${skipped} 项`:`${actions[op]}：已${ordering?'移动':'更新'} ${changedIds.length} 项，未变 ${'unchanged' in outcome?outcome.unchanged:0} 项，跳过 ${skipped} 项`);
      try{await changed(changedIds);}catch{setError('操作已保存，列表刷新失败，请重新打开管理页。');}
    }catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{saving.current=false;setBusy(false);}
  }
  return <>
    <Modal title="批量管理订阅源" close={()=>{if(!saving.current)close();}} wide bodyClassName="rss-batch-manager">
      <div className="rss-batch-controls">
        <div className="rss-source-search"><input type="search" aria-label="搜索订阅源" placeholder="搜索名称、地址或分组" value={query} disabled={busy} onChange={e=>search(e.target.value)}/><button disabled={!query||busy} onClick={()=>search('')}>清除搜索</button></div>
        <label className="rss-batch-scope">筛选范围 <select aria-label="管理筛选范围" value={scope} disabled={busy} onChange={e=>{setScope(e.target.value as FeedScope);setSelected(new Set());setResult('');setError('');}}>
          {Object.entries(scopes).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          {groups.map(name=><option key={'group:'+name} value={'group:'+name}>分组：{name}</option>)}
        </select></label>
        <div className="rss-batch-buttons"><strong>已选 {picked.length} / {rows.length}</strong>
          <button disabled={!rows.length||busy} onClick={()=>setSelected(new Set(rows.map(f=>f.id)))}>全选当前列表</button>
          <button disabled={!rows.length||busy} onClick={()=>setSelected(new Set(rows.filter(f=>!selected.has(f.id)).map(f=>f.id)))}>反选</button>
          <button disabled={!picked.length||busy} onClick={selectInterval} title="补选当前列表中首尾已选项之间的订阅源">选中所选区间</button>
          <button disabled={!picked.length||busy} onClick={()=>setSelected(new Set())}>清除选择</button>
        </div>
        <div className="rss-batch-buttons">{(Object.keys(actions) as Operation[]).map(op=><button key={op} className={op==='delete'?'danger-button':undefined} disabled={!picked.length||busy||(op==='removeGroup'&&!picked.some(f=>f.groups?.length))} onClick={()=>ask(op)}>{actions[op]}</button>)}</div>
        <div className="rss-batch-buttons"><button disabled={!picked.length||busy} onClick={()=>void transfer(false)}>导出所选</button><button disabled={!picked.length||busy} onClick={()=>void transfer(true)}>分享选中源</button></div>
      </div>
      {result&&<p role="status">{result}</p>}{error&&!pending&&<p role="alert">{error}</p>}
      {!rows.length&&<p className="subtle">{query.trim()?'当前范围没有匹配的订阅源':'当前范围没有订阅源'}</p>}
      {rows.map(feed=><label className="rss-batch-row" key={feed.id}><input type="checkbox" aria-label={'选择 '+feed.name+' '+feed.url} checked={selected.has(feed.id)} disabled={busy} onChange={()=>setSelected(old=>{const next=new Set(old);if(next.has(feed.id))next.delete(feed.id);else next.add(feed.id);return next;})}/>
        <span className="rss-source-description"><strong>{feed.name}</strong><small>{feed.url}</small><small>{feed.enabled===false?'已停用':'已启用'} · {feed.groups?.join(' · ')||'未分组'}</small></span>
      </label>)}
    </Modal>
    {pending&&<Modal title={actions[pending.op]} page={false} centered close={cancel} bodyClassName="rss-batch-confirm">
      <p>对选中的 {pending.ids.length} 个订阅源执行「{actions[pending.op]}」？</p>
      {pending.op==='delete'&&<><p>筛选范围：{pending.scope.startsWith('group:')?'分组：'+pending.scope.slice(6):scopes[pending.scope as keyof typeof scopes]}。已删除或移出原范围的源将跳过。</p><p>只删除所选订阅源，已保存的文章收藏和阅读历史会保留。删除后可从备份恢复。</p></>}
      {pending.query.trim()&&<p>搜索：{pending.query.trim()}。确认时跳过已不匹配的源。</p>}
      {(pending.op==='top'||pending.op==='bottom')&&<p>将所选源整体移到全部订阅源的{pending.op==='top'?'最前':'最后'}，保留所选源和其他源各自的相对顺序。筛选只限定选择范围。</p>}
      {pending.op==='addGroup'&&<label className="field">分组名称<input aria-label="要添加的分组" list="rss-batch-known-groups" value={group} disabled={busy} onChange={e=>setGroup(e.target.value)}/><datalist id="rss-batch-known-groups">{groups.map(g=><option key={g} value={g}/>)}</datalist></label>}
      {pending.op==='removeGroup'&&<label className="field">移除哪个分组<select aria-label="要移除的分组" value={group} disabled={busy} onChange={e=>setGroup(e.target.value)}>{pending.groups.map(g=><option key={g}>{g}</option>)}</select></label>}
      {error&&<p role="alert">{error}</p>}
      <div className="favorite-controls"><button disabled={busy} onClick={cancel}>取消</button><button className={pending.op==='delete'?'danger-button':'primary'} disabled={busy||((pending.op==='addGroup'||pending.op==='removeGroup')&&!group.trim())} onClick={()=>void apply()}>确认{actions[pending.op]}</button></div>
    </Modal>}
  </>;
}
