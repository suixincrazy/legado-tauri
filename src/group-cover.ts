import {LOCAL_IMAGE_BYTES,decodeLocalImage,imageType,localImageData} from './local-image';
export const GROUP_COVER_BYTES=LOCAL_IMAGE_BYTES;
export function validateGroupCover(value:unknown):void {
  if(value===undefined||value==='')return;
  if(typeof value!=='string'||value.length>4*Math.ceil(GROUP_COVER_BYTES/3)+32)throw new Error('分组封面不能超过 5 MB');
  const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if(!match||match[2].length%4)throw new Error('分组封面格式无效');
  let raw:string;try{raw=atob(match[2]);}catch{throw new Error('分组封面格式无效');}
  if(!raw.length||raw.length>GROUP_COVER_BYTES)throw new Error('分组封面不能超过 5 MB');
  if(imageType(Uint8Array.from(raw.slice(0,12),value=>value.charCodeAt(0)))!==match[1])throw new Error('分组封面格式与内容不符');
}
export async function prepareGroupCover(bytes:Uint8Array,signal?:AbortSignal):Promise<string> {
  const data=localImageData(bytes);
  await decodeLocalImage(data,signal);
  return data;
}
