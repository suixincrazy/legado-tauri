import {defaultSourceCheckOptions} from '../src/source-check-options';
import type {Source} from '../src/model';
import {checkSource} from '../src/source-management';
import {backupData,restoreData,saveSources,sourceCheckTargets,saveSourceCheck,remove} from '../src/storage';

export async function checkSourceChecks(){
  const original=await backupData(),fetchBefore=window.fetch;
  const source:Source={bookSourceUrl:'https://example.com/public-source-check',bookSourceName:'Public check',respondTime:5,extra:{kept:true},searchUrl:'https://example.com/search',ruleSearch:{bookList:'a',name:'text',bookUrl:'href'},ruleBookInfo:{tocUrl:'a@href'},ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'},ruleContent:{content:'p@text'}};
  let slow='/search',started=false,canceled=false;const check=(ok:boolean,message:string)=>{if(!ok)throw Error(message);};
  window.fetch=async(input,options)=>{
    const url=String(input);
    if(slow&&url.endsWith(slow)){started=true;return new Promise<Response>((_resolve,reject)=>{const stop=()=>{canceled=true;reject(new DOMException('Public canceled','AbortError'));};if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});});}
    return new Response(url.endsWith('/search')?'<a href="https://example.com/book">Public</a>':url.endsWith('/book')?'<a href="https://example.com/toc">Contents</a>':url.endsWith('/toc')?'<a href="https://example.com/chapter">Chapter</a>':'<p>Public body</p>',{status:200});
  };
  const ordered=(value:any):any=>Array.isArray(value)?value.map(ordered):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,ordered(value[key])])):value;
  try{
    await saveSources([source]);
    for(const path of ['/search','/book','/toc','/chapter']){
      slow=path;started=false;canceled=false;const controller=new AbortController();let rejected=false;
      const task=checkSource(source,'Public',{...defaultSourceCheckOptions,discovery:false},{signal:controller.signal},()=>{}).catch(error=>{check(error.name==='AbortError','Check cancellation became failure metadata');rejected=true;});
      const deadline=Date.now()+6000;while(!started){if(Date.now()>deadline)throw Error('Check request did not start at '+path);await new Promise(resolve=>setTimeout(resolve,10));}
      controller.abort();await task;check(canceled&&rejected,'Check transport did not cancel at '+path);
    }
    slow='';const [target]=await sourceCheckTargets([source]),result=await checkSource(source,'Public',{...defaultSourceCheckOptions,discovery:false},{},()=>{});check(result.checkResult?.status==='ok','Fresh source check failed');
    check(await saveSourceCheck(target,result),'Current result not saved');const snapshot=await backupData();
    const stored=snapshot.sources.find(s=>s.bookSourceUrl===source.bookSourceUrl)!;check(stored.extra.kept&&stored.respondTime!==5,'Saved check overwrote source fields');
    const [stale]=await sourceCheckTargets([stored]);await saveSources([stored],[stored.bookSourceUrl]);check(!await saveSourceCheck(stale,result),'Recreated identity accepted old result');
    const [edited]=await sourceCheckTargets([stored]);await saveSources([{...stored,bookSourceName:'Changed',extra:{new:true}}]);check(!await saveSourceCheck(edited,result),'Concurrent configuration was overwritten');
    await restoreData(snapshot);const after=await backupData();after.created=snapshot.created;check(JSON.stringify(ordered(after))===JSON.stringify(ordered(snapshot)),'Source-check own restore changed persistent data');
    return {scenario:'source-check',passed:true};
  }finally{window.fetch=fetchBefore;await remove('sources',source.bookSourceUrl);await remove('sourceState',source.bookSourceUrl);await restoreData(original);}
}
