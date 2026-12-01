import {expect,it} from 'vitest';
import {strToU8,zipSync} from 'fflate';
import {inspectZip,extractZipEntry,extractBookMember,zipCrc32} from './local-zip-runtime';
import {ZIP_FILE_LIMIT,ZIP_MEMBER_LIMIT,ZIP_TOTAL_LIMIT,zipPath} from './local-zip-model';

const body=strToU8('\uFEFF第一章\r\nPublic ZIP original.');
const make=(files:Record<string,Uint8Array>={'Dir 中文%/Same.txt':body},level:0|6=6)=>zipSync(files,{level});
const view=(bytes:Uint8Array)=>new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
const central=(bytes:Uint8Array)=>view(bytes).getUint32(bytes.length-6,true);
const mutate=(change:(v:DataView,c:number)=>void)=>{const bytes=make();change(view(bytes),central(bytes));return bytes;};
const read=(bytes:Uint8Array,index=0)=>{const e=inspectZip(bytes)[index];return extractZipEntry(bytes.subarray(e.offset,e.offset+e.compressedSize),e);};

it('lists literal Unicode and percent paths, stored/deflated bytes and preserves source data',()=>{
  for(const level of [0,6] as const){const bytes=make({'A/同名 %.txt':body,'B/同名 %.txt':body},level),before=bytes.slice(),items=inspectZip(bytes);expect(items.map(e=>e.path)).toEqual([['A','同名 %.txt'],['B','同名 %.txt']]);expect(items.every(e=>!e.blocked)).toBe(true);expect(Array.from(read(bytes))).toEqual(Array.from(body));expect(Array.from(read(bytes,1))).toEqual(Array.from(body));expect(bytes).toEqual(before);}
  expect(zipCrc32(strToU8('123456789'))).toBe(0xcbf43926);
});
it('accepts an empty archive and data descriptors but rejects mismatched descriptors',()=>{
  expect(inspectZip(make({}))).toEqual([]);
  const original=make(),c=central(original),e=inspectZip(original)[0],bytes=new Uint8Array(original.length+16);bytes.set(original.subarray(0,c));bytes.set(original.subarray(c),c+16);
  const v=view(bytes);v.setUint16(6,v.getUint16(6,true)|8,true);v.setUint16(c+24,v.getUint16(c+24,true)|8,true);for(const at of [14,18,22])v.setUint32(at,0,true);
  v.setUint32(c,0x08074b50,true);v.setUint32(c+4,e.crc,true);v.setUint32(c+8,e.compressedSize,true);v.setUint32(c+12,e.size,true);v.setUint32(bytes.length-6,c+16,true);
  expect(Array.from(read(bytes))).toEqual(Array.from(body));v.setUint32(c+4,1,true);expect(()=>inspectZip(bytes)).toThrow('损坏');
});
it('rejects split volumes, ZIP64, excessive counts, size and total declarations before extraction',()=>{
  const split=make();view(split).setUint16(split.length-18,1,true);expect(()=>inspectZip(split)).toThrow('分卷');
  const zip64=make();view(zip64).setUint16(zip64.length-12,65535,true);view(zip64).setUint16(zip64.length-14,65535,true);expect(()=>inspectZip(zip64)).toThrow('ZIP64');
  const count=make();view(count).setUint16(count.length-12,1001,true);view(count).setUint16(count.length-14,1001,true);expect(()=>inspectZip(count)).toThrow('1000');
  expect(()=>inspectZip(new Uint8Array(ZIP_FILE_LIMIT+1))).toThrow('50 MB');
  const large=mutate((v,c)=>{v.setUint32(22,ZIP_MEMBER_LIMIT+1,true);v.setUint32(c+24,ZIP_MEMBER_LIMIT+1,true);});expect(inspectZip(large)[0].blocked).toContain('大小限制');
  const total=mutate((v,c)=>{v.setUint32(22,ZIP_TOTAL_LIMIT+1,true);v.setUint32(c+24,ZIP_TOTAL_LIMIT+1,true);});expect(()=>inspectZip(total)).toThrow('总量');
});
it('blocks encrypted/unsupported/symlink entries without hiding unaffected books',()=>{
  for(const [change,reason] of [
    [(v:DataView,c:number)=>{v.setUint16(6,0x801,true);v.setUint16(c+8,0x801,true);},'加密'],
    [(v:DataView,c:number)=>{v.setUint16(8,99,true);v.setUint16(c+10,99,true);},'压缩方式'],
    [(v:DataView,c:number)=>v.setUint32(c+38,0xa1ff0000,true),'符号链接'],
  ] as const){const bytes=mutate(change);expect(inspectZip(bytes)[0].blocked).toContain(reason);expect(()=>read(bytes)).toThrow(reason);}
});
it('rejects unsafe paths and duplicated or overlapping members without filesystem extraction',()=>{
  for(const name of ['/abs.txt','../up.txt','a/../up.txt','a//b.txt','a\\b.txt','C:/drive.txt','x\u0000.txt','a:stream.txt']){expect(()=>zipPath(name)).toThrow();expect(inspectZip(make({[name]:body}))[0].blocked).toContain('路径');}
  const repeated=make({'A.txt':body,'B.txt':body}),v=view(repeated),c=central(repeated),second=c+46+v.getUint16(c+28,true)+v.getUint16(c+30,true)+v.getUint16(c+32,true),local=v.getUint32(second+42,true);
  repeated[second+46]=65;repeated[local+30]=65;expect(()=>inspectZip(repeated)).toThrow('重复');
  const overlap=make({'A.txt':body,'B.txt':body}),w=view(overlap),start=central(overlap),next=start+46+w.getUint16(start+28,true)+w.getUint16(start+30,true)+w.getUint16(start+32,true);
  w.setUint32(next+42,0,true);expect(()=>inspectZip(overlap)).toThrow('损坏');
});
it('checks central/local headers, truncated data, CRC and actual inflated sizes',()=>{
  const bytes=make();expect(()=>inspectZip(bytes.subarray(0,bytes.length-1))).toThrow();
  expect(()=>inspectZip(mutate((v,c)=>v.setUint32(c+24,1,true)))).toThrow();
  const crc=mutate((v,c)=>{v.setUint32(14,123,true);v.setUint32(c+16,123,true);});expect(()=>read(crc)).toThrow('CRC');
  const small=mutate((v,c)=>{v.setUint32(22,1,true);v.setUint32(c+24,1,true);});expect(()=>read(small)).toThrow('超过声明');
  const big=mutate((v,c)=>{v.setUint32(22,body.length+1,true);v.setUint32(c+24,body.length+1,true);});expect(()=>read(big)).toThrow('与声明不符');
  const bad=make();const e=inspectZip(bad)[0];bad[e.offset]=0xff;expect(()=>read(bad)).toThrow('解压失败');
});
it('bounds deceptive deflate expansion and validates every EPUB member before text parsing',()=>{
  const bomb=make({'Bomb.txt':new Uint8Array(2*1024*1024)});const v=view(bomb),c=central(bomb);v.setUint32(22,10,true);v.setUint32(c+24,10,true);expect(()=>read(bomb)).toThrow('超过声明');
  const inner=make({'META-INF/container.xml':strToU8('<container/>'),'book.opf':body}),outer=make({'Book.epub':inner}),entry=inspectZip(outer)[0];
  const result=extractBookMember(outer.subarray(entry.offset,entry.offset+entry.compressedSize),entry);expect(Array.from(result.bytes)).toEqual(Array.from(inner));expect(Array.from(result.epubFiles!['book.opf'])).toEqual(Array.from(body));
  const damaged=inner.slice();view(damaged).setUint32(14,1,true);view(damaged).setUint32(central(damaged)+16,1,true);const nested=make({'Bad.epub':damaged}),e=inspectZip(nested)[0];expect(()=>extractBookMember(nested.subarray(e.offset,e.offset+e.compressedSize),e)).toThrow('CRC');
});
