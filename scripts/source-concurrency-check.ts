import type {Source} from '../src/model';
import {checkSourceBatch} from '../src/source-check-batch';
import {defaultSourceCheckOptions,SOURCE_CHECK_OPTIONS_KEY} from '../src/source-check-options';
import {backupData,restoreData,saveSources,sourceCheckTargets,all,remove,saveSourceCheckOptions,sourceCheckOptions,put} from '../src/storage';

export async function checkSourceConcurrency(){
  const original=await backupData(),fetchBefore=window.fetch,base='https://example.com/public-concurrency/';
  const sources:Source[]=Array.from({length:6},(_,i)=>({bookSourceUrl:base+i,bookSourceName:'Public '+i,extra:{preserved:i},mainJs:'var localValue='+i+';function search(){var value=JSON.parse(java.ajax("'+base+i+'"));if(value.id!==localValue)throw Error("Shared runtime state");return [{name:"Public "+localValue,bookUrl:"'+base+'book/"+localValue}];}'}));
  const settings={...defaultSourceCheckOptions,concurrency:2,discovery:false,info:false,toc:false,content:false};
  const check=(ok:boolean,message:string)=>{if(!ok)throw Error(message);};
  const ordered=(v:any):any=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordered(v[k])])):v;
  const equal=(a:unknown,b:unknown)=>check(JSON.stringify(ordered(a))===JSON.stringify(ordered(b)),'Concurrent persistence differs');
  let phase='setup';
  const until=async(test:()=>boolean|Promise<boolean>)=>{const end=Date.now()+5000;while(!await test()){if(Date.now()>=end)throw Error('Concurrent '+phase+' did not reach expected state '+JSON.stringify({requests,canceled,pending:[...pending.keys()],active,peak,results:(await all<Source>('sources')).filter(s=>s.bookSourceUrl.startsWith(base)).map(s=>s.checkResult)}));await new Promise(resolve=>setTimeout(resolve,10));}};
  const pending=new Map<number,()=>void>(),requests:number[]=[],canceled:number[]=[];let active=0,peak=0;
  window.fetch=async(input,options)=>new Promise<Response>((resolve,reject)=>{
    const id=Number(String(input).split('/').at(-1));requests.push(id);active++;peak=Math.max(peak,active);
    const finish=()=>{active--;pending.delete(id);options?.signal?.removeEventListener('abort',stop);};
    const stop=()=>{finish();canceled.push(id);reject(new DOMException('Public canceled','AbortError'));};
    pending.set(id,()=>{finish();resolve(new Response(JSON.stringify({id}),{status:200}));});
    if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});
  });
  const events={stage:()=>{},result:async()=>{}};
  const reset=()=>{check(active===0,'Previous runtime still active');requests.length=0;canceled.length=0;peak=0;};
  try{
    await saveSources(sources);await saveSourceCheckOptions(settings);const baseline=await backupData();
    for(const concurrency of [1,2,4]){
      phase='bound '+concurrency;await restoreData(baseline);reset();const task=checkSourceBatch(await sourceCheckTargets(sources),'Public',{...settings,concurrency},new AbortController().signal,events);
      await until(()=>requests.length===concurrency);
      for(let i=0;i<6;i++){await until(()=>pending.has(i));pending.get(i)!();}
      equal(await task,{saved:6,skipped:0});check(peak===concurrency,'Concurrency limit differs');
    }
    phase='cancel';await restoreData(baseline);reset();const controller=new AbortController();let rejected=false;
    const stopped=checkSourceBatch(await sourceCheckTargets(sources),'Public',settings,controller.signal,events).catch(error=>{check(error.name==='AbortError','Canceled batch returned results');rejected=true;});
    await until(()=>requests.length===2);pending.get(1)!();await until(()=>requests.length===3);const completed=await backupData();controller.abort();await stopped;
    check(rejected&&active===0,'Batch did not await cancellation');equal(requests,[0,1,2]);equal(canceled.sort(),[0,2]);const afterStop=await backupData();afterStop.created=completed.created;equal(afterStop,completed);
    phase='deadline';await restoreData(baseline);reset();const timed=checkSourceBatch(await sourceCheckTargets(sources),'Public',{...settings,timeoutSeconds:1},new AbortController().signal,events);
    await until(()=>requests.length===4);equal(canceled.sort(),[0,1]);for(let i=2;i<6;i++){await until(()=>pending.has(i));pending.get(i)!();}equal(await timed,{saved:6,skipped:0});
    const results=(await all<Source>('sources')).filter(s=>s.bookSourceUrl.startsWith(base));check(results.slice(0,2).every(s=>s.checkResult?.message==='校验超时（1 秒）'),'Independent timeout result differs');check(results.slice(2).every(s=>s.checkResult?.status==='ok'),'Queued sources inherited expired deadline');
    phase='revision';await restoreData(baseline);reset();const stale=checkSourceBatch(await sourceCheckTargets(sources),'Public',{...settings,concurrency:4},new AbortController().signal,events);await until(()=>requests.length===4);
    const changed={...sources[0],bookSourceName:'Edited'},queued={...sources[4],extra:{changed:true}};await saveSources([changed,queued],[sources[1].bookSourceUrl,sources[2].bookSourceUrl]);await saveSources([sources[2]]);
    for(let i=0;i<6;i++){await until(()=>pending.has(i));pending.get(i)!();}equal(await stale,{saved:2,skipped:4});
    const stored=await all<Source>('sources');equal(stored.find(s=>s.bookSourceUrl===changed.bookSourceUrl),changed);equal(stored.find(s=>s.bookSourceUrl===sources[2].bookSourceUrl),sources[2]);equal(stored.find(s=>s.bookSourceUrl===queued.bookSourceUrl),queued);check(!stored.some(s=>s.bookSourceUrl===sources[1].bookSourceUrl),'Deleted source returned');
    await restoreData(baseline);const restored=await backupData();restored.created=baseline.created;equal(restored,baseline);
    const {concurrency:_,...old}=settings;await put('settings',SOURCE_CHECK_OPTIONS_KEY,old);const oldSnapshot=await backupData();equal(await sourceCheckOptions(),{...settings,concurrency:1});check(!await saveSourceCheckOptions({...settings,concurrency:1}),'Old default performed a write');const oldAfter=await backupData();oldAfter.created=oldSnapshot.created;equal(oldAfter,oldSnapshot);
    await saveSourceCheckOptions({...settings,concurrency:4});await restoreData(oldSnapshot);equal(await sourceCheckOptions(),{...settings,concurrency:1});await restoreData(baseline);const final=await backupData();final.created=baseline.created;equal(final,baseline);
    return {scenario:'source-concurrency',passed:true};
  }finally{window.fetch=fetchBefore;for(const source of sources){await remove('sources',source.bookSourceUrl);await remove('sourceState',source.bookSourceUrl);}if(original.managerPreferences[SOURCE_CHECK_OPTIONS_KEY]===undefined)await remove('settings',SOURCE_CHECK_OPTIONS_KEY);await restoreData(original);}
}
