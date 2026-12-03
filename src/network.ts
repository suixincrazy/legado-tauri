import { invoke, isTauri } from '@tauri-apps/api/core';
import {createId} from './model';
export type TextRequest = { url: string; method?: string; headers?: Record<string, string>; body?: string; charset?: string; sourceKey?: string; cookieJar?: boolean; responseHex?: boolean; redirect?: 'manual' };
const responseBody = (bytes: Uint8Array, request: TextRequest, charset = 'utf-8') => request.responseHex ? Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('') : new TextDecoder(request.charset || charset).decode(bytes);
export async function fetchText(request: TextRequest,signal?:AbortSignal): Promise<{ url: string; body: string; status?: number; headers?: Record<string, string>; setCookies?:string[] }> {
  const cancelled=()=>{if(signal?.aborted)throw new DOMException('加载已停止','AbortError');};cancelled();
  const url = new URL(request.url);
  if (url.protocol === 'data:') {
    const match = /^data:([^,]*),([\s\S]*)$/i.exec(request.url);
    if (!match) throw new Error('无效的 data URI');
    const bytes = /;base64$/i.test(match[1]) ? Uint8Array.from(atob(decodeURIComponent(match[2])), char => char.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(match[2]));
    if (bytes.length > 20 * 1024 * 1024) throw new Error('Response exceeds 20 MiB');
    return { url: request.url, body: responseBody(bytes, request, /charset=([^;]+)/i.exec(match[1])?.[1]), status: 200, headers: {} };
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('地址必须以 http 或 https 开头');
  if (isTauri()) {
    if(!signal)return invoke('fetch_text',{request});
    const id=createId();let stop:Promise<unknown>|undefined;
    const abort=()=>{stop=invoke('text_request_control',{operation:'cancel',id}).catch(()=>{});};
    try{
      await invoke('text_request_control',{operation:'prepare',id});signal.addEventListener('abort',abort,{once:true});cancelled();
      const response=await invoke<Awaited<ReturnType<typeof fetchText>>>('fetch_text',{request:{...request,requestId:id}});cancelled();return response;
    }catch(error){cancelled();throw error;}
    finally{signal.removeEventListener('abort',abort);await stop;await invoke('text_request_control',{operation:'discard',id}).catch(()=>{});}
  }
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 30000);
  const abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});
  let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
  try {
    cancelled();
    const response = await fetch(request.url, { method: request.method || 'GET', headers: request.headers, body: request.body, signal: controller.signal, ...(request.cookieJar===false?{credentials:'omit' as const}:{}), ...(request.redirect?{redirect:request.redirect}:{}) });
    if(response.type==='opaqueredirect')throw new Error('浏览器无法读取此重定向，请使用安装版');
    const charset = /charset=["']?([^;"']+)/i.exec(response.headers.get('content-type') || '')?.[1];
    reader=response.body?.getReader();const chunks:Uint8Array[]=[];let size=0;
    if(reader)while(true){cancelled();const next=await reader.read();if(next.done)break;size+=next.value.length;if(size>20*1024*1024)throw new Error('Response exceeds 20 MiB');chunks.push(next.value);}
    else {const bytes=new Uint8Array(await response.arrayBuffer());size=bytes.length;if(size>20*1024*1024)throw new Error('Response exceeds 20 MiB');chunks.push(bytes);}
    cancelled();const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    return { url: response.url||request.url, body: responseBody(bytes, request, charset), status: response.status, headers: Object.fromEntries(response.headers) };
  } catch(error){cancelled();throw error;}
  finally { clearTimeout(timer);signal?.removeEventListener('abort',abort);if(reader){await reader.cancel().catch(()=>{});reader.releaseLock();} }
}
