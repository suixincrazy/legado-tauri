import {Channel,invoke,isTauri} from '@tauri-apps/api/core';
import {createId} from './model';
import * as storage from './storage';
import {legacyBackupNames} from './legacy-backup';

type NativeReply={status:number;body:string;size:number};
const native=(request:Record<string,unknown>)=>invoke<NativeReply>('backup_transfer',{request});
const CHUNK=256*1024;
export function checkBackupCancelled(signal?:AbortSignal) {if(signal?.aborted)throw new DOMException('操作已取消','AbortError');}
export async function stageBackup(bytes:Uint8Array,id:string,signal?:AbortSignal) {
  for(let offset=0;offset<Math.max(1,bytes.length);offset+=CHUNK){
    checkBackupCancelled(signal);
    const hex=Array.from(bytes.subarray(offset,offset+CHUNK),byte=>byte.toString(16).padStart(2,'0')).join('');
    await native({operation:'write',id,offset,hex});
  }
}
export async function readStagedBackup(id:string,size:number,signal?:AbortSignal,maxBytes=512*1024*1024) {
  if(!Number.isSafeInteger(size)||size<0||size>maxBytes)throw new Error('下载文件长度无效或超过大小限制');
  const bytes=new Uint8Array(size);
  for(let offset=0;offset<size;){
    checkBackupCancelled(signal);
    const reply=await native({operation:'read',id,offset});
    checkBackupCancelled(signal);
    if(!reply.body||reply.body.length%2||!/^[\da-f]+$/i.test(reply.body))throw new Error('备份传输不完整');
    const chunk=Uint8Array.from(reply.body.match(/../g)!,value=>parseInt(value,16));
    if(offset+chunk.length>size)throw new Error('备份长度不一致');
    bytes.set(chunk,offset);offset+=chunk.length;
  }
  return bytes;
}
export type DavProgress={received:number;total:number|null};
export type DavRequest={url:string;method:string;headers:Record<string,string>;body?:string|Uint8Array;signal?:AbortSignal;maxBytes?:number;onProgress?:(progress:DavProgress)=>void};
export type DavResponse={status:number;text:string;bytes?:Uint8Array};
export async function davRequest(request:DavRequest):Promise<DavResponse> {
  const {signal,onProgress,...payload}=request;checkBackupCancelled(signal);
  const limit=request.maxBytes??512*1024*1024;
  if(!Number.isSafeInteger(limit)||limit<=0||limit>512*1024*1024)throw new Error('无效的下载大小限制');
  let active=true;
  const report=(value:DavProgress)=>{if(active&&!signal?.aborted)onProgress?.(value);};
  if(isTauri()){
    const id=createId();let cancel:Promise<unknown>|undefined;
    const abort=()=>{cancel=native({operation:'requestCancel',id}).catch(()=>{});};
    try{
      if(signal){await native({operation:'requestPrepare',id});signal.addEventListener('abort',abort,{once:true});checkBackupCancelled(signal);}
      if(request.body instanceof Uint8Array)await stageBackup(request.body,id,signal);
      checkBackupCancelled(signal);
      const response=await native({operation:'request',id,...payload,body:typeof request.body==='string'?request.body:undefined,onProgress:onProgress?new Channel<DavProgress>(report):undefined});
      checkBackupCancelled(signal);
      if(request.maxBytes!==undefined&&response.status>=200&&response.status<300&&response.status!==200)throw new Error('服务器未返回完整文件');
      return {status:response.status,text:response.body,bytes:request.method==='GET'&&response.status>=200&&response.status<300?await readStagedBackup(id,response.size,signal,limit):undefined};
    }catch(error){checkBackupCancelled(signal);throw error;}
    finally{active=false;signal?.removeEventListener('abort',abort);await cancel;await native({operation:'discard',id}).catch(()=>{});}
  }
  let timedOut=false,reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
  const controller=new AbortController(),timer=setTimeout(()=>{timedOut=true;controller.abort();},300000);
  const abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});
  const stopRead=()=>{void reader?.cancel().catch(()=>{});};controller.signal.addEventListener('abort',stopRead,{once:true});
  try{
    const response=await fetch(request.url,{method:request.method,headers:request.headers,body:request.body as BodyInit,signal:controller.signal,redirect:'error',credentials:'omit',cache:'no-store'});
    if(request.method==='GET'&&response.ok)reader=response.body?.getReader();
    checkBackupCancelled(controller.signal);
    if(request.method==='GET'&&response.ok){
      const encoding=response.headers.get('Content-Encoding'),length=response.headers.get('Content-Length');
      if(request.maxBytes!==undefined&&(response.status!==200||response.headers.has('Content-Range')||(encoding&&encoding.toLowerCase()!=='identity')))throw new Error('服务器未返回完整的原始文件');
      const total=(!encoding||encoding.toLowerCase()==='identity')&&length!==null?Number(length):null;
      if(total!==null&&(!/^\d+$/.test(length!)||!Number.isSafeInteger(total)||total<0))throw new Error('服务器文件长度无效');
      if(total!==null&&total>limit)throw new Error(`下载文件超过 ${limit/1024/1024} MB`);
      const chunks:Uint8Array[]=[];let received=0;report({received,total});
      while(reader){
        checkBackupCancelled(controller.signal);
        const next=await reader.read().catch(()=>{checkBackupCancelled(controller.signal);throw new Error('WebDAV 下载中断或文件不完整');});
        checkBackupCancelled(controller.signal);if(next.done)break;
        if(received+next.value.length>limit)throw new Error(`下载文件超过 ${limit/1024/1024} MB`);
        received+=next.value.length;
        if(total!==null&&received>total)throw new Error('下载文件长度不一致');
        chunks.push(next.value);report({received,total});
      }
      checkBackupCancelled(controller.signal);
      if(total!==null&&received!==total)throw new Error('下载文件不完整，请重试');
      const bytes=new Uint8Array(received);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
      return{status:response.status,text:'',bytes};
    }
    return {status:response.status,text:await response.text()};
  }catch(error){checkBackupCancelled(signal);if(timedOut)throw new Error('WebDAV 请求超时，请重试');if(error instanceof TypeError)throw new Error('WebDAV 连接失败，请检查地址、网络和证书；浏览器测试还需要服务器允许跨域');throw error;}
  finally{active=false;clearTimeout(timer);signal?.removeEventListener('abort',abort);controller.signal.removeEventListener('abort',stopRead);if(reader){await reader.cancel().catch(()=>{});reader.releaseLock();}}
}
export type BackupEntry={name:string;size:number;modified:number;url?:string};
export async function pickBackupDirectory():Promise<string|null> {
  if(!isTauri())return null;
  const android=/Android/i.test(navigator.userAgent);
  const reply=await invoke<{json:string}>(android?'java_bridge':'source_browser',android?{payload:JSON.stringify({operation:'backupDirectory',action:'pick'})}:{request:{mode:'backupDirectory',action:'pick'}});
  return JSON.parse(reply.json).value;
}
export async function pickLegacyBackupFiles():Promise<Record<string,Uint8Array>|null> {
  if(!isTauri())return new Promise(resolve=>{
    const input=document.createElement('input');input.type='file';input.multiple=true;input.setAttribute('webkitdirectory','');
    input.oncancel=()=>resolve(null);input.onchange=async()=>{
      const files=Array.from(input.files||[]),result:Record<string,Uint8Array>={};
      for(const file of files)if(legacyBackupNames.includes(file.name)&&file.webkitRelativePath.split('/').length<=2)result[file.name]=new Uint8Array(await file.arrayBuffer());
      resolve(result);
    };input.click();
  });
  const directory=await pickBackupDirectory();if(!directory)return null;
  const response=await native({operation:'legacyList',directory}),entries=JSON.parse(response.body).files as BackupEntry[],result:Record<string,Uint8Array>={};
  for(const entry of entries)if(legacyBackupNames.includes(entry.name))result[entry.name]=await loadLocalBackup(directory,entry.name);
  return result;
}
export async function listLocalBackups(directory:string):Promise<{directory:string;files:BackupEntry[]}> {
  if(isTauri())return JSON.parse((await native({operation:'localList',directory})).body);
  return {directory:'浏览器本地',files:(await storage.all<{name:string;bytes:Uint8Array;modified:number}>('backups')).map(item=>({name:item.name,size:item.bytes.length,modified:item.modified}))};
}
export async function saveLocalBackup(directory:string,name:string,bytes:Uint8Array) {
  if(!isTauri()){await storage.put('backups',name,{name,bytes,modified:Date.now()});return;}
  const id=createId();try{await stageBackup(bytes,id);await native({operation:'localSave',id,directory,name});}finally{await native({operation:'discard',id}).catch(()=>{});}
}
export async function loadLocalBackup(directory:string,name:string):Promise<Uint8Array> {
  if(!isTauri()){
    const entry=(await storage.all<{name:string;bytes:Uint8Array}>('backups')).find(item=>item.name===name);
    if(!entry)throw new Error('本地备份不存在');return entry.bytes;
  }
  const id=createId();try{const response=await native({operation:'localLoad',id,directory,name});return await readStagedBackup(id,response.size);}finally{await native({operation:'discard',id}).catch(()=>{});}
}
export async function deleteLocalBackup(directory:string,name:string) {
  if(!isTauri())return storage.remove('backups',name);
  await native({operation:'localDelete',directory,name});
}
