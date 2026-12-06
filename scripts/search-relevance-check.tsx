import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {BookSearch} from '../src/BookSearch';
import {backupData,restoreData,put,remove} from '../src/storage';
import {defaultSearchOptions} from '../src/search-model';
import type {Source,SearchResult} from '../src/model';
import fixture from './fixtures/search-relevance.json';

export async function checkSearchRelevance(){
 const original=await backupData(),fetchBefore=window.fetch,host=document.createElement('div'),toolbar=document.createElement('div');toolbar.id='public-relevance-toolbar';document.body.append(toolbar,host);const root=createRoot(host);
 const sources:Source[]=Object.keys(fixture).map(name=>({bookSourceUrl:'https://example.com/'+name,bookSourceName:name,searchUrl:'https://example.com/public/'+name+'?page={{page}}',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',kind:'$.category',bookUrl:'$.url'}}));
 const same=(actual:unknown,expected:unknown)=>{const order=(v:any):any=>Array.isArray(v)?v.map(order):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,order(v[k])])):v;if(JSON.stringify(order(actual))!==JSON.stringify(order(expected)))throw Error('Public search relevance mismatch: '+JSON.stringify({actual,expected}));};
 const ready=async(check:()=>boolean)=>{const deadline=Date.now()+6000;while(!check()){if(Date.now()>deadline)throw Error('Public search relevance did not settle: '+host.textContent);await new Promise(resolve=>setTimeout(resolve,10));}};
 const click=(text:string)=>{const button=[...host.querySelectorAll<HTMLButtonElement>('button'),...toolbar.querySelectorAll<HTMLButtonElement>('button')].find(n=>n.getAttribute('aria-label')===text||n.textContent===text);if(!button)throw Error('Missing public control '+text);flushSync(()=>button.click());};
 const names=()=>[...host.querySelectorAll('.original-search-result h3>span')].map(n=>n.textContent);
 let selected:SearchResult|undefined,slow=false,started=0,canceled=0;
 let releaseBeta!:()=>void;const betaReady=new Promise<void>(resolve=>{releaseBeta=resolve;});
 window.fetch=async(input,options)=>{
  const url=new URL(String(input)),name=url.pathname.split('/').at(-1)!,page=url.searchParams.get('page')||'1';
  if(slow){started++;return new Promise<Response>((_resolve,reject)=>{const stop=()=>{canceled++;reject(new DOMException('Public canceled','AbortError'));};if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});});}
  if(name==='Beta'&&page==='1')await betaReady;
  const rows=((fixture as any)[name]?.[page]||[]).map((row:any)=>({...row,url:'https://example.com/'+name+'/'+row.id}));return new Response(JSON.stringify(rows),{status:200});
 };
 const mount=async()=>{flushSync(()=>root.render(<BookSearch sources={sources} books={[]} prefill="Public" toolbarId={toolbar.id} manage={()=>{}} choose={v=>{selected=v;}} open={()=>{}} notify={()=>{}}/>));await ready(()=>!!toolbar.querySelector('form'));};
 const search=async()=>{click('开始搜索');await ready(()=>names().includes('Partial Public'));releaseBeta();await ready(()=>!host.querySelector('[aria-label="停止搜索"]')&&names().length>0);};
 try{
  await put('settings','searchOptions',defaultSearchOptions);await mount();await search();
  same(names(),['Public','By writer','Tagged','Partial Public','Public companion','Other early']);
  const partial=[...host.querySelectorAll<HTMLButtonElement>('.original-search-result')].find(n=>n.querySelector('h3>span')?.textContent==='Partial Public')!;same(partial.querySelector('.origin-badge')?.textContent,'1');flushSync(()=>partial.click());
  const choices=host.querySelectorAll<HTMLButtonElement>('[aria-label="选择书源"] .setting-row');same(choices.length,2);flushSync(()=>choices[1].click());same(selected?.url,'https://example.com/Alpha/partial-alternate');
  click('加载下一页');await ready(()=>names().includes('New exact')&&!host.querySelector('[aria-label="停止搜索"]'));same(names(),['Public','By writer','New exact','Tagged','Partial Public','Public companion','Other early']);
  click('搜索菜单');const precise=[...host.querySelectorAll('label')].find(n=>n.textContent==='精准搜索')!.querySelector('input')!;flushSync(()=>precise.click());click('关闭搜索菜单');same(names(),['Public','By writer','New exact','Tagged','Partial Public','Public companion']);
  const saved=await backupData();same(saved.managerPreferences.searchOptions,{...defaultSearchOptions,precise:true});await put('settings','searchOptions',defaultSearchOptions);await restoreData(saved);const restored=await backupData();restored.created=saved.created;same(restored,saved);
  slow=true;click('加载下一页');await ready(()=>started===2);click('停止搜索');await ready(()=>canceled===2);same(names(),['Public','By writer','New exact','Tagged','Partial Public','Public companion']);
  const stopped=await backupData();stopped.created=saved.created;same(stopped,saved);
  return {scenario:'search-relevance',passed:true};
 }finally{flushSync(()=>root.unmount());host.remove();toolbar.remove();window.fetch=fetchBefore;for(const key of ['searchOptions','searchHistory'])if(original.managerPreferences[key]===undefined)await remove('settings',key);for(const source of sources)await remove('sourceState',source.bookSourceUrl);await restoreData(original);}
}
