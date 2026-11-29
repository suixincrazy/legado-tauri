import {useEffect,useMemo,useRef,useState} from 'react';
import {Pencil,Trash2} from 'lucide-react';
import type {Feed} from './model';
import {feedGroups} from './rss-management';
import {addUngroupedFeedGroup,changeFeedGroup,removeFeedGroups} from './storage';
import {IconButton,Modal} from './ui';

export function RssGroupManager({feeds,changed,close}:{feeds:Feed[];changed:(ids:string[])=>Promise<void>;close:()=>void}){
  const [pending,setPending]=useState<{groups:string[];remove:boolean;batch?:boolean;create?:boolean}|null>(null),[name,setName]=useState('');
  const [selected,setSelected]=useState<Set<string>>(()=>new Set());
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState('');
  const saving=useRef(false),groups=useMemo(()=>feedGroups(feeds),[feeds]);
  const picked=groups.filter(group=>selected.has(group));
  const members=pending?feeds.filter(feed=>pending.create?!feed.groups?.length:feed.groups?.some(group=>pending.groups.includes(group))):[];
  useEffect(()=>{setSelected(old=>[...old].every(group=>groups.includes(group))?old:new Set([...old].filter(group=>groups.includes(group))));},[groups]);
  function ask(group:string,remove:boolean){setPending({groups:[group],remove});setName(group);setError('');}
  function askSelected(){if(picked.length){setPending({groups:picked,remove:true,batch:true});setError('');}}
  function askAdd(){setPending({groups:[],remove:false,create:true});setName('');setError('');}
  function cancel(){if(!saving.current){setPending(null);setError('');}}
  async function apply(){
    if(!pending||saving.current)return;
    saving.current=true;setBusy(true);setError('');
    try{
      let changedIds:string[];
      if(pending.create){
        const result=await addUngroupedFeedGroup(name);changedIds=result.changedIds;
        setResult(changedIds.length?`已将 ${changedIds.length} 个未分组订阅源添加到「${name.trim()}」`:'当前没有未分组订阅源，无需修改');
      }else if(pending.batch){
        const result=await removeFeedGroups(pending.groups);changedIds=result.changedIds;
        setSelected(new Set());setResult(`已移除 ${result.removedGroups.length} 个分组，更新 ${changedIds.length} 个订阅源，跳过 ${result.missingGroups.length} 个无成员分组`);
      }else{
        const result=await changeFeedGroup(pending.groups[0],pending.remove?null:name);changedIds=result.changedIds;
        setResult(changedIds.length||result.unchanged?`${pending.remove?'移除分组':'重命名分组'}：已更新 ${changedIds.length} 项，未变 ${result.unchanged} 项`:'该分组已无订阅源，无需修改');
      }
      setPending(null);
      try{await changed(changedIds);}catch{setError('操作已保存，列表刷新失败，请重新打开管理页。');}
    }catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{saving.current=false;setBusy(false);}
  }
  return <>
    <Modal title="订阅分组管理" wide close={()=>{if(!saving.current)close();}} bodyClassName="rss-group-manager" actions={<button disabled={busy} onClick={askAdd}>添加分组</button>}>
      <p className="subtle">管理所有订阅源的分组，包含已停用的源。移除分组会保留订阅源及文章收藏、阅读历史。</p>
      <div className="rss-batch-buttons"><strong>已选 {picked.length} / {groups.length} 个分组</strong><button disabled={!groups.length||busy} onClick={()=>setSelected(new Set(groups))}>全选分组</button><button disabled={!picked.length||busy} onClick={()=>setSelected(new Set())}>清除选择</button><button className="danger-button" disabled={!picked.length||busy} onClick={askSelected}>移除所选分组</button></div>
      {result&&<p role="status">{result}</p>}{error&&!pending&&<p role="alert">{error}</p>}
      {!groups.length&&<p className="legado-empty">没有订阅分组</p>}
      {groups.map(group=><div className="rss-group-row" key={group}>
        <label className="rss-group-selection"><input type="checkbox" aria-label={'选择分组 '+group} checked={selected.has(group)} disabled={busy} onChange={()=>setSelected(old=>{const next=new Set(old);if(next.has(group))next.delete(group);else next.add(group);return next;})}/><span className="rss-source-description"><strong>{group}</strong><small>{feeds.filter(feed=>feed.groups?.includes(group)).length} 个订阅源</small></span></label>
        <IconButton label={'重命名分组 '+group} disabled={busy} onClick={()=>ask(group,false)}><Pencil/></IconButton>
        <IconButton label={'移除分组 '+group} disabled={busy} onClick={()=>ask(group,true)}><Trash2/></IconButton>
      </div>)}
    </Modal>
    {pending&&<Modal title={pending.create?'添加订阅分组':pending.batch?'移除所选分组':pending.remove?'移除订阅分组':'重命名订阅分组'} page={false} centered close={cancel} bodyClassName="rss-group-confirm">
      {pending.create?<p>当前有 {members.length} 个未分组订阅源，其中 {members.filter(feed=>feed.enabled===false).length} 个已停用。</p>:pending.batch?<><p>移除选中的 {pending.groups.length} 个分组？</p><ul>{pending.groups.map(group=><li key={group}>{group}</li>)}</ul><p>当前共涉及 {members.length} 个订阅源（重叠成员只计一次），其中 {members.filter(feed=>feed.enabled===false).length} 个已停用。</p></>:<p>分组「{pending.groups[0]}」当前有 {members.length} 个订阅源，其中 {members.filter(feed=>feed.enabled===false).length} 个已停用。</p>}
      <p className="subtle">{pending.create?'将确认时所有未分组订阅源加入这个分组，包括新加入的未分组源；已有分组的源保持不变。没有未分组源时不作修改。':pending.batch?'将应用于确认时属于这些分组的所有订阅源，包括新加入的成员；已无成员的组将跳过。':'将应用于确认时属于该分组的所有订阅源。'}</p>
      {pending.remove?<p>只移除{pending.batch?'这些':'这个'}分组，保留订阅源、其他分组、文章收藏和阅读历史。</p>:<>
        <label className="field">新分组名称<input aria-label="新订阅分组名称" value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label>
        {name.trim()!==pending.groups[0]&&groups.includes(name.trim())&&<p role="note">{pending.create?`已存在「${name.trim()}」，未分组源将加入该组，已有成员保持不变。`:`已存在「${name.trim()}」，确认后合并到该组，已有成员不重复添加。`}</p>}
        {pending.create&&<p>保留订阅源、顺序、文章收藏和阅读历史。</p>}
      </>}
      {error&&<p role="alert">{error}</p>}
      <div className="favorite-controls"><button disabled={busy} onClick={cancel}>取消</button><button className={pending.remove?'danger-button':'primary'} disabled={busy||(!pending.remove&&!name.trim())} onClick={()=>void apply()}>{pending.create?'确认添加分组':pending.batch?'确认移除所选分组':pending.remove?'确认移除分组':'确认重命名'}</button></div>
    </Modal>}
  </>;
}
