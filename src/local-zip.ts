import {checkBackupCancelled} from './backup-transport';
import {localBookSupported,localEntryKey,type LocalFolder,type LocalFolderEntry} from './local-folder';
import {ZIP_FILE_LIMIT,validateArchiveOrigin} from './local-zip-model';
import type {ZipEntry,extractIconImages} from './local-zip-runtime';

export type ZipMember=LocalFolderEntry&{index:number;memberPath:string;compressedSize:number;blocked?:string};
export type LocalZip=LocalFolder&{members:ZipMember[];archive:NonNullable<LocalFolder['archive']>};
export function visibleZipMembers(members:ZipMember[],query:string,type:'all'|'txt'|'epub',sort:'name'|'size') {
  const text=query.trim().toLocaleLowerCase();
  return members.filter(item=>item.memberPath.toLocaleLowerCase().includes(text)&&(type==='all'||item.name.toLowerCase().endsWith('.'+type))).sort((a,b)=>(sort==='size'?b.size-a.size:0)||a.memberPath.localeCompare(b.memberPath,'zh-CN',{numeric:true}));
}
export function readIconImages(bytes:Uint8Array,signal:AbortSignal){
  return workerTask<ReturnType<typeof extractIconImages>>('icons',bytes,signal);
}
async function workerTask<T>(action:'inspect'|'extract'|'icons',bytes:Uint8Array,signal?:AbortSignal,entry?:ZipEntry):Promise<T> {
  checkBackupCancelled(signal);
  if(typeof Worker==='undefined'){
    const runtime=await import('./local-zip-runtime');checkBackupCancelled(signal);
    if(action==='icons')return runtime.extractIconImages(bytes) as T;
    if(action==='extract')return runtime.extractBookMember(bytes,entry!) as T;
    const {bookFileSha256}=await import('./local-book-file');return {entries:runtime.inspectZip(bytes),sha256:bookFileSha256(bytes)} as T;
  }
  const worker=new Worker(new URL('./local-zip.worker.ts',import.meta.url),{type:'module'});
  return new Promise((resolve,reject)=>{
    let done=false;
    const finish=(error?:Error,value?:T)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);worker.terminate();error?reject(error):resolve(value!);};
    const abort=()=>finish(new DOMException('已取消','AbortError'));
    const timer=setTimeout(()=>finish(new Error('ZIP 处理超时，请选择较小的文件')),30000);
    worker.onmessage=event=>event.data.error?finish(new Error(event.data.error)):finish(undefined,event.data.value);
    worker.onerror=()=>finish(new Error('ZIP 解压服务无法运行'));
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted)abort();else worker.postMessage({action,bytes,entry});
  });
}
export async function openLocalZip(name:string,source:Uint8Array,signal?:AbortSignal):Promise<LocalZip> {
  if(!source.length||source.length>ZIP_FILE_LIMIT)throw new Error('ZIP 文件不能为空且请不超过 50 MB');
  let bytes=source.slice();
  const inspected=await workerTask<{entries:ZipEntry[];sha256:string}>('inspect',bytes,signal);checkBackupCancelled(signal);
  const origin={name,size:bytes.length,sha256:inspected.sha256};validateArchiveOrigin({...origin,path:['check.txt']});
  const members:ZipMember[]=inspected.entries.filter(entry=>!entry.directory).map(entry=>({index:entry.index,memberPath:entry.name,path:[...entry.path],name:entry.path.at(-1)||entry.name,size:entry.size,compressedSize:entry.compressedSize,directory:false,modified:0,blocked:entry.blocked||(!localBookSupported(entry.name)?/\.(zip|rar|7z)$/i.test(entry.name)?'不递归导入嵌套压缩包':'暂不支持此格式':undefined)}));
  const indexed=new Map(members.filter(item=>!item.blocked).map(item=>[localEntryKey(item),item])),controllers=new Set<AbortController>();let closed=false;
  const read=async(entry:LocalFolderEntry,signal?:AbortSignal)=>{
    checkBackupCancelled(signal);if(closed)throw new Error('ZIP 已关闭，请重新选择');
    const item=indexed.get(localEntryKey(entry));if(!item||item.name!==entry.name||item.size!==entry.size)throw new Error('成员不属于当前 ZIP');
    const record=inspected.entries[item.index],controller=new AbortController(),abort=()=>controller.abort();controllers.add(controller);signal?.addEventListener('abort',abort,{once:true});
    try{if(signal?.aborted)controller.abort();const result=await workerTask<{bytes:Uint8Array;epubFiles?:Record<string,Uint8Array>}>('extract',bytes.subarray(record.offset,record.offset+record.compressedSize),controller.signal,record);checkBackupCancelled(controller.signal);return result;}
    finally{controllers.delete(controller);signal?.removeEventListener('abort',abort);}
  };
  return {name,note:'仅保存本次所选成员的新副本，不改动源 ZIP。关闭页面结束当前会话。',members,archive:{origin,read},
    async list(){return members.filter(item=>!item.blocked).map(item=>({...item,path:[...item.path]}));},async read(entry,signal){return (await read(entry,signal)).bytes;},
    async close(){closed=true;for(const controller of controllers)controller.abort();controllers.clear();bytes=new Uint8Array();}
  };
}
