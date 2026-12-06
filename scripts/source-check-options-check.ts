import type {Source} from '../src/model';
import {checkSource} from '../src/source-management';
import {defaultSourceCheckOptions,SOURCE_CHECK_OPTIONS_KEY,type SourceCheckOptions} from '../src/source-check-options';
import {backupData,restoreData,sourceCheckOptions,saveSourceCheckOptions,remove} from '../src/storage';

export async function checkSourceOptions(){
  const original=await backupData(),fetchBefore=window.fetch,requests:string[]=[];
  const source:Source={bookSourceUrl:'https://example.com/public-check-options',bookSourceName:'Public',searchUrl:'/search',exploreUrl:'Public::/explore',ruleSearch:{bookList:'a',name:'text',bookUrl:'href'},ruleBookInfo:{tocUrl:'a@href'},ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'},ruleContent:{content:'p@text'}};
  const check=(ok:boolean,message:string)=>{if(!ok)throw Error(message);};
  const ordered=(v:any):any=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(key=>[key,ordered(v[key])])):v;
  const equal=(a:unknown,b:unknown)=>check(JSON.stringify(ordered(a))===JSON.stringify(ordered(b)),'Own source check settings differ');
  let slow=false,canceled=0;
  window.fetch=async(input,init)=>{
    const url=new URL(String(input));requests.push(url.pathname);
    if(slow)return new Promise<Response>((_resolve,reject)=>{const stop=()=>{canceled++;reject(new DOMException('Public canceled','AbortError'));};if(init?.signal?.aborted)stop();else init?.signal?.addEventListener('abort',stop,{once:true});});
    return new Response(url.pathname==='/search'||url.pathname==='/explore'?'<a href="https://example.com/book">Public</a>':url.pathname==='/book'?'<a href="https://example.com/toc">Contents</a>':url.pathname==='/toc'?'<a href="https://example.com/chapter">Chapter</a>':'<p>Public body</p>',{status:200});
  };
  const domain:SourceCheckOptions={timeoutSeconds:1,concurrency:1,quickMode:false,writeSourceComment:true,domain:true,search:false,discovery:false,info:false,toc:false,content:false};
  try{
    check((await checkSource(source,'Public',defaultSourceCheckOptions,{},()=>{})).checkResult?.status==='ok','Two check branches failed');
    equal(requests,['/search','/book','/toc','/chapter','/explore','/book','/toc','/chapter']);requests.length=0;
    check((await checkSource(source,'',{...defaultSourceCheckOptions,search:false,toc:false,content:false},{},()=>{})).checkResult?.status==='ok','Discovery-only info check failed');equal(requests,['/explore','/book']);
    check((await checkSource({...source,enabledExplore:false},'',{...defaultSourceCheckOptions,search:false},{},()=>{})).checkResult?.status==='error','Skipped all checks reported success');
    slow=true;check((await checkSource(source,'',domain,{},()=>{})).checkResult?.message==='校验超时（1 秒）','Total timeout did not produce failure');check(canceled===1,'Timeout did not abort transport');
    const controller=new AbortController();let rejected=false;const mark=requests.length;
    const task=checkSource(source,'',domain,{signal:controller.signal},()=>{}).catch(error=>{check(error.name==='AbortError','Explicit cancellation became metadata');rejected=true;});
    const deadline=Date.now()+5000;while(requests.length===mark){check(Date.now()<deadline,'Cancel request did not start');await new Promise(resolve=>setTimeout(resolve,10));}controller.abort();await task;check(rejected&&canceled===2,'Explicit cancellation did not complete');
    slow=false;const before=await backupData();await saveSourceCheckOptions(domain);check(!await saveSourceCheckOptions(domain),'Unchanged settings wrote again');const snapshot=await backupData();equal(snapshot.managerPreferences[SOURCE_CHECK_OPTIONS_KEY],domain);
    const script=await checkSource({...source,mainJs:'function search(){while(true){}}'},'Public',{...defaultSourceCheckOptions,timeoutSeconds:1,discovery:false},{},()=>{});check(script.checkResult?.message==='校验超时（1 秒）','Synchronous script ignored total deadline');
    await saveSourceCheckOptions(defaultSourceCheckOptions);await restoreData(snapshot);equal(await sourceCheckOptions(),domain);const after=await backupData();after.created=snapshot.created;equal(after,snapshot);
    if(before.managerPreferences[SOURCE_CHECK_OPTIONS_KEY]===undefined)await remove('settings',SOURCE_CHECK_OPTIONS_KEY);
    await restoreData(before);const restored=await backupData();restored.created=before.created;equal(restored,before);
    return {scenario:'source-check-options',passed:true};
  }finally{window.fetch=fetchBefore;if(original.managerPreferences[SOURCE_CHECK_OPTIONS_KEY]===undefined)await remove('settings',SOURCE_CHECK_OPTIONS_KEY);await restoreData(original);}
}
