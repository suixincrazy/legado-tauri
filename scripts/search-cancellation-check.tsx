import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {BookSearch} from '../src/BookSearch';
import {SourceDiscover} from '../src/SourceDiscover';
import {SourceRuntime} from '../src/source-runtime';
import {backupData,restoreData} from '../src/storage';
import type {Source} from '../src/model';

async function until(check:()=>boolean,stage:string,details:()=>unknown){const limit=Date.now()+8000;while(!check()){if(Date.now()>limit)throw Error('Public cancellation check timed out at '+stage+': '+JSON.stringify(details()));await new Promise(resolve=>setTimeout(resolve,10));}}
export async function checkSearchCancellation(){
  const original=await backupData(),fetchBefore=window.fetch;
  const started:string[]=[],canceled:string[]=[];
  window.fetch=async(input,options)=>{
    const url=String(input);started.push(url);
    if(url.includes('slow'))return new Promise<Response>((_resolve,reject)=>{
      const stop=()=>{canceled.push(url);reject(new DOMException('Public request canceled','AbortError'));};
      if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});
    });
    return new Response('<a href="https://example.com/book">Fresh public book</a>',{status:200,headers:{'Content-Type':'text/html'}});
  };
  const host=document.createElement('div'),toolbar=document.createElement('div');toolbar.id='public-search-toolbar';document.body.append(toolbar,host);const root=createRoot(host);
  const render=(view:Parameters<typeof root.render>[0])=>flushSync(()=>root.render(view));
  const ready=(check:()=>boolean,stage:string)=>until(check,stage,()=>({started,canceled,text:host.textContent?.slice(0,1000)}));
  const source:Source={bookSourceUrl:'https://example.com/cancel-check',bookSourceName:'Public cancellation',searchUrl:'https://example.com/slow',ruleSearch:{bookList:'a',name:'text',bookUrl:'href'}};
  const search=async(src:Source)=>{
    render(<StrictMode><BookSearch sources={[src]} books={[]} prefill="Public" toolbarId={toolbar.id} manage={()=>{}} choose={()=>{}} open={()=>{}} notify={()=>{}}/></StrictMode>);
    await ready(()=>!!toolbar.querySelector('form'),'search toolbar');
    flushSync(()=>toolbar.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  };
  const button=(text:string)=>[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')===text||b.textContent===text);
  try{
    await search(source);await ready(()=>started.some(v=>v.endsWith('/slow'))&&!!button('停止搜索'),'search start');button('停止搜索')!.click();await ready(()=>canceled.length===1&&!button('停止搜索'),'search stop');
    await search({...source,searchUrl:'https://example.com/fresh'});await ready(()=>host.textContent!.includes('Fresh public book')&&!button('停止搜索'),'search retry');
    const discover:Source={...source,exploreUrl:'@js:java.ajax("https://example.com/slow-categories")'};
    render(<StrictMode><SourceDiscover source={discover} browse={()=>{}} login={()=>{}}/></StrictMode>);
    await ready(()=>started.some(v=>v.endsWith('/slow-categories'))&&!!button('停止加载'),'discovery start');button('停止加载')!.click();await ready(()=>canceled.length===2&&host.textContent!.includes('已停止加载'),'discovery stop');
    const actions:Source={...source,exploreUrl:JSON.stringify([{title:'Public action',type:'button',action:'java.ajax("https://example.com/slow-action")'}])};
    render(<SourceDiscover source={actions} browse={()=>{}} login={()=>{}}/>);await ready(()=>!!button('Public action'),'action render');button('Public action')!.click();await ready(()=>started.some(v=>v.endsWith('/slow-action')),'action start');button('停止加载')!.click();await ready(()=>canceled.length===3,'action stop');
    render(<span>Public closed</span>);await ready(()=>host.textContent==='Public closed','unmount');
    const expected=JSON.parse(JSON.stringify(original)),after=await backupData();delete (after as any).created;delete expected.created;
    expected.managerPreferences.searchHistory=['Public'];
    expected.sourceState[source.bookSourceUrl]={...(expected.sourceState[source.bookSourceUrl]||{}),'cache:exploreInfo':{value:'{}'}};
    const ordered=(value:any):any=>Array.isArray(value)?value.map(ordered):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,ordered(value[key])])):value;
    if(JSON.stringify(ordered(after))!==JSON.stringify(ordered(expected)))throw Error('Cancellation changed persistent data: '+JSON.stringify(Object.fromEntries(Object.keys(expected).filter(key=>JSON.stringify(ordered((after as any)[key]))!==JSON.stringify(ordered(expected[key]))).map(key=>[key,{actual:(after as any)[key],expected:expected[key]}]))));
    return {scenario:'book-search-cancel',passed:true};
  }finally{root.unmount();host.remove();toolbar.remove();window.fetch=fetchBefore;await restoreData(original);}
}

export async function checkRuntimeTransportCancellation(){
  for(const library of [false,true]){
    const controller=new AbortController();let started!:()=>void,transportCanceled=false;
    const ready=new Promise<void>(resolve=>{started=resolve;});
    const vm=new SourceRuntime({bookSourceUrl:'https://example.com',bookSourceName:'Public transport',...(library?{jsLib:'{"public":"https://example.com/library"}'}:{})},{ephemeral:{state:{}},trace:{phase:'search',signal:controller.signal}},async(_request,signal)=>new Promise((_resolve,reject)=>{
      if(signal!==controller.signal)throw Error('Runtime lost request cancellation signal');
      signal.addEventListener('abort',()=>{transportCanceled=true;reject(new DOMException('Canceled','AbortError'));},{once:true});started();
    }));
    let rejected=false;
    try{
      const task=(async()=>{await vm.initialize();if(!library)await vm.evaluate('java.ajax("https://example.com/slow")');})().catch(error=>{if(error.name!=='AbortError')throw error;rejected=true;});
      await ready;controller.abort();await task;if(!rejected||!transportCanceled)throw Error('Runtime did not cancel transport');
    }finally{await vm.close();}
  }
  return {scenario:'book-transport-cancel',passed:true};
}
