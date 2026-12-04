import {rssImageUrl} from './rss-presentation';
import {rssRichContent,validRssHtml} from './rss-rich-content';

export type FeedArticle={sourceUrl:string;sourceName:string;url:string;title:string;content:string;pubDate?:string;body?:string;image?:string;contentHtml?:string;bodyHtml?:string};
export type RssFavorite=FeedArticle&{group:string;savedAt:number};
export const defaultFavoriteGroup='默认分组';
export function articleSnapshot({sourceUrl,sourceName,url,title,content,pubDate,body,image,contentHtml,bodyHtml}:FeedArticle):FeedArticle{return {sourceUrl,sourceName,url,title,content,...pubDate?{pubDate}:{},...body!==undefined?{body}:{},...image?{image}:{},...contentHtml!==undefined?{contentHtml}:{},...bodyHtml!==undefined?{bodyHtml}:{}};}
export function articleKey(article:Pick<FeedArticle,'sourceUrl'|'url'>):[string,string] {return [article.sourceUrl,article.url];}
export function sameArticle(a:FeedArticle,b:FeedArticle){return a.sourceUrl===b.sourceUrl&&a.url===b.url;}
export function httpUrl(value:string,base?:string){
  if(!value.trim())return '';
  try{const url=new URL(value,base);return ['http:','https:'].includes(url.protocol)?url.href:'';}catch{return '';}
}
function linkBase(el:Element,responseUrl:string){
  const bases:string[]=[];
  for(let node:Element|null=el;node;node=node.parentElement){
    const base=node.getAttribute('xml:base');if(base)bases.unshift(base);
  }
  return bases.reduce((base,path)=>httpUrl(path,base)||base,responseUrl);
}
export function parseFeedArticles(xml:string,sourceUrl:string,responseUrl:string,knownName?:string){
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.querySelector('parsererror'))throw new Error('订阅不是有效的 RSS 或 Atom');
  const sourceName=knownName||doc.querySelector('channel > title,feed > title')?.textContent?.trim()||new URL(sourceUrl).hostname||'订阅';
  const articles:FeedArticle[]=Array.from(doc.querySelectorAll('item,entry')).map(el=>{
    const links=Array.from(el.children).filter(child=>child.localName==='link');
    const link=links.find(child=>!child.getAttribute('rel')||child.getAttribute('rel')==='alternate');
    const guid=el.querySelector('guid'),permalink=guid?.getAttribute('isPermaLink')?.toLowerCase()!=='false'?guid?.textContent:'';
    const url=(link&&httpUrl(link.getAttribute('href')||link.textContent||'',linkBase(link,responseUrl)))||httpUrl(permalink||'')||httpUrl(el.querySelector('id')?.textContent||'');
    const media=Array.from(el.getElementsByTagNameNS('*','thumbnail')).find(node=>node.getAttribute('url'))||Array.from(el.getElementsByTagNameNS('*','content')).find(node=>node.getAttribute('url')&&(/^(image\/)/i.test(node.getAttribute('type')||'')||node.getAttribute('medium')==='image'))||Array.from(el.children).find(node=>(node.localName==='enclosure'||node.localName==='link'&&node.getAttribute('rel')==='enclosure')&&/^image\//i.test(node.getAttribute('type')||''));
    const image=media?rssImageUrl(media.getAttribute('url')||media.getAttribute('href')||'',linkBase(media,responseUrl)):'';
    const description=el.getElementsByTagNameNS('*','encoded')[0]||el.querySelector('content,description,summary');
    const raw=description?.getAttribute('type')==='xhtml'?description.innerHTML:description?.textContent||'';
    const isText=el.localName==='entry'&&(!description?.getAttribute('type')||description.getAttribute('type')==='text');
    const rich=isText?{text:raw}:rssRichContent(raw,description?linkBase(description,responseUrl):responseUrl);
    return {sourceUrl,sourceName,url,title:el.querySelector('title')?.textContent?.trim()||'无标题',content:rich.text,...rich.html?{contentHtml:rich.html}:{},...image?{image}:{}};
  });
  return {sourceName,articles};
}
export function validArticle(row:any){return !!row&&['sourceUrl','sourceName','title'].every(k=>typeof row[k]==='string'&&row[k].trim())&&typeof row.url==='string'&&!!httpUrl(row.url)&&typeof row.content==='string'&&(row.pubDate===undefined||typeof row.pubDate==='string')&&(row.body===undefined||typeof row.body==='string')&&(row.image===undefined||typeof row.image==='string'&&!!rssImageUrl(row.image))&&validRssHtml(row.contentHtml)&&validRssHtml(row.bodyHtml)&&(row.bodyHtml===undefined||typeof row.body==='string');}
export function validateFavorites(value:unknown):asserts value is RssFavorite[] {
  if(!Array.isArray(value))throw new Error('备份文章收藏损坏');
  const seen=new Set<string>();
  for(const row of value){
    if(!validArticle(row)||typeof row.group!=='string'||!row.group.trim()||!Number.isSafeInteger(row.savedAt)||row.savedAt<0)throw new Error('备份文章收藏损坏');
    const key=JSON.stringify(articleKey(row));if(seen.has(key))throw new Error('备份文章收藏重复');seen.add(key);
  }
}
