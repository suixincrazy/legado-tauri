import {useRef,useState} from 'react';
import type {Feed} from './model';
import {Modal} from './ui';
import {saveFeedSource} from './storage';
import {rssSourceSupport} from './rule-subscription-import';
import {rssSourceDraft,rssEditorFields,rssEditorChanges,type RssSourceDraft} from './rss-source-editor';
import {rssArticleStyles,type RssArticleStyle} from './rss-presentation';

export function RssSourceEditor({feed,changed,close,notify}:{feed:Feed|null;changed:(ids:string[])=>Promise<void>;close:()=>void;notify:(text:string)=>void}){
  const [baseline]=useState(()=>rssSourceDraft(feed)),[draft,setDraft]=useState<RssSourceDraft>(baseline),[section,setSection]=useState('基本');
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false),[discard,setDiscard]=useState(false);
  const writing=useRef(false),dirty=JSON.stringify(draft)!==JSON.stringify(baseline);
  const leave=()=>{if(writing.current)return;if(dirty)setDiscard(true);else close();};
  async function persist(confirmed=false){
    if(writing.current)return;
    setError('');
    try{const {native}=rssEditorChanges(feed,draft);if(feed&&native.url!==undefined&&native.url!==feed.url&&!confirmed){setConfirm(true);return;}}
    catch(error){setError((error as Error).message);return;}
    writing.current=true;setBusy(true);
    try{
      const result=await saveFeedSource(feed,draft,confirmed);setConfirm(false);
      try{await changed(result.changedIds);notify(result.changedIds.length?'订阅源已保存':'订阅源未变');}
      catch{notify('订阅源已保存，列表刷新失败，请重新打开管理页。');}
      close();
    }catch(error){setConfirm(false);setError((error as Error).message);}
    finally{writing.current=false;setBusy(false);}
  }
  const support=feed?rssSourceSupport({...feed,enabled:true}):'';
  const invalidTypes=rssEditorFields.filter(([key])=>feed?.legacy?.[key]!=null&&typeof feed.legacy[key]!=='string');
  return <>
    <Modal title={feed?'编辑订阅源':'新建订阅源'} close={leave} wide bodyClassName="rss-source-editor" actions={<button className="rss-editor-save" disabled={busy} onClick={()=>void persist()}>保存</button>}>
      <nav className="rss-editor-tabs" aria-label="订阅编辑栏目">{['基本','请求','列表','正文','登录'].map(name=><button key={name} aria-pressed={section===name} disabled={busy} onClick={()=>setSection(name)}>{name}</button>)}</nav>
      {error&&<p role="alert">{error}</p>}
      <form onSubmit={e=>{e.preventDefault();void persist();}}>
        {section==='基本'?<>
          <label className="field">名称<input aria-label="订阅名称" maxLength={512} value={draft.name} disabled={busy} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
          <label className="field">地址<textarea aria-label="订阅源地址" rows={2} spellCheck={false} value={draft.url} disabled={busy} onChange={e=>setDraft({...draft,url:e.target.value})}/></label>
          <label className="rss-editor-enabled"><input type="checkbox" aria-label="订阅源启用" checked={draft.enabled} disabled={busy} onChange={e=>setDraft({...draft,enabled:e.target.checked})}/>主页启用</label>
          <label className="field">文章布局<select aria-label="文章布局" value={draft.articleStyle} disabled={busy} onChange={e=>setDraft({...draft,articleStyle:Number(e.target.value) as RssArticleStyle})}>{rssArticleStyles.map((name,index)=><option key={name} value={index}>{name}</option>)}</select></label>
          <label className="field">分组（每行一个）<textarea aria-label="订阅源分组" rows={3} value={draft.groups} disabled={busy} onChange={e=>setDraft({...draft,groups:e.target.value})}/></label><p className="subtle">分组留空表示未分组。</p>
        </>:<>
          <p className="subtle">{section==='请求'?'分类使用“名称::地址”，多个分类用 && 或换行分隔；搜索地址可使用 {{key}} 和 {{page}}。请求头支持 JSON 或 @js: 脚本。':section==='列表'?'标准 RSS/Atom 可留空；自定义列表需同时填写文章列表、标题和链接规则。下一页可填 PAGE。':section==='登录'?'保存后在管理页选择登录。网页登录和 Cookie 请求请使用 Android 或 iOS 安装版；登录检查在列表和正文响应后运行。':'正文规则留空时显示摘要；正文下一页需要正文规则。'}</p>
          {section==='登录'&&<label className="rss-editor-enabled"><input type="checkbox" aria-label="启用订阅 Cookie" checked={draft.enabledCookieJar} disabled={busy} onChange={e=>setDraft({...draft,enabledCookieJar:e.target.checked})}/>保存和使用本订阅的 Cookie</label>}
          {rssEditorFields.filter(([, ,tab])=>tab===section).map(([key,label])=><label className="field" key={key}>{label}<textarea aria-label={label} rows={3} spellCheck={false} value={draft.rules[key]} disabled={busy} onChange={e=>setDraft({...draft,rules:{...draft.rules,[key]:e.target.value}})}/>{key==='jsLib'&&<small>填写 JavaScript，或名称到脚本/绝对 HTTP(S) 地址的 JSON 对象；最多 16 项。规则运行前按对象键顺序执行，下载不附加源请求头，每次运行重新加载。</small>}{invalidTypes.some(([name])=>name===key)&&<small>原配置不是文本，未修改时原样保留。</small>}</label>)}
        </>}
        {support&&<p className="subtle">当前源包含未支持的配置，保存编辑后仍会保留。{support}</p>}
        <p className="subtle">保存仅检查配置格式，不会请求网络或执行脚本；媒体及其他未支持字段原样保留。</p>
        <button type="button" className="outlined" disabled={busy} onClick={()=>close()}>取消</button>
      </form>
    </Modal>
    {discard&&<Modal title="放弃订阅编辑" page={false} centered close={()=>setDiscard(false)} bodyClassName="rss-editor-discard"><p>有尚未保存的更改。</p><div className="favorite-controls"><button onClick={()=>setDiscard(false)}>继续编辑</button><button onClick={close}>放弃更改</button></div></Modal>}
    {confirm&&<Modal title="更改订阅地址" page={false} centered close={()=>{if(!writing.current)setConfirm(false);}} bodyClassName="rss-editor-address-confirm"><p>新的请求将使用更改后的地址。已有文章收藏和阅读历史保留原来源与正文；后续收藏会按新来源单独保存。</p><div className="favorite-controls"><button disabled={busy} onClick={()=>setConfirm(false)}>返回编辑</button><button className="primary" disabled={busy} onClick={()=>void persist(true)}>确认更改并保存</button></div></Modal>}
  </>;
}
