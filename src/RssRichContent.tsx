import {createElement,useMemo,type ReactNode} from 'react';
import {rssRichContent} from './rss-rich-content';
import {RssArticleImage} from './RssArticleImage';
import './rss-rich-content.css';

function nodes(parent:ParentNode):ReactNode[]{
  return Array.from(parent.childNodes).map((node,key)=>{
    if(node.nodeType===3)return node.textContent;
    if(node.nodeType!==1)return null;
    const el=node as Element,tag=el.localName,children=nodes(el);
    if(tag==='img')return <RssArticleImage key={key} url={el.getAttribute('src')!} alt={el.getAttribute('alt')||''}/>;
    const props:Record<string,unknown>={key};
    if(el.hasAttribute('title'))props.title=el.getAttribute('title');
    if(tag==='a'){props.href=el.getAttribute('href');props.target='_blank';props.rel='noopener noreferrer';}
    if(['td','th'].includes(tag))for(const [attr,name] of [['colspan','colSpan'],['rowspan','rowSpan']])if(el.hasAttribute(attr))props[name]=Number(el.getAttribute(attr));
    if(tag==='table')return <div className="rss-content-table" key={key}>{createElement(tag,props,children)}</div>;
    return ['br','hr'].includes(tag)?createElement(tag,props):createElement(tag,props,children);
  });
}
export function RssRichContent({html,base,text}:{html?:string;base:string;text:string}){
  const content=useMemo(()=>{
    if(!html)return null;
    try{
      const safe=rssRichContent(html,base),template=document.createElement('template');
      template.innerHTML=safe.html||'';return template.content.children.length?nodes(template.content):null;
    }catch{return null;}
  },[html,base]);
  return <article className={'rss-content'+(content?' rss-rich':'')}>{content||(text?text.split('\n').filter(Boolean).map((line,i)=><p key={i}>{line}</p>):<p className="subtle">暂无摘要，可查看原文</p>)}</article>;
}
