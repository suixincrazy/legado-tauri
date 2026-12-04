import {useEffect,useRef,useState} from 'react';
import {loadRssImage} from './rss-image';

export function RssArticleImage({url,alt=''}:{url:string;alt?:string}){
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
  return <span ref={ref} className="rss-article-image" data-loaded={!!image&&!failed} data-failed={failed}>{image&&!failed?<img src={image} alt={alt} decoding="async" onError={()=>setFailed(true)}/>:<span className="subtle">{failed?'图片不可用':'图片'}{alt&&'：'+alt}</span>}</span>;
}
