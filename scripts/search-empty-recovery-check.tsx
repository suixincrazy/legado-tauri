import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {BookSearch} from '../src/BookSearch';
import {Modal} from '../src/ui';
import {backupData,restoreData,put,remove} from '../src/storage';
import type {Source} from '../src/model';
import fixture from './fixtures/search-empty-recovery.json';

export async function checkSearchEmptyRecovery(){
 const original=await backupData(),fetchBefore=window.fetch,host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const sources:Source[]=fixture.sources.map(({id,...source})=>({...source,bookSourceUrl:'https://example.com/'+id,searchUrl:'https://example.com/public/'+id+'?page={{page}}&key={{key}}',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',bookUrl:'$.url'}}));
 const ordered=(v:any):any=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,ordered(v[k])])):v;
 const same=(a:unknown,b:unknown)=>{if(JSON.stringify(ordered(a))!==JSON.stringify(ordered(b)))throw Error('Public empty recovery mismatch '+JSON.stringify({a,b}));};
 const ready=async(check:()=>boolean)=>{const end=Date.now()+6000;while(!check()){if(Date.now()>end)throw Error('Public empty recovery did not settle: '+host.textContent);await new Promise(resolve=>setTimeout(resolve,10));}};
 const click=(label:string)=>{const b=[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label);if(!b)throw Error('Missing empty recovery control '+label);flushSync(()=>b.click());};
 const settled=()=>ready(()=>!host.querySelector('[aria-label="停止搜索"]'));
 const requests:string[]=[];let mode='normal',aborted=0;
 window.fetch=async(input,options)=>{const url=new URL(String(input));requests.push(url.href);if(mode==='slow')return new Promise<Response>((_resolve,reject)=>{const stop=()=>{aborted++;reject(new DOMException('Public cancel','AbortError'));};if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});});if(mode==='error')return new Response('Public failure',{status:503});const id=url.pathname.split('/').at(-1)!,rows=mode==='empty'&&id==='Alpha'?[]:(fixture.results as any)[id];return new Response(JSON.stringify(rows.map((row:any)=>({...row,url:'https://example.com/'+id+'/'+row.id}))),{status:200});};
 const mount=async()=>{flushSync(()=>root.render(<Modal title="Public search" toolbarId="public-empty-toolbar" close={()=>{}}><BookSearch sources={sources} books={[]} prefill="Public" toolbarId="public-empty-toolbar" manage={()=>{}} choose={()=>{}} open={()=>{}} notify={()=>{}}/></Modal>));await ready(()=>!!host.querySelector('form'));};
 const state=()=>host.querySelector('.search-empty')?.textContent||'';
 try{
  await put('settings','searchOptions',fixture.options);await mount();click('开始搜索');await ready(()=>requests.length===1);await settled();same(state().includes('关闭精准搜索并重搜'),true);same(state().includes('改用全部书源搜索'),false);const before=await backupData();
  click('查看屏蔽规则');click('取消');const ignored=await backupData();ignored.created=before.created;same(ignored,before);same(requests.length,1);
  click('关闭精准搜索并重搜');await ready(()=>requests.length===2);await settled();same(host.querySelectorAll('.original-search-result').length,1);same(host.querySelector('.original-search-result h3>span')?.textContent,'Other result');const saved=await backupData();same(saved.managerPreferences.searchOptions,{...fixture.options,precise:false});before.managerPreferences.searchOptions=saved.managerPreferences.searchOptions;saved.created=before.created;same(saved,before);
  await put('settings','searchOptions',fixture.options);await restoreData(saved);flushSync(()=>root.render(<span/>));await mount();click('开始搜索');await ready(()=>requests.length===3);await settled();same(host.querySelectorAll('.original-search-result').length,1);const restored=await backupData();restored.created=saved.created;same(restored,saved);
  mode='slow';click('开始搜索');await ready(()=>requests.length===4);click('停止搜索');await ready(()=>aborted===1);same(state(),'搜索已停止');mode='error';click('开始搜索');await ready(()=>requests.length===5);await settled();same(state(),'书源搜索失败，请查看日志');
  mode='empty';click('开始搜索');await ready(()=>requests.length===6);await settled();same(state().includes('改用全部书源搜索'),true);click('改用全部书源搜索');await ready(()=>requests.length===8);await settled();same(host.querySelector('.original-search-result h3>span')?.textContent,'Public alternative');same((await backupData()).managerPreferences.searchOptions,{...fixture.options,precise:false,scope:'all',selected:[]});
  return {scenario:'search-empty-recovery',passed:true};
 }finally{flushSync(()=>root.unmount());host.remove();window.fetch=fetchBefore;for(const key of ['searchOptions','searchHistory'])if(original.managerPreferences[key]===undefined)await remove('settings',key);for(const source of sources)await remove('sourceState',source.bookSourceUrl);await restoreData(original);}
}
