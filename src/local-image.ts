export const LOCAL_IMAGE_BYTES=5*1024*1024;
const dimensionLimit=4096;
export function imageType(bytes:Uint8Array):string {
  if([137,80,78,71,13,10,26,10].every((value,index)=>bytes[index]===value))return 'png';
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'jpeg';
  if(bytes.length>=12&&String.fromCharCode(...bytes.subarray(0,4))==='RIFF'&&String.fromCharCode(...bytes.subarray(8,12))==='WEBP')return 'webp';
  throw new Error('请选择有效的 PNG、JPEG 或 WebP 图片');
}

export function localImageData(bytes:Uint8Array):string {
  if(!bytes.length||bytes.length>LOCAL_IMAGE_BYTES)throw new Error('请选择非空图片，且不超过 5 MB');
  const type=imageType(bytes);let binary='';
  for(let offset=0;offset<bytes.length;offset+=32768)binary+=String.fromCharCode(...bytes.subarray(offset,offset+32768));
  return 'data:image/'+type+';base64,'+btoa(binary);
}

export function decodeLocalImage(data:string,signal?:AbortSignal):Promise<HTMLImageElement>{
  return new Promise((resolve,reject)=>{
    const image=new Image();
    const finish=(error?:Error)=>{
      clearTimeout(timer);signal?.removeEventListener('abort',cancel);image.onload=null;image.onerror=null;
      if(error){image.removeAttribute?.('src');reject(error);}else resolve(image);
    };
    const cancel=()=>finish(new DOMException('已取消选择图片','AbortError'));
    const timer=setTimeout(()=>finish(new Error('读取图片超时，请重新选择')),15000);
    image.onload=()=>finish(image.naturalWidth>0&&image.naturalHeight>0&&image.naturalWidth<=dimensionLimit&&image.naturalHeight<=dimensionLimit?undefined:new Error('图片宽和高均不能超过 4096 像素'));
    image.onerror=()=>finish(new Error('无法读取图片，请选择其他图片'));
    if(signal?.aborted){cancel();return;}signal?.addEventListener('abort',cancel,{once:true});image.src=data;
  });
}
