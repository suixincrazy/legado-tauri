export const GROUP_COVER_BYTES=5*1024*1024;
const dimensionLimit=4096;
function imageType(bytes:Uint8Array):string {
  if([137,80,78,71,13,10,26,10].every((value,index)=>bytes[index]===value))return 'png';
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'jpeg';
  if(bytes.length>=12&&String.fromCharCode(...bytes.subarray(0,4))==='RIFF'&&String.fromCharCode(...bytes.subarray(8,12))==='WEBP')return 'webp';
  throw new Error('请选择有效的 PNG、JPEG 或 WebP 图片');
}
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
  if(!bytes.length||bytes.length>GROUP_COVER_BYTES)throw new Error('分组封面需为非空图片，且不超过 5 MB');
  const type=imageType(bytes);let binary='';
  for(let offset=0;offset<bytes.length;offset+=32768)binary+=String.fromCharCode(...bytes.subarray(offset,offset+32768));
  const data=`data:image/${type};base64,${btoa(binary)}`;
  await new Promise<void>((resolve,reject)=>{
    const image=new Image();
    const finish=(error?:Error)=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel);image.onload=null;image.onerror=null;image.src='';error?reject(error):resolve();};
    const cancel=()=>finish(new DOMException('已取消选择封面','AbortError'));
    const timer=setTimeout(()=>finish(new Error('读取图片超时，请重新选择')),15000);
    image.onload=()=>finish(image.naturalWidth>0&&image.naturalHeight>0&&image.naturalWidth<=dimensionLimit&&image.naturalHeight<=dimensionLimit?undefined:new Error('图片宽和高均不能超过 4096 像素'));
    image.onerror=()=>finish(new Error('无法读取图片，请选择其他封面'));
    if(signal?.aborted){cancel();return;}signal?.addEventListener('abort',cancel,{once:true});image.src=data;
  });
  return data;
}
