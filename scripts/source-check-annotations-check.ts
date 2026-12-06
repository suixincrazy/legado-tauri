import type {Source} from '../src/model';
import {checkSource} from '../src/source-management';
import {defaultSourceCheckOptions,SOURCE_CHECK_OPTIONS_KEY} from '../src/source-check-options';
import {all,backupData,restoreData,saveSources,sourceCheckTargets,saveSourceCheck,remove,put,sourceCheckOptions,saveSourceCheckOptions} from '../src/storage';

export async function checkSourceAnnotations(){
  const original=await backupData(),fetchBefore=window.fetch;
  const source:Source={bookSourceUrl:'https://example.com/public-annotations',bookSourceName:'Public annotations',bookSourceGroup:'Keep；用户失效收藏',bookSourceComment:'Public notes\n\n// Error: user-authored',extra:{kept:true},searchUrl:'https://example.com/search',exploreUrl:'Public::https://example.com/explore',ruleSearch:{bookList:'a',name:'text',bookUrl:'href'},ruleBookInfo:{tocUrl:'a@href'},ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'},ruleContent:{content:'p@text'}};
  const settings={...defaultSourceCheckOptions,quickMode:true};let failure='/search',slow=false,started=0,canceled=0;
  const check=(ok:boolean,message:string)=>{if(!ok)throw Error(message);};
  const equal=(a:unknown,b:unknown)=>{const ordered=(v:any):any=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordered(v[k])])):v;check(JSON.stringify(ordered(a))===JSON.stringify(ordered(b)),'Annotation state mismatch');};
  const current=async()=>(await all<Source>('sources')).find(item=>item.bookSourceUrl===source.bookSourceUrl)!;
  const run=async(options=settings)=>{const [target]=await sourceCheckTargets([await current()]);const result=await checkSource(target.source,'Public',options,{},()=>{});check(await saveSourceCheck(target,result),'Annotation write refused');return current();};
  window.fetch=async(input,options)=>{
    const url=String(input),path=new URL(url).pathname;
    if(slow){started++;return new Promise<Response>((_resolve,reject)=>{const stop=()=>{canceled++;reject(new DOMException('Stopped','AbortError'));};if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});});}
    if(failure&&(path===failure||failure==='both'))throw Error('Public failure https://example.com/?token=private');
    return new Response(path==='/search'||path==='/explore'?'<a href="'+path+'/book">Public</a>':path.endsWith('/book')?'<a href="'+path+'/toc">Contents</a>':path.endsWith('/toc')?'<a href="'+path+'/chapter">Chapter</a>':'<p>Public body</p>',{status:200});
  };
  try{
    await saveSources([source]);await saveSourceCheckOptions(settings);
    for(const [path,group] of [['/search','搜索失效'],['/search/book','搜索详情失效'],['/search/book/toc','搜索目录失效'],['/search/book/toc/chapter','搜索正文失效'],['/explore/book/toc','发现目录失效'],['/explore/book/toc/chapter','发现正文失效']]){
      failure=path;const failed=await run();equal(failed.checkResult?.annotations?.groups,[group]);check(!failed.bookSourceComment!.includes('private'),'Unsanitized comment');const repeated=await run();equal(repeated.bookSourceComment,failed.bookSourceComment);equal(repeated.bookSourceGroup,failed.bookSourceGroup);
    }
    failure='both';const failed=await run();equal(failed.checkResult?.annotations?.groups,['搜索失效','发现失效']);
    const disabled=await run({...settings,writeSourceComment:false});equal(disabled.bookSourceComment,failed.bookSourceComment);
    failure='';const savedZip=await backupData();const passed=await run();equal(passed.bookSourceGroup,source.bookSourceGroup);equal(passed.bookSourceComment,source.bookSourceComment);
    await restoreData(savedZip);equal(await current(),disabled);equal((await run()).bookSourceComment,source.bookSourceComment);
    slow=true;started=0;canceled=0;const before=await backupData(),controller=new AbortController();let rejected=false;
    const task=checkSource(await current(),'Public',settings,{signal:controller.signal},()=>{}).catch(error=>{check(error.name==='AbortError','Cancel saved failure');rejected=true;});
    const end=Date.now()+6000;while(started<2){check(Date.now()<end,'Parallel annotation check did not start');await new Promise(resolve=>setTimeout(resolve,10));}controller.abort();await task;check(rejected&&canceled===2,'Cancel did not release both requests');const after=await backupData();after.created=before.created;equal(after,before);
    slow=false;failure='/search';const [target]=await sourceCheckTargets([await current()]),result=await checkSource(target.source,'Public',settings,{},()=>{});await saveSources([{...target.source,bookSourceComment:'Edited'}]);check(!await saveSourceCheck(target,result),'Stale annotation overwrote user edit');
    const {writeSourceComment:_,...legacy}=settings;await put('settings',SOURCE_CHECK_OPTIONS_KEY,legacy);const old=await backupData();equal(await sourceCheckOptions(),settings);check(!await saveSourceCheckOptions(settings),'Default read wrote settings');const oldAfter=await backupData();oldAfter.created=old.created;equal(oldAfter,old);
    await restoreData(savedZip);const restored=await backupData();restored.created=savedZip.created;equal(restored,savedZip);
    return {scenario:'source-check-annotations',passed:true};
  }finally{window.fetch=fetchBefore;await remove('sources',source.bookSourceUrl);await remove('sourceState',source.bookSourceUrl);if(original.managerPreferences[SOURCE_CHECK_OPTIONS_KEY]===undefined)await remove('settings',SOURCE_CHECK_OPTIONS_KEY);await restoreData(original);}
}
