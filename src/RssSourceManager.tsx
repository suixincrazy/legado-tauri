import {useRef,useState} from 'react';
import {ChevronsUp,ChevronsDown,Pencil,Rss,Search,Trash2} from 'lucide-react';
import type {Feed} from './model';
import {Modal,IconButton} from './ui';
import {saveFeedSettings,remove,moveFeedSources} from './storage';
import {parseFeedGroups,visibleFeeds,sortFeeds,inFeedScope} from './rss-management';
import {rssSourceSupport} from './rule-subscription-import';
import {RssBatchManager} from './RssBatchManager';
import {RssGroupManager} from './RssGroupManager';
import {RssSourceImport} from './RssSourceImport';
import './rss-management.css';
import {hasRssSearch} from './rss-remote-search';

export function RssSourceList({feeds,group,groups,choose,open,search,busy}:{feeds:Feed[];group:string;groups:string[];choose:(group:string)=>void;open:(url:string)=>void;search?:(url:string)=>void;busy:boolean}){
  const rows=visibleFeeds(feeds,group);
  return <>
    <div className="rss-source-filter"><label>订阅分组 <select aria-label="订阅分组" value={group} onChange={e=>choose(e.target.value)}><option value="all">全部</option><option value="ungrouped">未分组</option>{groups.map(name=><option key={name} value={'group:'+name}>{['全部','未分组'].includes(name)?'分组：'+name:name}</option>)}</select></label></div>
    {rows.map(feed=><div className="source-row" key={feed.id}><button disabled={busy} onClick={()=>open(feed.url)}><Rss/><span><strong>{feed.name}</strong><small>{feed.url}</small>{rssSourceSupport(feed)&&<small>{rssSourceSupport(feed)}</small>}</span></button>{search&&hasRssSearch(feed)&&<IconButton label={'搜索订阅文章 '+feed.name} disabled={busy} onClick={()=>search(feed.url)}><Search/></IconButton>}</div>)}
    {!rows.length&&<div className="legado-empty">{feeds.length?'当前分组没有启用的订阅源，可在订阅源管理中调整':'没有订阅源'}</div>}
  </>;
}
export function RssSourceManager({feeds,changed,close,notify}:{feeds:Feed[];changed:(ids:string[])=>Promise<void>;close:()=>void;notify:(text:string)=>void}){
  const [batch,setBatch]=useState(false),[groupManager,setGroupManager]=useState(false);
  const [importing,setImporting]=useState(false);
  const [query,setQuery]=useState('');
  const rows=sortFeeds(feeds).filter(feed=>inFeedScope(feed,'all',query));
  const [edit,setEdit]=useState<{id:string;name:string;groups:string}|null>(null),[deleting,setDeleting]=useState<Feed|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const writing=useRef(false);
  async function change(id:string,work:()=>Promise<unknown>,done:()=>void){
    if(writing.current)return;writing.current=true;setBusy(true);setError('');
    try{await work();await changed([id]);done();}catch(error){setError(error instanceof Error?error.message:String(error));}
    finally{writing.current=false;setBusy(false);}
  }
  async function move(id:string,position:'top'|'bottom'){
    if(writing.current)return;writing.current=true;setBusy(true);setError('');
    try{
      const {changedIds,skipped}=await moveFeedSources([id],'all',position,query);
      notify(skipped?'订阅源已移除或不再匹配搜索':changedIds.length?`已${position==='top'?'置顶':'置底'}订阅源`:'顺序未变');
      try{await changed(changedIds);}catch{setError('顺序已保存，列表刷新失败，请重新打开管理页。');}
    }catch(error){setError(error instanceof Error?error.message:String(error));}
    finally{writing.current=false;setBusy(false);}
  }
  return <>
    <Modal title="订阅源管理" close={()=>{if(!writing.current)close();}} wide bodyClassName="rss-source-manager" actions={<><button disabled={busy} onClick={()=>setGroupManager(true)}>分组管理</button><button disabled={busy} onClick={()=>setBatch(true)}>批量管理</button></>}>
      {error&&!edit&&!deleting&&<p role="alert">{error}</p>}
      <button disabled={busy} onClick={()=>setImporting(true)}>导入订阅源</button>
      <div className="rss-source-search"><input type="search" aria-label="搜索订阅源" placeholder="搜索名称、地址或分组" value={query} disabled={busy} onChange={e=>setQuery(e.target.value)}/><button disabled={!query||busy} onClick={()=>setQuery('')}>清除搜索</button></div>
      <p className="subtle">当前 {rows.length} / {feeds.length} 项</p>
      {!rows.length?<div className="legado-empty">{feeds.length?'没有匹配的订阅源':'没有订阅源'}</div>:rows.map(feed=><div className="rss-managed-source" key={feed.id}>
        <div className="rss-source-description"><strong>{feed.name}</strong><small>{feed.url}</small><small>{feed.groups?.join(' · ')||'未分组'}</small>{rssSourceSupport(feed)&&<small>{rssSourceSupport(feed)}</small>}</div>
        <div className="rss-source-actions"><label><input type="checkbox" aria-label={'启用订阅 '+feed.name} checked={feed.enabled!==false} disabled={busy} onChange={e=>{const enabled=e.target.checked;void change(feed.id,()=>saveFeedSettings(feed.id,{enabled}),()=>notify(enabled?'已启用订阅':'已停用订阅'));}}/>主页启用</label>
          <IconButton label={'置顶订阅 '+feed.name+' '+feed.url} disabled={busy} onClick={()=>void move(feed.id,'top')}><ChevronsUp/></IconButton>
          <IconButton label={'置底订阅 '+feed.name+' '+feed.url} disabled={busy} onClick={()=>void move(feed.id,'bottom')}><ChevronsDown/></IconButton>
          <IconButton label={'编辑订阅 '+feed.name} disabled={busy} onClick={()=>{setError('');setEdit({id:feed.id,name:feed.name||feed.url,groups:feed.groups?.join('\n')||''});}}><Pencil/></IconButton>
          <IconButton label={'删除订阅 '+feed.name} disabled={busy} onClick={()=>{setError('');setDeleting(feed);}}><Trash2/></IconButton>
        </div>
      </div>)}
    </Modal>
    {batch&&<RssBatchManager feeds={feeds} changed={changed} close={()=>setBatch(false)} initialQuery={query}/>}
    {groupManager&&<RssGroupManager feeds={feeds} changed={changed} close={()=>setGroupManager(false)}/>}
    {importing&&<RssSourceImport feeds={feeds} changed={changed} close={()=>setImporting(false)}/>}
    {edit&&<Modal title="编辑订阅源" page={false} centered close={()=>{if(!writing.current)setEdit(null);}} bodyClassName="rss-source-editor"><form onSubmit={e=>{e.preventDefault();void change(edit.id,()=>saveFeedSettings(edit.id,{name:edit.name,groups:parseFeedGroups(edit.groups)}),()=>{setEdit(null);notify('订阅源已保存');});}}>
      <label className="field">名称<input aria-label="订阅名称" value={edit.name} disabled={busy} onChange={e=>setEdit({...edit,name:e.target.value})}/></label>
      <label className="field">分组（每行一个）<textarea aria-label="订阅源分组" rows={4} value={edit.groups} disabled={busy} onChange={e=>setEdit({...edit,groups:e.target.value})}/></label>
      <p className="subtle">留空表示未分组。</p>{error&&<p role="alert">{error}</p>}
      <div className="favorite-controls"><button type="button" disabled={busy} onClick={()=>setEdit(null)}>取消</button><button className="primary" disabled={busy}>保存</button></div>
    </form></Modal>}
    {deleting&&<Modal title="删除订阅源" page={false} centered close={()=>{if(!writing.current)setDeleting(null);}}><p>删除「{deleting.name}」？已保存的文章收藏和阅读历史会保留。</p>{error&&<p role="alert">{error}</p>}<div className="favorite-controls"><button disabled={busy} onClick={()=>setDeleting(null)}>保留</button><button className="danger-button" disabled={busy} onClick={()=>void change(deleting.id,()=>remove('feeds',deleting.id),()=>{setDeleting(null);notify('已删除订阅源');})}>确认删除</button></div></Modal>}
  </>;
}
