import {invoke,isTauri} from '@tauri-apps/api/core';
import {checkBackupCancelled} from './backup-transport';
import {ZIP_FILE_LIMIT} from './local-zip-model';

export type ZipSource={name:string;read:(signal:AbortSignal,progress:(bytes:number)=>void)=>Promise<Uint8Array>};
const chunkSize=256*1024;
const checkSize=(size:number,limit:number)=>{if(!Number.isSafeInteger(size)||size<0||size>limit)throw new Error('ZIP 文件请不超过 '+limit/1024/1024+' MB');};
export function browserZipSource(file:File,limit=ZIP_FILE_LIMIT):ZipSource {
  checkSize(file.size,limit);
  return {name:file.name,async read(signal,progress){
    checkBackupCancelled(signal);const bytes=new Uint8Array(file.size);
    for(let at=0;at<bytes.length;at+=chunkSize){checkBackupCancelled(signal);const part=new Uint8Array(await file.slice(at,at+chunkSize).arrayBuffer());checkBackupCancelled(signal);if(part.length!==Math.min(chunkSize,bytes.length-at))throw new Error('ZIP 文件读取不完整');bytes.set(part,at);progress(at+part.length);}return bytes;
  }};
}
export async function pickZipSource(limit=ZIP_FILE_LIMIT):Promise<ZipSource|null> {
  if(isTauri()){
    const {open}=await import('@tauri-apps/plugin-dialog');let path:string|null;
    try{path=await open({multiple:false,filters:[{name:'ZIP',extensions:['zip']}]});}
    catch(error){if(String(error).includes('File picker cancelled'))return null;throw error;}
    if(!path)return null;const selected=path;
    let name:string;
    if(/Android/i.test(navigator.userAgent)){
      const value=await invoke<{json:string}>('java_bridge',{payload:JSON.stringify({operation:'zipFileName',uri:selected})});name=JSON.parse(value.json).name;
    }else{name=decodeURIComponent(selected).split(/[\\/]/).pop()||'archive.zip';}
    if(typeof name!=='string'||!name||name.length>1024||/[\\/\u0000-\u001f\u007f]/.test(name))throw new Error('ZIP 文件名无效');
    return {name,async read(signal,progress){
      checkBackupCancelled(signal);const fs=await import('@tauri-apps/plugin-fs'),file=await fs.open(selected,{read:true});
      const abort=()=>{void file.close().catch(()=>{});};signal.addEventListener('abort',abort,{once:true});
      try{
        checkBackupCancelled(signal);const parts:Uint8Array[]=[];let total=0;
        while(true){
          checkBackupCancelled(signal);const part=new Uint8Array(Math.min(chunkSize,limit-total+1)),count=await file.read(part);checkBackupCancelled(signal);
          if(!count)break;total+=count;checkSize(total,limit);parts.push(part.subarray(0,count));progress(total);
        }
        const bytes=new Uint8Array(total);let at=0;for(const part of parts){bytes.set(part,at);at+=part.length;}return bytes;
      }finally{signal.removeEventListener('abort',abort);await file.close().catch(()=>{});}
    }};
  }
  return new Promise((resolve,reject)=>{
    const input=document.createElement('input');input.type='file';input.accept='.zip';input.setAttribute('aria-label','选择本地 ZIP');input.style.display='none';document.body.append(input);
    input.oncancel=()=>{input.remove();resolve(null);};input.onchange=()=>{try{resolve(input.files?.length?browserZipSource(input.files[0],limit):null);}catch(error){reject(error);}finally{input.remove();}};input.click();
  });
}
