import {davRequest,checkBackupCancelled,type DavRequest,type DavResponse} from './backup-transport';
import {remoteBookRoot,remoteBookUrl,type RemoteBookServer} from './remote-books-model';
import {importLocalBook,type LocalImportOptions} from './local-books';
import type {TxtTocRule} from './txt-rules';
import {ZIP_FILE_LIMIT} from './local-zip-model';

export type RemoteBookEntry={url:string;name:string;directory:boolean;size:number|null;modified:number};
export type RemoteBookSort='name'|'newest'|'oldest';
const LIMIT=50*1024*1024;
const PROPS='<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/><d:getetag/></d:prop></d:propfind>';
const children=(node:Element,name:string)=>Array.from(node.children).filter(child=>child.namespaceURI==='DAV:'&&child.localName===name);
const success=(node:Element)=>/^HTTP\/\S+\s+2\d\d(?:\s|$)/i.test(children(node,'status')[0]?.textContent?.trim()||'');
export function remoteBookSupported(name:string){return /\.(txt|epub)$/i.test(name);}
export function remoteZipSupported(name:string){return /\.zip$/i.test(name);}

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
export class RemoteBookHttpError extends Error {
  constructor(readonly status:number){super(status===401||status===403?`远程书籍授权失败（${status}），请检查账号、密码和写入权限`:status===404?'远程目录或文件已不存在（404），请刷新后重试':status===409||status===412?`远端文件发生冲突（${status}），请重新检查并确认`:status>=300&&status<400?'服务器地址发生重定向，请编辑为最终 WebDAV 地址':`远程书籍请求失败（${status}）`);}
}
export type RemoteBookStat={url:string;directory:boolean;etag:string|null;size:number|null;modified:number};
export function strongRemoteEtag(value:string|null|undefined):string|null {return value&&/^"[^"\u0000-\u0020\u007f]*"$/.test(value)?value:null;}
export function remoteBookTarget(root:string,directory:string,name:string):string {
  const parent=remoteBookUrl(root,directory);
  if(!new URL(parent).pathname.endsWith('/')||!name.trim()||name!==name.trim()||/[\\/\u0000-\u001f\u007f]/.test(name)||!remoteBookSupported(name))throw new Error('请选择根目录内的文件夹，并填写 TXT 或 EPUB 文件名');
  return remoteBookUrl(root,encodeURIComponent(name),parent);
}
function parseStat(xml:string,root:string,target:string):RemoteBookStat {
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.getElementsByTagName('parsererror').length||doc.documentElement.localName!=='multistatus'||doc.documentElement.namespaceURI!=='DAV:')throw new Error('服务器未返回有效的文件信息');
  for(const response of children(doc.documentElement,'response')){
    const href=children(response,'href')[0]?.textContent?.trim();if(!href)continue;
    let url:string;try{url=remoteBookUrl(root,href,target);}catch{continue;}
    if(url!==target)continue;
    if(children(response,'status').length&&!success(response)){
      const status=Number(children(response,'status')[0].textContent?.match(/^HTTP\/\S+\s+(\d{3})(?:\s|$)/i)?.[1]);
      if(status>=400)throw new RemoteBookHttpError(status);
      throw new Error('无法确认远端文件状态');
    }
    const props=children(response,'propstat').filter(success).flatMap(stat=>children(stat,'prop'));
    if(!props.length)throw new Error('无法读取远端文件属性');
    const prop=(name:string)=>props.flatMap(node=>children(node,name))[0],length=prop('getcontentlength')?.textContent?.trim(),size=length?Number(length):NaN;
    const type=prop('resourcetype');
    if(!type)throw new Error('服务器未提供文件类型，无法安全写入');
    return {url,directory:children(type,'collection').length>0,etag:strongRemoteEtag(prop('getetag')?.textContent?.trim()),size:Number.isSafeInteger(size)&&size>=0?size:null,modified:Date.parse(prop('getlastmodified')?.textContent||'')||0};
  }
  throw new Error('服务器未返回所选文件的信息，请刷新重试');
}
export class RemoteBookClient {
  readonly root:string;
  readonly server:RemoteBookServer;
  constructor(server:RemoteBookServer,private transport:(request:DavRequest)=>Promise<DavResponse>=davRequest){this.server={...server};this.root=remoteBookRoot(server.url);}
  private async request(method:string,url:string,signal?:AbortSignal,extra:Record<string,string>={},body?:Uint8Array,download:Pick<DavRequest,'maxBytes'|'onProgress'>={}) {
    const target=remoteBookUrl(this.root,url);checkBackupCancelled(signal);
    const bytes=new TextEncoder().encode(`${this.server.username}:${this.server.password}`);
    let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);
    const headers:Record<string,string>=this.server.username||this.server.password?{Authorization:`Basic ${btoa(binary)}`} :{};
    if(method==='PROPFIND')Object.assign(headers,{Depth:'1','Content-Type':'application/xml; charset=utf-8'});
    const response=await this.transport({method,url:target,headers:{...headers,...extra},body:method==='PROPFIND'?PROPS:body,signal,...download});
    checkBackupCancelled(signal);if(response.status<200||response.status>=300)throw new RemoteBookHttpError(response.status);return response;
  }
  async list(directory=this.root,signal?:AbortSignal){return parseRemoteBookList((await this.request('PROPFIND',directory,signal)).text,this.root,directory);}
  async stat(url:string,signal?:AbortSignal):Promise<RemoteBookStat|null> {
    const target=remoteBookUrl(this.root,url);
    try{return parseStat((await this.request('PROPFIND',target,signal,{Depth:'0'})).text,this.root,target);}
    catch(error){if(error instanceof RemoteBookHttpError&&error.status===404)return null;throw error;}
  }
  async put(url:string,bytes:Uint8Array,etag:string|null,signal?:AbortSignal) {
    const target=remoteBookUrl(this.root,url),name=decodeURIComponent(new URL(target).pathname.split('/').pop()||'');
    if(!remoteBookSupported(name)||!bytes.length||bytes.length>LIMIT)throw new Error('仅支持不超过 50 MB 的 TXT 或 EPUB 原文件');
    if(etag!==null&&!strongRemoteEtag(etag))throw new Error('服务器未提供可靠的文件版本，无法安全覆盖');
    const response=await this.request('PUT',target,signal,{...(etag===null?{'If-None-Match':'*'}:{'If-Match':etag}),'Content-Type':/\.epub$/i.test(name)?'application/epub+zip':'text/plain'},bytes);
    if(![200,201,204].includes(response.status))throw new Error('服务器尚未确认上传完成，请读取复核');
  }
  async delete(url:string,etag:string,signal?:AbortSignal) {
    const target=remoteBookUrl(this.root,url);
    if(target===this.root||new URL(target).pathname.endsWith('/')||!strongRemoteEtag(etag))throw new Error('只能删除已确认版本的单个远程文件，不能删除目录');
    const response=await this.request('DELETE',target,signal,{'If-Match':etag});
    if(![200,204].includes(response.status))throw new Error('服务器尚未确认删除完成，请读取复核');
  }
  async matches(url:string,expected:Uint8Array,signal?:AbortSignal) {
    const {bytes}=await this.request('GET',url,signal);
    return !!bytes&&bytes.length===expected.length&&bytes.every((value,index)=>value===expected[index]);
  }
  async zip(entry:RemoteBookEntry,signal?:AbortSignal,onProgress?:DavRequest['onProgress']) {
    const url=remoteBookUrl(this.root,entry.url),name=decodeURIComponent(new URL(url).pathname.split('/').pop()||'');
    if(entry.directory||!remoteZipSupported(name))throw new Error('请选择 ZIP 文件');
    if(entry.size!==null&&entry.size>ZIP_FILE_LIMIT)throw new Error('ZIP 文件请不超过 50 MB');
    const response=await this.request('GET',url,signal,{},undefined,{maxBytes:ZIP_FILE_LIMIT,onProgress});
    if(response.status!==200)throw new Error('服务器未返回完整 ZIP');
    if(!response.bytes?.length||response.bytes.length>ZIP_FILE_LIMIT)throw new Error('ZIP 文件不能为空且请不超过 50 MB');
    return {name,bytes:response.bytes};
  }
  async book(entry:RemoteBookEntry,rules:TxtTocRule[],signal?:AbortSignal,parsing?:()=>void,options:LocalImportOptions={}){
    const url=remoteBookUrl(this.root,entry.url),name=decodeURIComponent(new URL(url).pathname.split('/').pop()||'');
    if(entry.directory||!remoteBookSupported(name))throw new Error('目前仅支持 TXT 和文字 EPUB');
    if(entry.size!==null&&entry.size>LIMIT)throw new Error('单本文件请小于 50 MB');
    const {bytes}=await this.request('GET',url,signal);
    if(!bytes?.length)throw new Error('远程书籍文件为空');
    if(bytes.length>LIMIT)throw new Error('单本文件请小于 50 MB');
    if(/\.txt$/i.test(name)&&bytes[0]===0x50&&bytes[1]===0x4b)throw new Error('TXT 文件实际为压缩包，无法作为文字导入');
    parsing?.();checkBackupCancelled(signal);
    try{const book=await importLocalBook(bytes,name,rules,undefined,{...options,signal});checkBackupCancelled(signal);return book;}
    catch(error){checkBackupCancelled(signal);throw new Error(`无法解析书籍文件：${error instanceof Error?error.message:String(error)}`);}
  }
}
