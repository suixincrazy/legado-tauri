import type {Source} from '../src/model';
import {sourceCheckKeyword,sourceDebugInput} from '../src/source-keyword';
import {checkSource} from '../src/source-management';
import {debugSource} from '../src/source-debug';
import {defaultSourceCheckOptions} from '../src/source-check-options';
import {backupData,restoreData,saveSources,saveEditedSource,sourceCheckTargets,saveSourceCheck,all,remove} from '../src/storage';

export async function checkSourceKeyword(){
  const original=await backupData(),fetchBefore=window.fetch,base='https://example.com';
  const source:Source={bookSourceUrl:base+'/public-keyword',bookSourceName:'Public keyword',extra:{preserved:true},searchUrl:base+'/search?q={{key}}',ruleSearch:{bookList:'a',name:'text',bookUrl:'href',checkKeyWord:'Public configured'},ruleBookInfo:{tocUrl:'a@href'},ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'},ruleContent:{content:'p@text'}};
  const check=(ok:boolean,message:string)=>{if(!ok)throw Error(message);};
  const ordered=(v:any):any=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,ordered(v[k])])):v;
  const equal=(a:unknown,b:unknown)=>check(JSON.stringify(ordered(a))===JSON.stringify(ordered(b)),'Keyword persistence differs');
  const requests:URL[]=[];let slow=false,canceled=0;
  window.fetch=async(input,options)=>{
    const url=new URL(String(input));requests.push(url);
    if(slow)return new Promise<Response>((_resolve,reject)=>{const stop=()=>{canceled++;reject(new DOMException('Public canceled','AbortError'));};if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});});
    return new Response(url.pathname==='/search'||url.pathname==='/explore'?'<a href="'+base+'/book">Public</a>':url.pathname==='/book'?'<a href="'+base+'/toc">Contents</a>':url.pathname==='/toc'?'<a href="'+base+'/chapter">Chapter</a>':'<p>Public body</p>',{status:200});
  };
  const settings={...defaultSourceCheckOptions,discovery:false};
  try{
    await saveSources([source]);await saveEditedSource({...source,ruleSearch:{...source.ruleSearch,checkKeyWord:'  Saved keyword  '}},source.bookSourceUrl);
    const saved=(await all<Source>('sources')).find(v=>v.bookSourceUrl===source.bookSourceUrl)!;equal(saved.ruleSearch?.checkKeyWord,'  Saved keyword  ');
    const snapshot=await backupData();
    for(const keyword of ['', ' \t\n','Public','  公共词  ','http word','HTTP word',base+'/book','Category::'+base+'/explore','++'+base+'/toc','--'+base+'/chapter']){
      const configured={...saved,ruleSearch:{...saved.ruleSearch,checkKeyWord:keyword}},mark=requests.length;
      check((await checkSource(configured,'Fallback',settings,{},()=>{})).checkResult?.status==='ok','Configured check failed');
      equal(requests[mark].searchParams.get('q'),sourceCheckKeyword(configured,'Fallback'));
      const next=requests.length,result=await debugSource(configured,sourceDebugInput(configured));check(result.content==='Public body','Configured debug failed');
      const first=keyword===base+'/book'?'/book':keyword.includes('::')?'/explore':keyword.startsWith('++')?'/toc':keyword.startsWith('--')?'/chapter':'/search';equal(requests[next].pathname,first);
    }
    let mark=requests.length;await debugSource(saved,'Explicit query');equal(requests[mark].searchParams.get('q'),'Explicit query');
    mark=requests.length;await debugSource(saved,'--'+base+'/chapter');equal(requests.slice(mark).map(v=>v.pathname),['/chapter']);
    check((await checkSource(saved,'',settings,{},()=>{})).checkResult?.status==='ok','Valid source rejected without fallback');
    const [target]=await sourceCheckTargets([saved]);slow=true;mark=requests.length;const controller=new AbortController();let rejected=false;
    const task=checkSource(saved,'',settings,{signal:controller.signal},()=>{}).catch(error=>{check(error.name==='AbortError','Canceled check returned metadata');rejected=true;});
    const deadline=Date.now()+5000;while(requests.length===mark){check(Date.now()<deadline,'Keyword request did not start');await new Promise(resolve=>setTimeout(resolve,10));}controller.abort();await task;check(rejected&&canceled===1,'Configured keyword did not cancel');
    check((await checkSource(saved,'',{...settings,timeoutSeconds:1},{},()=>{})).checkResult?.message==='校验超时（1 秒）','Keyword ignored total timeout');check(canceled===2,'Timeout transport not canceled');slow=false;
    const after=await backupData();after.created=snapshot.created;equal(after,snapshot);
    const changed={...saved,ruleSearch:{...saved.ruleSearch,checkKeyWord:'Mutated'}};await saveEditedSource(changed,saved.bookSourceUrl);
    check(!await saveSourceCheck(target,{respondTime:1,checkResult:{status:'ok',time:1,message:'Stale',stages:[]}}),'Stale keyword result overwrote edit');
    await restoreData(snapshot);const restored=await backupData();restored.created=snapshot.created;equal(restored,snapshot);
    return {scenario:'source-keyword',passed:true};
  }finally{window.fetch=fetchBefore;await remove('sources',source.bookSourceUrl);await remove('sourceState',source.bookSourceUrl);await restoreData(original);}
}
