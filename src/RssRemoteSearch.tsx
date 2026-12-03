import {useEffect,useRef,useState} from 'react';
import type {Feed} from './model';
import {Modal} from './ui';
import {hasRssSearch,rssSearchQuery,RSS_SEARCH_LIMIT} from './rss-remote-search';
import {loadRssPage,mergeRssArticles,RSS_ARTICLE_LIMIT,type RssListCursor} from './rss-rule-list';
import {sameArticle,type FeedArticle} from './rss-favorites';
import {visibleFeeds} from './rss-management';
import './rss-favorites.css';

export function RssRemoteSearch({feeds,initialSourceUrl,close,open,paused,bodyUpdate}:{feeds:Feed[];initialSourceUrl:string;close:()=>void;open:(article:FeedArticle)=>void;paused:boolean;bodyUpdate:FeedArticle|null}){
  const sources=visibleFeeds(feeds).filter(hasRssSearch);
  const [sourceUrl,setSourceUrl]=useState(initialSourceUrl),[draft,setDraft]=useState(''),[query,setQuery]=useState<string|null>(null);
  const [articles,setArticles]=useState<FeedArticle[]>([]),[next,setNext]=useState<RssListCursor|null>(null);
  const [error,setError]=useState(''),[notice,setNotice]=useState(''),[loading,setLoading]=useState(false);
  const [retry,setRetry]=useState<{key:string;cursor:RssListCursor|null}|null>(null);
  const request=useRef(0),controller=useRef<AbortController|null>(null),input=useRef<HTMLInputElement>(null);
  function stop(){++request.current;controller.current?.abort();controller.current=null;setLoading(false);}
  function reset(url:string){stop();setSourceUrl(url);setQuery(null);setArticles([]);setNext(null);setRetry(null);setError('');setNotice('');}
  useEffect(()=>()=>{++request.current;controller.current?.abort();},[]);
  useEffect(()=>{if(paused)stop();},[paused]);
  useEffect(()=>{if(!sources.some(v=>v.url===sourceUrl))reset(sources[0]?.url||'');},[feeds,sourceUrl]);
  useEffect(()=>{if(bodyUpdate?.body!==undefined)setArticles(rows=>rows.map(row=>sameArticle(row,bodyUpdate)?{...row,body:bodyUpdate.body}:row));},[bodyUpdate]);
  async function search(value:string,cursor:RssListCursor|null=null){
    let key:string;try{key=rssSearchQuery(value);}catch(error){setError((error as Error).message);return;}
    const source=sources.find(v=>v.url===sourceUrl);if(!source){setError('请选择支持远程搜索的订阅源');return;}
    stop();const id=request.current,abort=new AbortController();controller.current=abort;setLoading(true);setError('');setNotice('');setQuery(key);setRetry({key,cursor});
    if(!cursor){setArticles([]);setNext(null);}
    try{
      const result=await loadRssPage(source,cursor,abort.signal,undefined,key);if(id!==request.current)return;
      const merged=mergeRssArticles(cursor?articles:[],result.articles),limit=merged.length>=RSS_ARTICLE_LIMIT;
      setArticles(merged);setNext(limit?null:result.next);setRetry(null);setNotice(limit?`已达到 ${RSS_ARTICLE_LIMIT} 篇文章上限`:result.notice||(!merged.length?'没有找到文章':''));
    }catch(error){if(id===request.current)setError(error instanceof Error?error.message:String(error));}
    finally{if(id===request.current){controller.current=null;setLoading(false);}}
  }
  return <Modal title="搜索订阅文章" close={()=>{stop();close();}} bodyClassName="rss-remote-search">
    <form onSubmit={e=>{e.preventDefault();void search(draft);}}>
      <label className="field">搜索来源<select aria-label="搜索来源" value={sourceUrl} onChange={e=>reset(e.target.value)}>{sources.map((feed,index)=><option key={feed.id} value={feed.url}>{feed.name}{sources.filter(v=>v.name===feed.name).length>1?`（${index+1}）`:''}</option>)}</select></label>
      <div className="rss-remote-query"><input ref={input} type="search" aria-label="文章关键词" placeholder="输入文章关键词" maxLength={RSS_SEARCH_LIMIT} value={draft} onChange={e=>setDraft(e.target.value)}/><button className="primary" disabled={!sources.length}>搜索文章</button><button type="button" disabled={!draft&&!query&&!loading} onClick={()=>{reset(sourceUrl);setDraft('');input.current?.focus();}}>清除</button></div>
    </form>
    {!sources.length&&<p role="status">没有支持远程搜索的订阅源</p>}
    {query!==null&&<p className="rss-search-summary">「{query}」 · {articles.length} 篇文章</p>}
    {loading&&<div className="favorite-controls"><span role="status">正在搜索文章</span><button className="outlined" onClick={()=>{stop();setNotice('搜索已停止');}}>停止搜索</button></div>}
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {!loading&&retry&&<button className="outlined" onClick={()=>void search(retry.key,retry.cursor)}>重试{retry.cursor?'下一页':'搜索'}</button>}
    {articles.map((article,index)=><button className="article-row" key={index} onClick={()=>{stop();open(article);}}><h3>{article.title}</h3>{article.pubDate&&<small className="subtle">{article.pubDate}</small>}<p>{article.content.slice(0,140)||'暂无摘要，可查看原文'}</p></button>)}
    {next&&!retry&&<button className="outlined" disabled={loading} onClick={()=>void search(query!,next)}>加载搜索下一页</button>}
  </Modal>;
}
