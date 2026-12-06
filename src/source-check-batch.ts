import type {SourceCheckTarget} from './source-check-model';
import {checkSource} from './source-management';
import {sourceCheckConcurrency,validateSourceCheckOptions,type SourceCheckOptions} from './source-check-options';
import {checkSourceCancelled} from './source-trace';
import {saveSourceCheck} from './storage';

export async function checkSourceBatch(targets:SourceCheckTarget[],keyword:string,settings:SourceCheckOptions,signal:AbortSignal,events:{
  stage:(target:SourceCheckTarget,text:string)=>void;
  result:(target:SourceCheckTarget,written:boolean,message:string,finished:number)=>Promise<void>;
}){
  const options=validateSourceCheckOptions(settings),controller=new AbortController(),abort=()=>controller.abort();
  checkSourceCancelled(signal);signal.addEventListener('abort',abort,{once:true});
  let index=0,saved=0,skipped=0,finished=0,failed=false,failure:unknown,resultQueue=Promise.resolve();
  const worker=async()=>{
    try{
      while(index<targets.length&&!controller.signal.aborted){
        const target=targets[index++];
        const result=await checkSource(target.source,keyword,options,{signal:controller.signal},text=>events.stage(target,text));
        checkSourceCancelled(controller.signal);
        const written=await saveSourceCheck(target,result,controller.signal);
        checkSourceCancelled(controller.signal);if(written)saved++;else skipped++;const count=++finished;
        const notify=resultQueue.then(async()=>{checkSourceCancelled(controller.signal);await events.result(target,written,result.checkResult?.message||'',count);});
        resultQueue=notify.catch(()=>{});await notify;
      }
    }catch(error){if(!controller.signal.aborted){failed=true;failure=error;controller.abort();}}
  };
  try{
    await Promise.all(Array.from({length:Math.min(sourceCheckConcurrency(options),targets.length)},worker));
    if(failed)throw failure;checkSourceCancelled(signal);
    return {saved,skipped};
  }finally{signal.removeEventListener('abort',abort);}
}
