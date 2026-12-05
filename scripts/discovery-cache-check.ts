import {exploreKinds} from '../src/sources';
import {exploreUi} from '../src/source-explore';
import {clearExploreCache} from '../src/source-explore-cache';
import {backupData,restoreData,saveSources,remove} from '../src/storage';
import type {Source} from '../src/model';

export async function checkDiscoveryCache(){
  const original=await backupData(),fetchBefore=window.fetch;
  const source:Source={bookSourceUrl:'https://example.com/public-category-cache',bookSourceName:'Public categories',exploreUrl:'@js:java.ajax("https://example.com/categories")'};
  let requests=0,title='First',slow=false,started=false,canceled=false;
  window.fetch=async(_input,options)=>{
    requests++;
    if(slow)return new Promise<Response>((_resolve,reject)=>{
      started=true;const stop=()=>{canceled=true;reject(new DOMException('Public canceled','AbortError'));};
      if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});
    });
    return new Response(JSON.stringify([{title,url:'https://example.com/books'},{title:'Order',type:'select',chars:['Old','New'],default:'Old',viewName:'"Current "+infoMap.get("Order")'}]),{status:200});
  };
  const check=(value:boolean,message:string)=>{if(!value)throw Error(message);};
  try{
    await saveSources([source]);const first=await exploreKinds(source);title='Second';
    check((await exploreKinds({...source}))[0].title==='First'&&requests===1,'Category cache did not reuse successful output');
    await exploreUi(source,first,{title:'Order',value:'New'});
    check((await exploreUi(source,await exploreKinds(source))).labels[1]==='Current New','Cached categories froze control state');
    const snapshot=await backupData();await clearExploreCache([source.bookSourceUrl]);
    check((await exploreKinds(source))[0].title==='Second'&&requests===2,'Explicit refresh did not fetch new output');
    await clearExploreCache([source.bookSourceUrl]);slow=true;const controller=new AbortController();
    const task=exploreKinds(source,{signal:controller.signal}).then(()=>{throw Error('Canceled categories resolved');},error=>{check(error.name==='AbortError','Cancellation became a normal error');});
    const deadline=Date.now()+6000;while(!started){if(Date.now()>deadline)throw Error('Slow category did not start');await new Promise(resolve=>setTimeout(resolve,10));}
    controller.abort();await task;check(canceled,'Category transport was not canceled');
    slow=false;title='Third';check((await exploreKinds(source))[0].title==='Third','Canceled output was cached');
    await restoreData(snapshot);title='Restored';check((await exploreKinds(source))[0].title==='Restored','Own restore did not invalidate category cache');
    const after=await backupData();after.created=snapshot.created;
    const ordered=(value:any):any=>Array.isArray(value)?value.map(ordered):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,ordered(value[key])])):value;
    check(JSON.stringify(ordered(after))===JSON.stringify(ordered(snapshot)),'Category cache changed user backup');
    return {scenario:'discovery-cache',passed:true};
  }finally{window.fetch=fetchBefore;await remove('sources',source.bookSourceUrl);await remove('sourceState',source.bookSourceUrl);await restoreData(original);await clearExploreCache();}
}
