import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {BookSearch} from '../src/BookSearch';
import {backupData,restoreData,put,remove} from '../src/storage';
import {defaultSearchOptions} from '../src/search-model';
import type {Source} from '../src/model';
import fixture from './fixtures/search-scope.json';

export async function checkSearchScope(){
 const original=await backupData(),fetchBefore=window.fetch,host=document.createElement('div'),toolbar=document.createElement('div');toolbar.id='public-scope-toolbar';document.body.append(toolbar,host);const root=createRoot(host);
 const sources:Source[]=fixture.sources.map(({id,...source})=>({...source,bookSourceUrl:'https://example.com/'+id,searchUrl:'https://example.com/public/'+id+'?page={{page}}',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',bookUrl:'$.url'}}));
 const ordered=(v:any):any=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,ordered(v[k])])):v;
 const same=(a:unknown,b:unknown)=>{if(JSON.stringify(ordered(a))!==JSON.stringify(ordered(b)))throw Error('Public search scope mismatch '+JSON.stringify({a,b}));};
 const ready=async(check:()=>boolean)=>{const end=Date.now()+6000;while(!check()){if(Date.now()>end)throw Error('Public search scope did not settle: '+host.textContent);await new Promise(resolve=>setTimeout(resolve,10));}};
 const click=(label:string,scope:ParentNode=host)=>{const b=[...scope.querySelectorAll<HTMLButtonElement>('button'),...toolbar.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label);if(!b)throw Error('Missing scope control '+label);flushSync(()=>b.click());};
 const checkbox=(name:string)=>{const n=[...host.querySelectorAll('label')].find(l=>l.textContent===name)?.querySelector('input');if(!n)throw Error('Missing scope choice '+name);flushSync(()=>n.click());};
 const names=()=>[...host.querySelectorAll('.original-search-result h3>span')].map(n=>n.textContent).sort();
 const requestNames:string[]=[];let slow=false,aborted=0;
 window.fetch=async(input,options)=>{const url=new URL(String(input)),id=url.pathname.split('/').at(-1)!;requestNames.push(id);if(slow)return new Promise<Response>((_resolve,reject)=>{const stop=()=>{aborted++;reject(new DOMException('Public cancel','AbortError'));};if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});});const values=url.searchParams.get('page')==='1'?(fixture.results as any)[id]:[];return new Response(JSON.stringify(values.map((r:any)=>({...r,url:'https://example.com/'+id+'/'+r.id}))),{status:200});};
 const mount=async(initialQuery?:string)=>{flushSync(()=>root.render(<BookSearch sources={sources} books={[]} prefill="Public" initialQuery={initialQuery} toolbarId={toolbar.id} manage={()=>{}} choose={()=>{}} open={()=>{}} notify={()=>{}}/>));await ready(()=>!!toolbar.querySelector('form'));};
 const settled=()=>ready(()=>!host.querySelector('[aria-label="停止搜索"]'));
 try{
  await put('settings','searchOptions',{...defaultSearchOptions,scope:'sources',selected:[sources[0].bookSourceUrl,'https://example.com/deleted']});await mount('Public');await ready(()=>requestNames.length===1);await settled();same(requestNames,['Zulu']);same(names(),[]);
  const clean=await backupData();same(clean.managerPreferences.searchOptions,{...defaultSearchOptions,scope:'sources',selected:[sources[0].bookSourceUrl]});
  click('选择搜索范围');click('书源');checkbox('Alpha Public');click('取消');const cancelled=await backupData();cancelled.created=clean.created;same(cancelled,clean);
  click('改用全部书源搜索');await ready(()=>requestNames.length===4);await settled();same(names(),['Public Alpha','Public Beta']);same([...requestNames.slice(1)].sort(),['Alpha','Beta','Zulu']);
  click('选择搜索范围');checkbox('Last');click('确定');await ready(()=>requestNames.length===5);await settled();same(names(),[]);
  slow=true;click('开始搜索');await ready(()=>requestNames.length===6);click('选择搜索范围');click('书源');checkbox('Alpha Public');slow=false;click('确定');await ready(()=>requestNames.length===7);await settled();same(aborted,1);same(names(),['Public Alpha']);
  const saved=await backupData();same(saved.managerPreferences.searchOptions,{...defaultSearchOptions,scope:'sources',selected:[sources[1].bookSourceUrl]});await put('settings','searchOptions',defaultSearchOptions);await restoreData(saved);const restored=await backupData();restored.created=saved.created;same(restored,saved);
  flushSync(()=>root.render(<span/>));await mount('Public');await ready(()=>requestNames.length===8);await settled();same(names(),['Public Alpha']);
  const remounted=await backupData();remounted.created=saved.created;same(remounted,saved);return {scenario:'search-scope',passed:true};
 }finally{flushSync(()=>root.unmount());host.remove();toolbar.remove();window.fetch=fetchBefore;for(const key of ['searchOptions','searchHistory'])if(original.managerPreferences[key]===undefined)await remove('settings',key);for(const source of sources)await remove('sourceState',source.bookSourceUrl);await restoreData(original);}
}
