import DOMPurify from 'dompurify';
import {htmlText} from './import';
import {rssImageUrl} from './rss-presentation';

export const RSS_RICH_LIMIT=2*1024*1024,RSS_RICH_NODE_LIMIT=4000,RSS_RICH_DEPTH_LIMIT=48;
const tags=['p','div','section','article','span','h1','h2','h3','h4','h5','h6','blockquote','ul','ol','li','strong','b','em','i','u','s','del','small','sub','sup','code','pre','br','hr','a','img','table','caption','thead','tbody','tfoot','tr','th','td'];
export const validRssHtml=(value:unknown)=>value===undefined||typeof value==='string'&&value.length<=RSS_RICH_LIMIT;
export function rssPlainHtml(text:string){return text.split('\n').map(line=>`<p>${line.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}</p>`).join('');}
export function rssRichContent(value:string,base?:string):{text:string;html?:string}{
  if(value.length>RSS_RICH_LIMIT)throw new Error('文章内容超过 2 Mi 字符上限');
  const fragment=DOMPurify.sanitize(value,{ALLOWED_TAGS:tags,ALLOWED_ATTR:['href','src','alt','title','colspan','rowspan'],ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false,FORBID_CONTENTS:['script','style','noscript','template','iframe','object','embed','svg','math','form','button','textarea','select','video','audio'],RETURN_DOM_FRAGMENT:true});
  const pending=Array.from(fragment.childNodes).map(node=>({node,depth:1}));let count=0;
  while(pending.length){
    const {node,depth}=pending.pop()!;
    if(++count>RSS_RICH_NODE_LIMIT||depth>RSS_RICH_DEPTH_LIMIT)throw new Error('文章内容结构过于复杂');
    for(const child of node.childNodes)pending.push({node:child,depth:depth+1});
    if(node.nodeType!==1)continue;
    const el=node as Element,tag=el.localName;
    for(const attr of Array.from(el.attributes)){
      const allowed=attr.name==='title'||tag==='a'&&attr.name==='href'||tag==='img'&&['src','alt'].includes(attr.name)||['td','th'].includes(tag)&&['colspan','rowspan'].includes(attr.name);
      if(!allowed)el.removeAttribute(attr.name);
    }
    if(tag==='a'||tag==='img'){
      const attr=tag==='a'?'href':'src',url=rssImageUrl(el.getAttribute(attr)||'',base);
      if(url)el.setAttribute(attr,url);
      else if(tag==='a')el.replaceWith(...el.childNodes);
      else el.replaceWith(el.ownerDocument.createTextNode(el.getAttribute('alt')||''));
    }
    for(const name of ['colspan','rowspan'])if(el.hasAttribute(name)){
      const n=Number(el.getAttribute(name));if(!Number.isInteger(n)||n<1||n>100)el.removeAttribute(name);
    }
  }
  const template=document.createElement('template');template.content.append(fragment);
  const html=template.innerHTML;if(html.length>RSS_RICH_LIMIT)throw new Error('文章内容超过 2 Mi 字符上限');
  const text=htmlText(html);
  return {text,...template.content.children.length?{html}:{}};
}
