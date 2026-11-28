import {useRef,useState} from 'react';
import {Pencil,Trash2} from 'lucide-react';
import type {Feed} from './model';
import {feedGroups} from './rss-management';
import {changeFeedGroup} from './storage';
import {IconButton,Modal} from './ui';

export function RssGroupManager({feeds,changed,close}:{feeds:Feed[];changed:(ids:string[])=>Promise<void>;close:()=>void}){
  const [pending,setPending]=useState<{group:string;remove:boolean}|null>(null),[name,setName]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState('');
  const saving=useRef(false),groups=feedGroups(feeds);
  const members=pending?feeds.filter(feed=>feed.groups?.includes(pending.group)):[];
  function ask(group:string,remove:boolean){setPending({group,remove});setName(group);setError('');}
  function cancel(){if(!saving.current){setPending(null);setError('');}}
  async function apply(){
    if(!pending||saving.current)return;
    saving.current=true;setBusy(true);setError('');
    try{
      const {changedIds,unchanged}=await changeFeedGroup(pending.group,pending.remove?null:name);
      setPending(null);setResult(changedIds.length||unchanged?`${pending.remove?'移除分组':'重命名分组'}：已更新 ${changedIds.length} 项，未变 ${unchanged} 项`:'该分组已无订阅源，无需修改');
      try{await changed(changedIds);}catch{setError('操作已保存，列表刷新失败，请重新打开管理页。');}
    }catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{saving.current=false;setBusy(false);}
  }
  return <>
    <Modal title="订阅分组管理" wide close={()=>{if(!saving.current)close();}} bodyClassName="rss-group-manager">
      <p className="subtle">管理所有订阅源的分组，包含已停用的源。移除分组会保留订阅源及文章收藏、阅读历史。</p>
      {result&&<p role="status">{result}</p>}{error&&!pending&&<p role="alert">{error}</p>}
      {!groups.length&&<p className="legado-empty">没有订阅分组</p>}
      {groups.map(group=><div className="rss-group-row" key={group}>
        <div className="rss-source-description"><strong>{group}</strong><small>{feeds.filter(feed=>feed.groups?.includes(group)).length} 个订阅源</small></div>
        <IconButton label={'重命名分组 '+group} disabled={busy} onClick={()=>ask(group,false)}><Pencil/></IconButton>
        <IconButton label={'移除分组 '+group} disabled={busy} onClick={()=>ask(group,true)}><Trash2/></IconButton>
      </div>)}
    </Modal>
    {pending&&<Modal title={pending.remove?'移除订阅分组':'重命名订阅分组'} page={false} centered close={cancel} bodyClassName="rss-group-confirm">
      <p>分组「{pending.group}」当前有 {members.length} 个订阅源，其中 {members.filter(feed=>feed.enabled===false).length} 个已停用。</p>
      <p className="subtle">将应用于确认时属于该分组的所有订阅源。</p>
      {pending.remove?<p>只移除这个分组，保留订阅源、其他分组、文章收藏和阅读历史。</p>:<>
        <label className="field">新分组名称<input aria-label="新订阅分组名称" value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label>
        {name.trim()!==pending.group&&groups.includes(name.trim())&&<p role="note">已存在「{name.trim()}」，确认后合并到该组，已有成员不重复添加。</p>}
      </>}
      {error&&<p role="alert">{error}</p>}
      <div className="favorite-controls"><button disabled={busy} onClick={cancel}>取消</button><button className={pending.remove?'danger-button':'primary'} disabled={busy||(!pending.remove&&!name.trim())} onClick={()=>void apply()}>{pending.remove?'确认移除分组':'确认重命名'}</button></div>
    </Modal>}
  </>;
}
