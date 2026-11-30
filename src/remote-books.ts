import {davRequest,checkBackupCancelled,type DavRequest,type DavResponse} from './backup-transport';
import {remoteBookRoot,remoteBookUrl,type RemoteBookServer} from './remote-books-model';
import {importLocalBook} from './local-books';
import type {TxtTocRule} from './txt-rules';

export type RemoteBookEntry={url:string;name:string;directory:boolean;size:number|null;modified:number};
export type RemoteBookSort='name'|'newest'|'oldest';
const LIMIT=50*1024*1024;
const PROPS='<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>';
const children=(node:Element,name:string)=>Array.from(node.children).filter(child=>child.namespaceURI==='DAV:'&&child.localName===name);
const success=(node:Element)=>/^HTTP\/\S+\s+2\d\d(?:\s|$)/i.test(children(node,'status')[0]?.textContent?.trim()||'');
export function remoteBookSupported(name:string){return /\.(txt|epub)$/i.test(name);}

export function parseRemoteBookList(xml:string,root:string,directory=root):RemoteBookEntry[] {
  const current=remoteBookUrl(root,directory),base=new URL(current);
  if(!base.pathname.endsWith('/'))throw new Error('无效的远程目录');
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.getElementsByTagName('parsererror').length||doc.documentElement.localName!=='multistatus'||doc.documentElement.namespaceURI!=='DAV:')throw new Error('服务器未返回有效的 WebDAV 目录');
  const entries=new Map<string,RemoteBookEntry>();
  for(const response of children(doc.documentElement,'response')){
    if(children(response,'status').length&&!success(response))continue;
    const href=children(response,'href')[0]?.textContent?.trim();if(!href)continue;
    let url:URL;try{url=new URL(remoteBookUrl(root,href,current));}catch{continue;}
    if(!url.pathname.startsWith(base.pathname))continue;
    const tail=url.pathname.slice(base.pathname.length).replace(/\/$/,'');
    if(!tail||tail.includes('/'))continue;
    const props=children(response,'propstat').filter(success).flatMap(stat=>children(stat,'prop'));
    if(!props.length)continue;
    const prop=(name:string)=>props.flatMap(node=>children(node,name))[0];
    const type=prop('resourcetype'),isDirectory=!!type&&children(type,'collection').length>0;
    if(isDirectory)url.pathname=url.pathname.replace(/\/?$/,'/');
    else if(url.pathname.endsWith('/'))continue;
    const name=decodeURIComponent(tail),length=prop('getcontentlength')?.textContent?.trim(),size=length?Number(length):NaN;
    const entry={url:url.href,name,directory:isDirectory,size:Number.isSafeInteger(size)&&size>=0?size:null,modified:Date.parse(prop('getlastmodified')?.textContent||'')||0};
    if(!entries.has(entry.url))entries.set(entry.url,entry);
  }
  return [...entries.values()];
}
export function visibleRemoteBooks(entries:RemoteBookEntry[],query:string,sort:RemoteBookSort) {
  const text=query.trim().toLocaleLowerCase();
  return entries.filter(entry=>entry.name.toLocaleLowerCase().includes(text)).sort((a,b)=>Number(b.directory)-Number(a.directory)||(sort==='name'?0:sort==='newest'?b.modified-a.modified:a.modified-b.modified)||a.name.localeCompare(b.name,'zh-CN',{numeric:true})||a.url.localeCompare(b.url));
}
function responseError(status:number):never {
  if(status===401||status===403)throw new Error(`远程书籍授权失败（${status}），请检查账号和密码`);
  if(status===404)throw new Error('远程目录或文件已不存在（404），请刷新后重试');
  if(status>=300&&status<400)throw new Error('服务器地址发生重定向，请编辑为最终 WebDAV 地址');
  throw new Error(`读取远程书籍失败（${status}）`);
}
export class RemoteBookClient {
  readonly root:string;
  constructor(readonly server:RemoteBookServer,private transport:(request:DavRequest)=>Promise<DavResponse>=davRequest){this.root=remoteBookRoot(server.url);}
  private async request(method:'GET'|'PROPFIND',url:string,signal?:AbortSignal) {
    const target=remoteBookUrl(this.root,url);checkBackupCancelled(signal);
    const bytes=new TextEncoder().encode(`${this.server.username}:${this.server.password}`);
    let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);
    const headers:Record<string,string>=this.server.username||this.server.password?{Authorization:`Basic ${btoa(binary)}`} :{};
    if(method==='PROPFIND')Object.assign(headers,{Depth:'1','Content-Type':'application/xml; charset=utf-8'});
    const response=await this.transport({method,url:target,headers,body:method==='PROPFIND'?PROPS:undefined,signal});
    checkBackupCancelled(signal);if(response.status<200||response.status>=300)responseError(response.status);return response;
  }
  async list(directory=this.root,signal?:AbortSignal){return parseRemoteBookList((await this.request('PROPFIND',directory,signal)).text,this.root,directory);}
  async book(entry:RemoteBookEntry,rules:TxtTocRule[],signal?:AbortSignal,parsing?:()=>void){
    const url=remoteBookUrl(this.root,entry.url),name=decodeURIComponent(new URL(url).pathname.split('/').pop()||'');
    if(entry.directory||!remoteBookSupported(name))throw new Error('目前仅支持 TXT 和文字 EPUB');
    if(entry.size!==null&&entry.size>LIMIT)throw new Error('单本文件请小于 50 MB');
    const {bytes}=await this.request('GET',url,signal);
    if(!bytes?.length)throw new Error('远程书籍文件为空');
    if(bytes.length>LIMIT)throw new Error('单本文件请小于 50 MB');
    if(/\.txt$/i.test(name)&&bytes[0]===0x50&&bytes[1]===0x4b)throw new Error('TXT 文件实际为压缩包，无法作为文字导入');
    parsing?.();checkBackupCancelled(signal);
    try{const book=await importLocalBook(bytes,name,rules);checkBackupCancelled(signal);return book;}
    catch(error){checkBackupCancelled(signal);throw new Error(`无法解析书籍文件：${error instanceof Error?error.message:String(error)}`);}
  }
}
