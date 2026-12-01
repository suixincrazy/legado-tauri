import {invoke,isTauri} from '@tauri-apps/api/core';
import {checkBackupCancelled} from './backup-transport';
import {createId} from './model';

export const LOCAL_BOOK_LIMIT=50*1024*1024;
export type LocalFolderEntry={path:string[];name:string;directory:boolean;size:number;modified:number};
export type LocalFolder={name:string;note:string;list:(path:string[],signal?:AbortSignal)=>Promise<LocalFolderEntry[]>;read:(entry:LocalFolderEntry,signal?:AbortSignal)=>Promise<Uint8Array>;close:()=>Promise<void>;archive?:{origin:Omit<import('./local-zip-model').ArchiveOrigin,'path'>;read:(entry:LocalFolderEntry,signal?:AbortSignal)=>Promise<{bytes:Uint8Array;epubFiles?:Record<string,Uint8Array>}>}};
export const localEntryKey=(entry:Pick<LocalFolderEntry,'path'>)=>JSON.stringify(entry.path);
export const localBookSupported=(name:string)=>/\.(txt|epub)$/i.test(name);
export function localPath(path:unknown):asserts path is string[] {
  if(!Array.isArray(path)||path.length>64||path.some(name=>typeof name!=='string'||!name||name==='.'||name==='..'||/[\\/\u0000-\u001f\u007f]/.test(name)))throw new Error('本地目录路径无效');
}
export function validateLocalEntry(entry:LocalFolderEntry) {
  localPath(entry.path);
  if(!entry.path.length||entry.name!==entry.path.at(-1)||typeof entry.directory!=='boolean'||!Number.isSafeInteger(entry.size)||entry.size<0||!Number.isFinite(entry.modified)||entry.modified<0)throw new Error('目录返回了无效的文件信息');
}
function fileSize(entry:LocalFolderEntry) {validateLocalEntry(entry);if(entry.directory||!localBookSupported(entry.name))throw new Error('仅支持 TXT 和文字 EPUB');if(entry.size>LOCAL_BOOK_LIMIT)throw new Error('单本文件请小于 50 MB');}
export function visibleLocalFiles(entries:LocalFolderEntry[],query:string,sort:'name'|'size'|'time') {
  const text=query.trim().toLocaleLowerCase();
  return entries.filter(entry=>entry.path.join('/').toLocaleLowerCase().includes(text)).sort((a,b)=>Number(b.directory)-Number(a.directory)||(sort==='size'?b.size-a.size:sort==='time'?b.modified-a.modified:0)||a.name.localeCompare(b.name,'zh-CN',{numeric:true})||localEntryKey(a).localeCompare(localEntryKey(b)));
}
export async function scanLocalFolder(folder:LocalFolder,path:string[],recursive:boolean,signal:AbortSignal,changed:(count:number)=>void=()=>{}) {
  localPath(path);const queue=[path],visited=new Set([JSON.stringify(path)]),entries:LocalFolderEntry[]=[],errors:string[]=[];let count=0;
  while(queue.length){
    checkBackupCancelled(signal);const current=queue.shift()!;
    try{
      const items=await folder.list(current,signal);checkBackupCancelled(signal);
      for(const entry of items){
        validateLocalEntry(entry);
        if(entry.path.length!==current.length+1||entry.path.slice(0,-1).some((part,index)=>part!==current[index])||entry.path.at(-1)!==entry.name)throw new Error('目录返回了范围外的文件');
        const key=localEntryKey(entry);if(visited.has(key))continue;visited.add(key);
        if(++count>10000)throw new Error('扫描已达 10000 项，请选择较小的目录');
        if(entry.directory&&recursive){if(entry.path.length>=64)errors.push(`${entry.path.join('/')}：目录层级过深，已跳过`);else queue.push(entry.path);}
        else entries.push({...entry,path:[...entry.path]});
      }
      changed(count);
    }catch(error){checkBackupCancelled(signal);if(count>10000)throw error;if(current===path)throw error;errors.push(`${current.join('/')}：${error instanceof Error?error.message:String(error)}`);}
  }
  return {entries,errors,scanned:count};
}
export function browserLocalFolder(files:File[]):LocalFolder {
  const entries=new Map<string,LocalFolderEntry>(),originals=new Map<string,File>();let root='';
  for(const file of files){
    const parts=file.webkitRelativePath.split('/');localPath(parts);if(parts.length<2)throw new Error('请使用文件夹选择器');
    const name=parts.shift()!;if(root&&name!==root)throw new Error('请选择单个目录');root=name;
    for(let i=1;i<=parts.length;i++){
      const path=parts.slice(0,i),key=JSON.stringify(path),directory=i<parts.length;
      if(entries.has(key)&&(!directory||!entries.get(key)!.directory))throw new Error('目录包含重复路径');
      if(!entries.has(key))entries.set(key,{path,name:path.at(-1)!,directory,size:directory?0:file.size,modified:directory?0:file.lastModified});
      if(!directory)originals.set(key,file);
    }
  }
  let closed=false;
  return {name:root||'空目录',note:'浏览器使用本次所选文件的快照，空文件夹不会显示；刷新需重新选择目录。',
    async list(path,signal){checkBackupCancelled(signal);localPath(path);if(closed)throw new Error('目录已关闭，请重新选择');return [...entries.values()].filter(entry=>entry.path.length===path.length+1&&path.every((part,i)=>entry.path[i]===part)).map(entry=>({...entry,path:[...entry.path]}));},
    async read(entry,signal){
      checkBackupCancelled(signal);fileSize(entry);if(closed)throw new Error('目录已关闭，请重新选择');const file=originals.get(localEntryKey(entry));if(!file)throw new Error('文件不属于所选目录');
      if(file.size!==entry.size||file.lastModified!==entry.modified)throw new Error('文件已变化，请刷新后重试');
      const bytes=new Uint8Array(file.size);for(let offset=0;offset<file.size;offset+=256*1024){checkBackupCancelled(signal);const part=await file.slice(offset,offset+256*1024).arrayBuffer();checkBackupCancelled(signal);if(part.byteLength!==Math.min(256*1024,file.size-offset))throw new Error('文件读取不完整');bytes.set(new Uint8Array(part),offset);}return bytes;
    },async close(){closed=true;originals.clear();entries.clear();}};
}
const mobile=()=>/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||/Macintosh/i.test(navigator.userAgent)&&navigator.maxTouchPoints>1;
async function native(request:Record<string,unknown>) {
  const android=/Android/i.test(navigator.userAgent);
  const reply=await invoke<{json:string}>(android?'java_bridge':'source_browser',android?{payload:JSON.stringify({operation:'localFolder',...request})}:{request:{mode:'localFolder',...request}});
  return JSON.parse(reply.json);
}
async function nativeRead(request:Record<string,unknown>,signal?:AbortSignal) {
  checkBackupCancelled(signal);const requestId=createId();
  const abort=()=>{void native({action:'cancel',directory:request.directory,requestId}).catch(()=>{});};
  signal?.addEventListener('abort',abort,{once:true});
  try{return await native({...request,requestId});}finally{signal?.removeEventListener('abort',abort);}
}
async function nativeFolder():Promise<LocalFolder|null> {
  const selected=await native({action:'pick'});if(!selected.directory)return null;const directory=selected.directory;
  return {name:selected.name,note:'仅访问本次系统授权的目录，关闭页面结束读取会话，重新打开需重新选择。源文件不会被修改。',
    async list(path,signal){localPath(path);checkBackupCancelled(signal);const result=await nativeRead({action:'list',directory,path},signal);checkBackupCancelled(signal);return result.entries;},
    async read(entry,signal){
      localPath(entry.path);fileSize(entry);checkBackupCancelled(signal);
      const opened=await nativeRead({action:'open',directory,path:entry.path,size:entry.size,modified:entry.modified},signal);
      try{
        checkBackupCancelled(signal);if(!Number.isSafeInteger(opened.size)||opened.size<0||opened.size!==entry.size)throw new Error('文件已变化，请刷新后重试');if(opened.size>LOCAL_BOOK_LIMIT)throw new Error('单本文件请小于 50 MB');
        const bytes=new Uint8Array(opened.size);let offset=0;
        while(offset<bytes.length){checkBackupCancelled(signal);const part=await nativeRead({action:'read',directory,file:opened.file},signal);checkBackupCancelled(signal);const raw=atob(part.base64),chunk=Uint8Array.from(raw,c=>c.charCodeAt(0));if(!chunk.length||chunk.length>256*1024||offset+chunk.length>bytes.length)throw new Error('本地文件读取不完整');bytes.set(chunk,offset);offset+=chunk.length;}
        const end=await nativeRead({action:'read',directory,file:opened.file},signal);checkBackupCancelled(signal);if(end.base64)throw new Error('文件在读取期间变化，请刷新后重试');return bytes;
      }finally{await native({action:'closeFile',directory,file:opened.file}).catch(()=>{});}
    },async close(){await native({action:'close',directory});}};
}
export async function pickLocalFolder():Promise<LocalFolder|null> {
  if(isTauri()){
    if(mobile())return nativeFolder();
    const {open}=await import('@tauri-apps/plugin-dialog');const root=await open({directory:true,recursive:true,multiple:false});if(!root)return null;
    const fs=await import('@tauri-apps/plugin-fs');const {join,basename}=await import('@tauri-apps/api/path');let closed=false;
    const resolve=async(path:string[])=>{
      localPath(path);if(closed)throw new Error('目录已关闭');let target=root;
      if((await fs.lstat(root)).isSymlink)throw new Error('不读取符号链接，请选择实际目录');
      for(const name of path){if(/^[A-Za-z]:/.test(root)&&name.includes(':'))throw new Error('文件名包含无效路径');target=await join(target,name);if((await fs.lstat(target)).isSymlink)throw new Error('不读取符号链接，请选择实际目录');}return target;
    };
    return {name:await basename(root),note:'仅访问本次所选目录，不读取符号链接，不修改源文件。',
      async list(path,signal){checkBackupCancelled(signal);const current=await resolve(path),result:LocalFolderEntry[]=[];for(const entry of await fs.readDir(current)){checkBackupCancelled(signal);if(entry.isSymlink||!entry.isDirectory&&!entry.isFile)continue;const child=[...path,entry.name],info=await fs.lstat(await resolve(child));result.push({path:child,name:entry.name,directory:info.isDirectory,size:info.isDirectory?0:info.size,modified:info.mtime?.getTime()||0});}return result;},
      async read(entry,signal){
        fileSize(entry);checkBackupCancelled(signal);const target=await resolve(entry.path),info=await fs.lstat(target);
        if(!info.isFile||info.size!==entry.size||(info.mtime?.getTime()||0)!==entry.modified)throw new Error('文件已变化，请刷新后重试');
        const file=await fs.open(target,{read:true});try{
          const bytes=new Uint8Array(info.size);let offset=0;
          while(offset<bytes.length){checkBackupCancelled(signal);const count=await file.read(bytes.subarray(offset,Math.min(bytes.length,offset+256*1024)));checkBackupCancelled(signal);if(!count)throw new Error('文件读取不完整');offset+=count;}
          const extra=await file.read(new Uint8Array(1)),after=await fs.lstat(await resolve(entry.path));checkBackupCancelled(signal);
          if(extra||after.size!==entry.size||(after.mtime?.getTime()||0)!==entry.modified)throw new Error('文件在读取期间变化，请刷新后重试');return bytes;
        }finally{await file.close();}
      },async close(){closed=true;}};
  }
  return new Promise((resolve,reject)=>{
    const input=document.createElement('input');input.type='file';input.multiple=true;input.setAttribute('webkitdirectory','');input.setAttribute('aria-label','选择本地目录');input.style.display='none';document.body.append(input);
    const finish=()=>input.remove();input.oncancel=()=>{finish();resolve(null);};input.onchange=()=>{try{resolve(input.files?.length?browserLocalFolder(Array.from(input.files)):null);}catch(error){reject(error);}finally{finish();}};input.click();
  });
}
