import {useEffect,useRef,useState,type CSSProperties} from 'react';
import type {Feed} from './model';
import type {FeedArticle} from './rss-favorites';
import {rssArticleStyle} from './rss-presentation';
import {RssArticleImage} from './RssArticleImage';
import './rss-presentation.css';

function ArticleCard({article,waterfall,open}:{article:FeedArticle;waterfall:boolean;open:(article:FeedArticle)=>void}){
  const content=useRef<HTMLSpanElement>(null),[rows,setRows]=useState(1);
  useEffect(()=>{
    if(!waterfall||!content.current)return;
    const element=content.current;let active=true;
    const measure=()=>{if(active)setRows(Math.ceil((element.getBoundingClientRect().height+14)/20));};
    measure();const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);observer?.observe(element);return()=>{active=false;observer?.disconnect();};
  },[waterfall]);
  return <button className="article-row" style={waterfall?{gridRowEnd:`span ${rows}`} : undefined} onClick={()=>open(article)}>
    <span ref={content} className="rss-article-card">{article.image&&<RssArticleImage url={article.image}/>}<span className="rss-article-text"><h3>{article.title}</h3>{article.pubDate&&<small className="subtle">{article.pubDate}</small>}<p>{article.content.slice(0,140)||'暂无摘要，可查看原文'}</p></span></span>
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
