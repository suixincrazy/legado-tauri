import {Inflate} from 'fflate';
import {ICON_PACK_ZIP_LIMIT,ZIP_FILE_LIMIT,ZIP_MEMBER_LIMIT,ZIP_TOTAL_LIMIT,ZIP_ENTRY_LIMIT,zipPath} from './local-zip-model';
import {LOCAL_IMAGE_BYTES} from './local-image';

export type ZipEntry={index:number;name:string;path:string[];size:number;compressedSize:number;offset:number;crc:number;method:number;directory:boolean;blocked?:string};
const table=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function crcStep(bytes:Uint8Array,value:number){for(const byte of bytes)value=table[(value^byte)&255]^(value>>>8);return value;}
export const zipCrc32=(bytes:Uint8Array)=>(crcStep(bytes,0xffffffff)^0xffffffff)>>>0;
const fail=(text='ZIP 结构损坏或读取不完整'):never=>{throw new Error(text);};
export function inspectZip(bytes:Uint8Array,limits={member:ZIP_MEMBER_LIMIT,total:ZIP_TOTAL_LIMIT},maxEntries=ZIP_ENTRY_LIMIT):ZipEntry[] {
  if(bytes.length>ZIP_FILE_LIMIT)fail('ZIP 文件请不超过 50 MB');
  if(bytes.length<22)fail();
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=(at:number)=>view.getUint16(at,true),u32=(at:number)=>view.getUint32(at,true);
  let end=-1;
  for(let at=bytes.length-22;at>=Math.max(0,bytes.length-65557);at--)if(u32(at)===0x06054b50&&at+22+u16(at+20)===bytes.length){end=at;break;}
  if(end<0)fail();
  if(u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10))fail('暂不支持分卷 ZIP');
  const count=u16(end+10),length=u32(end+12),start=u32(end+16);
  if(count===65535||length===0xffffffff||start===0xffffffff||end>=20&&u32(end-20)===0x07064b50)fail('暂不支持 ZIP64');
  if(count>maxEntries)fail('ZIP 成员超过 '+maxEntries+' 项');
  if(start+length!==end)fail();
  const entries:ZipEntry[]=[],paths=new Set<string>(),regions:{start:number;end:number}[]=[];let at=start,total=0;
  for(let index=0;index<count;index++){
    if(at+46>end||u32(at)!==0x02014b50)fail();
    const flags=u16(at+8),method=u16(at+10),crc=u32(at+16),compressedSize=u32(at+20),size=u32(at+24),nameLength=u16(at+28),extraLength=u16(at+30),commentLength=u16(at+32),disk=u16(at+34),attributes=u32(at+38),local=u32(at+42),next=at+46+nameLength+extraLength+commentLength;
    if(next>end||!nameLength)fail();
    if(disk)fail('暂不支持分卷 ZIP');
    if([compressedSize,size,local].includes(0xffffffff))fail('暂不支持 ZIP64');
    total+=size;if(total>limits.total)fail('ZIP 解压总量超过限制');
    const rawName=bytes.subarray(at+46,at+46+nameLength),extrasEnd=at+46+nameLength+extraLength;let name='';
    for(let extra=at+46+nameLength;extra<extrasEnd;){
      if(extra+4>extrasEnd)fail();const id=u16(extra),len=u16(extra+2),data=extra+4;extra=data+len;if(extra>extrasEnd)fail();
      if(id===1)fail('暂不支持 ZIP64');
      if(id===0x7075&&len>=5&&bytes[data]===1&&u32(data+1)===zipCrc32(rawName)){
        try{name=new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(data+5,extra));}catch{fail('ZIP 文件名编码损坏');}
      }
    }
    if(!name)try{name=new TextDecoder('utf-8',{fatal:true}).decode(rawName);}catch{
      if(flags&0x800)fail('ZIP 文件名编码损坏');
      try{name=new TextDecoder('gb18030',{fatal:true}).decode(rawName);}catch{fail('ZIP 文件名编码不受支持');}
    }
    const directory=name.endsWith('/'),literal=directory?name.slice(0,-1):name;let path:string[]=[],blocked:string|undefined;
    try{path=zipPath(literal);}catch{blocked='成员路径无效，无法导入';}
    if(paths.has(literal))fail('ZIP 包含重复成员路径');paths.add(literal);
    const mode=(attributes>>>16)&0xf000;
    if(mode&&mode!==0x8000&&mode!==0x4000)blocked='不读取符号链接或特殊文件';
    if(mode===0x4000&&!directory||directory&&size)blocked='成员目录信息无效';
    if(flags&(1|0x40))blocked='暂不支持加密成员';
    else if(flags&~(2|4|8|0x800))blocked='此 ZIP 成员标志不受支持';
    if(method!==0&&method!==8)blocked='此压缩方式不受支持';
    if(size>limits.member)blocked='成员解压后超过大小限制';
    if(local+30>start||u32(local)!==0x04034b50||u16(local+6)!==flags||u16(local+8)!==method)fail();
    const localName=u16(local+26),localExtra=u16(local+28),offset=local+30+localName+localExtra;
    if(localName!==nameLength||offset+compressedSize>start||rawName.some((b,i)=>bytes[local+30+i]!==b))fail();
    if(!(flags&8)){
      if(u32(local+14)!==crc||u32(local+18)!==compressedSize||u32(local+22)!==size)fail();
    }else if([14,18,22].some((p,i)=>u32(local+p)!==0&&u32(local+p)!==[crc,compressedSize,size][i]))fail();
    let regionEnd=offset+compressedSize;
    if(flags&8){
      if(regionEnd+12>start)fail();const descriptor=u32(regionEnd)===0x08074b50?regionEnd+4:regionEnd;
      if(descriptor+12>start||u32(descriptor)!==crc||u32(descriptor+4)!==compressedSize||u32(descriptor+8)!==size)fail();regionEnd=descriptor+12;
    }
    if(method===0&&!(flags&1)&&compressedSize!==size)fail();
    regions.push({start:local,end:regionEnd});entries.push({index,name:literal,path,size,compressedSize,offset,crc,method,directory,blocked});at=next;
  }
  if(at!==end)fail();
  regions.sort((a,b)=>a.start-b.start);for(let i=1;i<regions.length;i++)if(regions[i].start<regions[i-1].end)fail('ZIP 成员范围重叠');
  return entries;
}
export function extractZipEntry(compressed:Uint8Array,entry:ZipEntry):Uint8Array {
  if(entry.blocked)fail(entry.blocked);
  if(entry.directory||entry.size>ZIP_MEMBER_LIMIT||compressed.length!==entry.compressedSize)fail('ZIP 成员信息无效');
  const output=new Uint8Array(entry.size);let written=0,crc=0xffffffff;
  const accept=(part:Uint8Array)=>{if(written+part.length>entry.size)fail('成员实际解压大小超过声明');output.set(part,written);written+=part.length;crc=crcStep(part,crc);};
  try{
    if(entry.method===0)accept(compressed);
    else if(entry.method===8){
      const inflate=new Inflate(part=>accept(part));
      // Small compressed chunks bound transient inflation even when a header lies.
      for(let at=0;at<compressed.length;at+=1024)inflate.push(compressed.subarray(at,at+1024),at+1024>=compressed.length);
      if(!compressed.length)inflate.push(compressed,true);
    }else fail('此压缩方式不受支持');
  }catch(error){throw new Error(`ZIP 成员解压失败：${error instanceof Error?error.message:String(error)}`);}
  if(written!==entry.size)fail('成员实际解压大小与声明不符');
  if(((crc^0xffffffff)>>>0)!==entry.crc)fail('ZIP 成员 CRC 校验失败');
  return output;
}
export function extractIconImages(bytes:Uint8Array){
  if(!bytes.length||bytes.length>ICON_PACK_ZIP_LIMIT)fail('图集 ZIP 不能为空且请不超过 16 MB');
  const entries=inspectZip(bytes,{member:LOCAL_IMAGE_BYTES,total:32*1024*1024},64);
  const images:{name:string;bytes:Uint8Array}[]=[];
  for(const entry of entries){
    if(entry.blocked)fail(entry.blocked);
    if(entry.directory||entry.path[0]==='__MACOSX'||entry.path.at(-1)?.startsWith('._')||!/\.(png|jpe?g|webp)$/i.test(entry.name))continue;
    images.push({name:entry.name,bytes:extractZipEntry(bytes.subarray(entry.offset,entry.offset+entry.compressedSize),entry)});
  }
  if(!images.length)fail('图集内没有 PNG、JPEG 或 WebP 图片');
  return images;
}
export function extractBookMember(compressed:Uint8Array,entry:ZipEntry):{bytes:Uint8Array;epubFiles?:Record<string,Uint8Array>} {
  const bytes=extractZipEntry(compressed,entry);
  if(!/\.epub$/i.test(entry.name))return {bytes};
  const members=inspectZip(bytes,{member:30*1024*1024,total:150*1024*1024}),epubFiles:Record<string,Uint8Array>=Object.create(null);
  for(const member of members){if(member.blocked)fail(`EPUB ${member.blocked}`);if(!member.directory)epubFiles[member.name]=extractZipEntry(bytes.subarray(member.offset,member.offset+member.compressedSize),member);}
  return {bytes,epubFiles};
}
