import {fetchText} from './network';
import {rssImageUrl} from './rss-presentation';

export async function loadRssImage(url:string,signal:AbortSignal){
  const address=rssImageUrl(url);if(!address)throw new Error('文章图片地址无效');
  const response=await fetchText({url:address,responseHex:true,cookieJar:false},signal);
  if(signal.aborted)throw new DOMException('加载已停止','AbortError');
  if(response.status!==undefined&&(response.status<200||response.status>=300))throw new Error('文章图片加载失败');
  const mime=response.headers?.['content-type']?.split(';')[0].trim().toLowerCase();
  if(!mime||!/^image\/(png|jpeg|gif|webp|avif)$/.test(mime)||!response.body.length||response.body.length>8*1024*1024||response.body.length%2||!/^[\da-f]+$/i.test(response.body))throw new Error('文章图片格式或大小无效');
  const bytes=new Uint8Array(response.body.length/2);for(let i=0;i<bytes.length;i++)bytes[i]=parseInt(response.body.slice(i*2,i*2+2),16);
  return new Blob([bytes],{type:mime});
}
