import {defaultFilenameMetadata,filenameStem,validateFilenameRule,type FilenameMetadata,type FilenamePreview} from './filename-rule-model';
export * from './filename-rule-model';

export function checkFilenameCancelled(signal?:AbortSignal){if(signal?.aborted)throw new DOMException('已取消','AbortError');}
async function evaluate(src:string,script:string,signal?:AbortSignal):Promise<FilenameMetadata> {
  checkFilenameCancelled(signal);
  if(typeof Worker==='undefined')return (await import('./filename-rule-runtime')).runFilenameScript(src,script);
  const worker=new Worker(new URL('./filename-rule.worker.ts',import.meta.url),{type:'module'});
  return new Promise((resolve,reject)=>{
    let done=false;
    const finish=(error?:Error,value?:FilenameMetadata)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);worker.terminate();error?reject(error):resolve(value!);};
    const abort=()=>finish(new DOMException('已取消','AbortError'));
    const timer=setTimeout(()=>finish(new Error('脚本预览或执行超时')),5000);
    worker.onmessage=event=>event.data.error?finish(new Error(event.data.error)):finish(undefined,event.data.value);
    worker.onerror=()=>finish(new Error('文件名脚本无法运行'));
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted)abort();else worker.postMessage({src,script});
  });
}
export async function previewFilename(filename:string,script:string,signal?:AbortSignal):Promise<FilenamePreview> {
  checkFilenameCancelled(signal);
  const src=filenameStem(filename),fallback={...defaultFilenameMetadata(filename),src,custom:false};
  if(!script.trim())return fallback;
  try{
    validateFilenameRule(script);
    if(src.length>1024)throw new Error('文件名过长');
    const value=await evaluate(src,script,signal);checkFilenameCancelled(signal);
    if(!value.name)return {...fallback,warning:'脚本未给出有效书名，已使用默认解析'};
    return {...value,src,custom:true};
  }catch(error){checkFilenameCancelled(signal);return {...fallback,warning:`${error instanceof Error?error.message:'脚本执行失败'}，已使用默认解析`};}
}
