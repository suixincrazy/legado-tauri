import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {Feed} from './model';
import {type FeedArticle} from './rss-favorites';
import {rssSourceSupport} from './rule-subscription-import';
import {loadRssContent} from './rss-rule-content';
import {saveRssArticleBody} from './storage';
import {RssArticleReader} from './RssArticleReader';

export function RssContentReader({article,feed,title,actions,savedBody,close,notify,loadError}:{article:FeedArticle;feed?:Feed;title:string;actions:(article:FeedArticle)=>ReactNode;savedBody:(article:FeedArticle)=>void;close:()=>void;notify:(text:string)=>void;loadError:string}){
  const [body,setBody]=useState(article.body),[bodyHtml,setBodyHtml]=useState(article.bodyHtml),[loading,setLoading]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const pending=useRef<AbortController|null>(null);
  const supported=!!feed?.legacy?.ruleContent&&!rssSourceSupport(feed);
  async function load(){
    if(!feed||!supported)return;
    pending.current?.abort();const controller=new AbortController();pending.current=controller;
    setLoading(true);setError('');setNotice('');
    try{
      const result=await loadRssContent(feed,article,controller.signal);
      if(controller.signal.aborted)return;
      await saveRssArticleBody(article,result.body,controller.signal,result.bodyHtml);
      if(controller.signal.aborted)return;
      setBody(result.body);setBodyHtml(result.bodyHtml);savedBody({...article,body:result.body,bodyHtml:result.bodyHtml});setNotice(`正文已加载，共 ${result.pages} 页`);
    }catch(reason){if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:String(reason));}
    finally{if(pending.current===controller){pending.current=null;setLoading(false);}}
  }
  function stop(){pending.current?.abort();pending.current=null;setLoading(false);setNotice('正文加载已停止');}
  useEffect(()=>{
    setLoading(false);
    if(body===undefined&&supported)void load();
    return()=>{pending.current?.abort();pending.current=null;};
  },[feed]);
  const current={...article,...body!==undefined?{body,bodyHtml}:{}};
  return <RssArticleReader article={current} title={title} actions={actions(current)} close={close} notify={notify} loadError={loadError} contentControls={supported?<div className="rss-content-controls">
    {loading?<><span role="status">正在加载正文</span><button className="outlined" onClick={stop}>停止加载正文</button></>:<button className="outlined" onClick={()=>void load()}>{error?'重试正文':body!==undefined?'重新获取正文':'加载正文'}</button>}
    {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
  </div>:undefined}/>;
}
