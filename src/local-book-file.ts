import CryptoJS from 'crypto-js';
import type {Book} from './model';

export type OriginalBookFile={name:string;size:number;sha256:string;base64:string};
const LIMIT=50*1024*1024;
export const bookFileSha256=(bytes:Uint8Array)=>{
  const hash=CryptoJS.algo.SHA256.create();
  for(let start=0;start<bytes.length;start+=65536){
    const chunk=bytes.subarray(start,start+65536),words:number[]=[];
    for(let i=0;i<chunk.length;i++)words[i>>>2]=(words[i>>>2]||0)|(chunk[i]<<(24-(i%4)*8));
    hash.update(CryptoJS.lib.WordArray.create(words,chunk.length));
  }
  return hash.finalize().toString();
};
export function retainBookFile(bytes:Uint8Array,name:string):OriginalBookFile {
  let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
  return {name,size:bytes.length,sha256:bookFileSha256(bytes),base64:btoa(binary)};
}
export function originalBookBytes(book:Pick<Book,'kind'|'originalFile'>):Uint8Array {
  if(book.kind==='online')throw new Error('在线书籍没有本地原始文件，可使用导出已缓存正文');
  const file=book.originalFile;
  if(!file)throw new Error('此书未保存原始文件，请重新导入原 TXT 或 EPUB 后上传');
  if(typeof file.name!=='string'||!['txt','epub'].includes(book.kind)||!Number.isSafeInteger(file.size)||file.size<=0||file.size>LIMIT||typeof file.base64!=='string'||file.base64.length!==4*Math.ceil(file.size/3)||!/^[a-f0-9]{64}$/.test(file.sha256))throw new Error('本地原始文件信息无效');
  let bytes:Uint8Array;
  try{const binary=atob(file.base64);bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);}catch{throw new Error('本地原始文件损坏');}
  if(bytes.length!==file.size||bookFileSha256(bytes)!==file.sha256)throw new Error('本地原始文件校验失败');
  if(book.kind==='epub'&&(bytes[0]!==0x50||bytes[1]!==0x4b))throw new Error('本地原始文件不是 EPUB');
  return bytes;
}
