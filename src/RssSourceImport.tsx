import {useRef,useState} from 'react';
import type {Feed} from './model';
import {pickFiles} from './files';
import {validateFeedDocument} from './rss-transfer';
import {importFeedDocument} from './storage';
import {Modal} from './ui';

export function RssSourceImport({feeds,changed,close}:{feeds:Feed[];changed:(ids:string[])=>Promise<void>;close:()=>void}){
  const [preview,setPreview]=useState<Feed[]|null>(null),[overwrite,setOverwrite]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState('');
  const writing=useRef(false);
  async function choose(){
    if(writing.current)return;writing.current=true;setBusy(true);setError('');setResult('');
    try{
      const files=await pickFiles(['json']);
      if(files.length){setPreview(null);setOverwrite(false);setPreview(validateFeedDocument(JSON.parse(new TextDecoder().decode(files[0].bytes))));}
    }catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{writing.current=false;setBusy(false);}
  }
  async function apply(){
    if(!preview||writing.current)return;writing.current=true;setBusy(true);setError('');
    try{
      const {changedIds,added,replaced,skipped}=await importFeedDocument({format:'legado-feeds',version:1,feeds:preview},overwrite);
      setPreview(null);setResult(`导入完成：新增 ${added} 项，覆盖 ${replaced} 项，跳过 ${skipped} 项`);
      try{await changed(changedIds);}catch{setError('导入已保存，列表刷新失败，请重新打开管理页。');}
    }catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{writing.current=false;setBusy(false);}
  }
  const existing=new Set(feeds.map(feed=>feed.id)),duplicates=preview?.filter(feed=>existing.has(feed.id)).length||0;
  return <Modal title="导入订阅源" close={()=>{if(!writing.current)close();}} wide bodyClassName="rss-source-import">
    <p>选择本应用导出的订阅源文件，预览后确认导入。</p><button disabled={busy} onClick={()=>void choose()}>选择新版订阅源文件</button>
    {error&&<p role="alert">{error}</p>}{result&&<p role="status">{result}</p>}
    {preview&&<>
      <p>文件包含 {preview.length} 项，目前有 {duplicates} 项标识已存在。默认保留已有源，确认时按最新数据处理。</p>
      <label className="rss-import-overwrite"><input type="checkbox" aria-label="覆盖已有订阅源" checked={overwrite} disabled={busy} onChange={e=>setOverwrite(e.target.checked)}/>覆盖已有订阅源</label>
      {overwrite&&<p role="note">将用文件内容完整替换同一标识的源，包括名称、启用状态、分组、顺序和规则。其他源、文章收藏和历史保持。</p>}
      <div className="favorite-controls"><button disabled={busy} onClick={()=>{setPreview(null);setError('');}}>取消导入</button><button className="primary" disabled={busy} onClick={()=>void apply()}>确认导入 {preview.length} 项</button></div>
      {preview.map(feed=><div className="rss-managed-source" key={feed.id}><div className="rss-source-description"><strong>{feed.name}</strong><small>{feed.url}</small><small>{feed.enabled===false?'已停用':'已启用'} · {feed.groups?.join(' · ')||'未分组'} · {existing.has(feed.id)?'已存在':'新增'}</small></div></div>)}
    </>}
  </Modal>;
}
