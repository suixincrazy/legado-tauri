import {useEffect,useRef,useState,type CSSProperties} from 'react';
import type {Feed} from './model';
import type {FeedArticle} from './rss-favorites';
import {rssArticleStyle} from './rss-presentation';
import {loadRssImage} from './rss-image';
import './rss-presentation.css';

function ArticleImage({url}:{url:string}){
  const ref=useRef<HTMLSpanElement>(null),[image,setImage]=useState(''),[failed,setFailed]=useState(false);
  useEffect(()=>{
    let active=true,started=false,objectUrl='';const abort=new AbortController();setImage('');setFailed(false);
    const load=()=>{
      if(started)return;started=true;
      void loadRssImage(url,abort.signal).then(blob=>{if(active){objectUrl=URL.createObjectURL(blob);setImage(objectUrl);}}).catch(()=>{if(active)setFailed(true);});
    };
    const observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){observer?.disconnect();load();}},{rootMargin:'160px'});
    if(observer&&ref.current)observer.observe(ref.current);else load();
    return()=>{active=false;observer?.disconnect();abort.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[url]);
  return <span ref={ref} className="rss-article-image" data-loaded={!!image&&!failed} data-failed={failed}>{image&&!failed?<img src={image} alt="" decoding="async" onError={()=>setFailed(true)}/>:<span className="subtle">{failed?'图片不可用':'图片'}</span>}</span>;
}
function ArticleCard({article,waterfall,open}:{article:FeedArticle;waterfall:boolean;open:(article:FeedArticle)=>void}){
  const content=useRef<HTMLSpanElement>(null),[rows,setRows]=useState(1);
  useEffect(()=>{
    if(!waterfall||!content.current)return;
    const element=content.current;let active=true;
    const measure=()=>{if(active)setRows(Math.ceil((element.getBoundingClientRect().height+14)/20));};
    measure();const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);observer?.observe(element);return()=>{active=false;observer?.disconnect();};
  },[waterfall]);
  return <button className="article-row" style={waterfall?{gridRowEnd:`span ${rows}`} : undefined} onClick={()=>open(article)}>
    <span ref={content} className="rss-article-card">{article.image&&<ArticleImage url={article.image}/>}<span className="rss-article-text"><h3>{article.title}</h3>{article.pubDate&&<small className="subtle">{article.pubDate}</small>}<p>{article.content.slice(0,140)||'暂无摘要，可查看原文'}</p></span></span>
  </button>;
}
export function RssArticleList({articles,feed,open}:{articles:FeedArticle[];feed?:Feed;open:(article:FeedArticle)=>void}){
  const style=rssArticleStyle(feed),ref=useRef<HTMLDivElement>(null),[wide,setWide]=useState(false);
  useEffect(()=>{
    if(!ref.current)return;
    const element=ref.current;let active=true;
    const measure=()=>{if(active)setWide(element.clientWidth>=700&&window.innerWidth>window.innerHeight);};
    measure();const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);observer?.observe(element);window.addEventListener('resize',measure);
    return()=>{active=false;observer?.disconnect();window.removeEventListener('resize',measure);};
  },[]);
  return <div ref={ref} className={`rss-article-list rss-style-${style}`} style={{'--rss-waterfall-columns':wide?3:2} as CSSProperties}>
    {articles.map((article,index)=><ArticleCard key={JSON.stringify([article.sourceUrl,article.url||index])} article={article} waterfall={style===3} open={open}/>)}
  </div>;
}
