import {strToU8} from 'fflate';

// Backup values are JSON data. Share immutable strings while isolating every container.
export function copyBackupData(value:any):any {
  return Array.isArray(value)?value.map(copyBackupData):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,item])=>[key,copyBackupData(item)])):value;
}

export function backupJsonBytes(value:unknown):Uint8Array {
  const chunks:Uint8Array[]=[];let pending='',size=0;
  const flush=()=>{if(pending){const bytes=strToU8(pending);chunks.push(bytes);size+=bytes.length;pending='';}};
  const append=(text:string)=>{pending+=text;if(pending.length>=32768)flush();};
  const write=(item:any):void=>{
    if(typeof item==='string'){
      append('"');
      for(let start=0;start<item.length;){
        let end=Math.min(start+32768,item.length);
        if(end<item.length&&item.charCodeAt(end-1)>=0xd800&&item.charCodeAt(end-1)<=0xdbff)end--;
        append(JSON.stringify(item.slice(start,end)).slice(1,-1));start=end;
      }
      append('"');
    }else if(Array.isArray(item)){
      append('[');for(let i=0;i<item.length;i++){if(i)append(',');write(item[i]);}append(']');
    }else if(item&&typeof item==='object'){
      append('{');let first=true;
      for(const [key,entry]of Object.entries(item)){
        if(entry===undefined)continue;
        if(!first)append(',');first=false;append(JSON.stringify(key));append(':');write(entry);
      }
      append('}');
    }else append(JSON.stringify(item)??'null');
  };
  write(value);flush();
  const bytes=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  return bytes;
}
