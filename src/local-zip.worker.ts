import {inspectZip,extractBookMember,type ZipEntry} from './local-zip-runtime';
import {bookFileSha256} from './local-book-file';
self.onmessage=(event:MessageEvent<{action:'inspect'|'extract';bytes:Uint8Array;entry?:ZipEntry}>)=>{
  try{
    const {action,bytes,entry}=event.data;
    if(action==='inspect')self.postMessage({value:{entries:inspectZip(bytes),sha256:bookFileSha256(bytes)}});
    else {
      const value=extractBookMember(bytes,entry!);
      (self.postMessage as (value:unknown,transfer:Transferable[])=>void)({value},[value.bytes.buffer as ArrayBuffer,...Object.values(value.epubFiles||{}).map(b=>b.buffer as ArrayBuffer)]);
    }
  }catch(error){self.postMessage({error:error instanceof Error?error.message:'ZIP 读取失败'});}
};
