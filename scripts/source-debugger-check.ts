import {debugSource} from '../src/source-debug';
import {exploreKinds} from '../src/sources';
import {clearExploreCache} from '../src/source-explore-cache';
import {backupData,restoreData,saveSources,remove} from '../src/storage';
import type {Source} from '../src/model';
import type {SourceEvent} from '../src/source-trace';

export async function checkSourceDebugger(){
  const original=await backupData(),fetchBefore=window.fetch;
  const base='https://example.com',source:Source={bookSourceUrl:base+'/public-debugger',bookSourceName:'Public debugger',extra:{kept:true},searchUrl:base+'/search',exploreUrl:'@js:java.ajax("'+base+'/categories")',ruleSearch:{bookList:'a',name:'text',bookUrl:'href'},ruleBookInfo:{tocUrl:'a@href'},ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'},ruleContent:{content:'p@text@js:java.ajax("'+base+'/nested"); java.log("Public log"); result'}};
  const bodies:Record<string,string>={search:'<a href="'+base+'/book">Public</a>',explore:'<a href="'+base+'/book">Discovery</a>',book:'<a href="'+base+'/toc">Contents</a>',toc:'<a href="'+base+'/chapter">Chapter</a>',chapter:'<script>window.publicInjected=true</script>\n<p>Public body</p>',nested:'Nested response',categories:JSON.stringify([{title:'Public category',url:base+'/explore'}])};
  let slow='',started=false,canceled=false,fail=false;const requests:string[]=[],check=(ok:boolean,message:string)=>{if(!ok)throw Error(message);};
  window.fetch=async(input,options)=>{
    const stage=String(input).split('/').at(-1)!;requests.push(stage);
    if(stage===slow){started=true;return new Promise<Response>((_resolve,reject)=>{const stop=()=>{canceled=true;reject(new DOMException('Public canceled','AbortError'));};if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});});}
    return new Response(fail?'Public unavailable':bodies[stage],{status:fail?503:200});
  };
  const ordered=(value:any):any=>Array.isArray(value)?value.map(ordered):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,ordered(value[key])])):value;
  try{
    await saveSources([source]);await exploreKinds(source);const snapshot=await backupData();
    for(const [input,first] of [['Public','search'],['Category::'+base+'/explore','explore'],[base+'/book','book'],['++'+base+'/toc','toc'],['--'+base+'/chapter','chapter']]){
      const events:SourceEvent[]=[],mark=requests.length,result=await debugSource(source,input,{onEvent:event=>events.push(event)});
      check(result.content==='Public body'&&requests[mark]===first,'Wrong debug entry or body: '+first);
      check(events.some(e=>e.type==='response'&&e.phase==='content'&&e.origin==='page'&&e.body===bodies.chapter),'Exact page response missing');
      check(events.some(e=>e.type==='response'&&e.origin==='request'&&e.body===bodies.nested),'Nested response missing');
      check(events.some(e=>e.type==='log'&&e.text==='Public log'),'Script log missing');
    }
    for(const stage of ['search','explore','book','toc','chapter','categories']){
      slow=stage;started=false;canceled=false;const controller=new AbortController();let rejected=false;
      if(stage==='categories')await clearExploreCache([source.bookSourceUrl]);
      const task=(stage==='categories'?exploreKinds(source,{signal:controller.signal}):debugSource(source,stage==='explore'?'Category::'+base+'/explore':'Public',{signal:controller.signal})).catch(error=>{check(error.name==='AbortError','Canceled debugger became normal failure');rejected=true;});
      const deadline=Date.now()+6000;while(!started){if(Date.now()>deadline)throw Error('Debugger request not started: '+stage);await new Promise(resolve=>setTimeout(resolve,10));}
      const mark=requests.length;controller.abort();await task;check(rejected&&canceled&&requests.length===mark,'Debugger cancellation continued downstream: '+stage);
    }
    slow='';fail=true;let failed=false;try{await debugSource(source,'Public');}catch{failed=true;}check(failed,'Normal failure not reported');fail=false;
    check((await debugSource(source,'Public')).content==='Public body','Debug retry failed');check((await exploreKinds(source))[0].title==='Public category','Discovery retry failed');
    const after=await backupData();after.created=snapshot.created;check(JSON.stringify(ordered(after))===JSON.stringify(ordered(snapshot)),'Debugger changed persistent data');
    await saveSources([{...source,bookSourceName:'Changed'}]);await restoreData(snapshot);const restored=await backupData();restored.created=snapshot.created;check(JSON.stringify(ordered(restored))===JSON.stringify(ordered(snapshot)),'Debugger own restore changed data');
    return {scenario:'source-debugger',passed:true};
  }finally{window.fetch=fetchBefore;await remove('sources',source.bookSourceUrl);await remove('sourceState',source.bookSourceUrl);await restoreData(original);await clearExploreCache();}
}
