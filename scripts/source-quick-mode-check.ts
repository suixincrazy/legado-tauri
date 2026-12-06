import type {Source} from '../src/model';
import {checkSource} from '../src/source-management';
import {checkSourceBatch} from '../src/source-check-batch';
import {defaultSourceCheckOptions,SOURCE_CHECK_OPTIONS_KEY} from '../src/source-check-options';
import {backupData,restoreData,saveSources,sourceCheckTargets,remove,saveSourceCheckOptions,sourceCheckOptions,saveSourceState,put} from '../src/storage';

export async function checkSourceQuickMode(){
  const original=await backupData(),fetchBefore=window.fetch,base='https://example.com/public-quick/';
  const sources:Source[]=Array.from({length:3},(_,i)=>({bookSourceUrl:base+i,bookSourceName:'Public '+i,extra:{preserved:i},exploreUrl:'@js:source.put("category","fresh");"Public::/explore"',mainJs:`function run(label){if(source.get("shared")!=="original")throw Error("Shared branch state");if(label==="explore"&&source.get("category")!=="fresh")throw Error("Stale category");source.put("shared",label);var reply=JSON.parse(java.ajax("${base}${i}/"+label));if(source.get("shared")!==label)throw Error("Crossed state");return reply.empty?[]:[{name:label,bookUrl:"${base}${i}/"+label+"/book"}];}function search(){return run("search")}function explore(){return run("explore")}function getBookInfo(book){if(source.get("shared")!==book.name)throw Error("Lost info state");return {name:book.name,tocUrl:"${base}${i}/"+book.name+"/toc"}}function getChapters(book){if(source.get("shared")!==book.name)throw Error("Lost toc state");return [{title:book.name,url:"${base}${i}/"+book.name+"/chapter"}]}function getContent(chapter){if(source.get("shared")!==chapter.title)throw Error("Lost content state");return "Public body"}`}));
  const settings={...defaultSourceCheckOptions,quickMode:true,concurrency:4};
  const check=(ok:boolean,message:string)=>{if(!ok)throw Error(message);};
  const ordered=(v:any):any=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordered(v[k])])):v;
  const equal=(a:unknown,b:unknown)=>check(JSON.stringify(ordered(a))===JSON.stringify(ordered(b)),'Quick-mode persistence differs');
  let phase='setup';const pending=new Map<string,()=>void>(),requests:string[]=[],canceled:string[]=[];let active=0,peak=0,empty='';
  const until=async(test:()=>boolean)=>{const end=Date.now()+5000;while(!test()){check(Date.now()<end,'Quick '+phase+' stalled '+JSON.stringify({requests,canceled,active}));await new Promise(resolve=>setTimeout(resolve,10));}};
  window.fetch=async(input,options)=>new Promise<Response>((resolve,reject)=>{
    const key=String(input).slice(base.length);requests.push(key);active++;peak=Math.max(peak,active);
    const finish=()=>{active--;pending.delete(key);options?.signal?.removeEventListener('abort',stop);};
    const stop=()=>{finish();canceled.push(key);reject(new DOMException('Public canceled','AbortError'));};
    pending.set(key,()=>{finish();resolve(new Response(JSON.stringify({empty:key.endsWith(empty)&&!!empty}),{status:200}));});
    if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});
  });
  const reset=()=>{check(active===0,'Old branch still active');requests.length=0;canceled.length=0;peak=0;};
  const events={stage:()=>{},result:async()=>{}};
  try{
    await saveSources(sources);for(const source of sources)await saveSourceState(source.bookSourceUrl,{'source:shared':{value:'original'},'source:loginInfo':{value:'public'}});await saveSourceCheckOptions(settings);const baseline=await backupData();
    phase='parallel full branches';for(let i=0;i<2;i++){reset();const task=checkSource(sources[0],'Public',settings,{},()=>{});await until(()=>pending.size===2);pending.get('0/search')!();pending.get('0/explore')!();check((await task).checkResult?.status==='ok','Parallel branch state or stages failed');check(peak===2,'Branches did not overlap');}
    const after=await backupData();after.created=baseline.created;equal(after,baseline);
    for(const branch of ['search','explore']){phase='failure '+branch;reset();empty=branch;const task=checkSource(sources[0],'Public',settings,{},()=>{});await until(()=>pending.size===2);pending.get('0/search')!();pending.get('0/explore')!();check((await task).checkResult?.status==='error','Peer success masked failure');}empty='';
    phase='cancel';reset();const controller=new AbortController();let rejected=false;const stop=checkSource(sources[0],'Public',settings,{signal:controller.signal},()=>{}).catch(error=>{check(error.name==='AbortError','Canceled source returned metadata');rejected=true;});await until(()=>pending.size===2);controller.abort();await stop;check(rejected&&canceled.length===2&&active===0,'Cancel did not release both branches');
    phase='shared deadline';reset();const timed=checkSource(sources[0],'Public',{...settings,timeoutSeconds:1},{},()=>{});await until(()=>pending.size===2);pending.get('0/search')!();check((await timed).checkResult?.message==='校验超时（1 秒）','Shared deadline lost');equal(canceled,['0/explore']);
    phase='combined bound';reset();const batch=checkSourceBatch(await sourceCheckTargets(sources),'Public',settings,new AbortController().signal,events);await until(()=>pending.size===4);check(requests.every(key=>/^[01]\//.test(key)),'Queued source started above bound');
    for(let i=0;i<3;i++){await until(()=>pending.has(i+'/search')&&pending.has(i+'/explore'));pending.get(i+'/search')!();pending.get(i+'/explore')!();}equal(await batch,{saved:3,skipped:0});check(peak===4,'Combined bound exceeded');
    await restoreData(baseline);phase='queued cancellation';reset();const abort=new AbortController();rejected=false;const canceledBatch=checkSourceBatch(await sourceCheckTargets(sources),'Public',settings,abort.signal,events).catch(error=>{check(error.name==='AbortError','Batch cancel returned metadata');rejected=true;});await until(()=>pending.size===4);abort.abort();await canceledBatch;check(rejected&&active===0&&canceled.length===4&&requests.length===4,'Batch did not stop queue');
    const canceledState=await backupData();canceledState.created=baseline.created;equal(canceledState,baseline);
    const {quickMode:_,...legacy}=settings;await put('settings',SOURCE_CHECK_OPTIONS_KEY,legacy);const old=await backupData();equal(await sourceCheckOptions(),{...settings,quickMode:false});check(!await saveSourceCheckOptions({...settings,quickMode:false}),'Legacy default wrote');const oldAfter=await backupData();oldAfter.created=old.created;equal(oldAfter,old);
    await saveSourceCheckOptions(settings);await restoreData(old);equal(await sourceCheckOptions(),{...settings,quickMode:false});await restoreData(baseline);const restored=await backupData();restored.created=baseline.created;equal(restored,baseline);
    return {scenario:'source-quick-mode',passed:true};
  }finally{window.fetch=fetchBefore;for(const source of sources){await remove('sources',source.bookSourceUrl);await remove('sourceState',source.bookSourceUrl);}if(original.managerPreferences[SOURCE_CHECK_OPTIONS_KEY]===undefined)await remove('settings',SOURCE_CHECK_OPTIONS_KEY);await restoreData(original);}
}
