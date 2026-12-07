import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {BookSearch} from '../src/BookSearch';
import {Modal} from '../src/ui';
import {backupData,restoreData,put,remove} from '../src/storage';
import {defaultSearchOptions} from '../src/search-model';
import type {Source} from '../src/model';
import fixture from './fixtures/search-source-results.json';

export async function checkSearchSourceResults(){
 const original=await backupData(),fetchBefore=window.fetch,host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const sources:Source[]=fixture.sources.map(({id,...source})=>({...source,bookSourceUrl:'https://example.com/'+id,searchUrl:'https://example.com/public/'+id+'?page={{page}}&key={{key}}',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',bookUrl:'$.url'}}));
 const ordered=(v:any):any=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,ordered(v[k])])):v;
 const same=(a:unknown,b:unknown)=>{if(JSON.stringify(ordered(a))!==JSON.stringify(ordered(b)))throw Error('Public source results mismatch '+JSON.stringify({a,b}));};
 const ready=async(check:()=>boolean)=>{const end=Date.now()+6000;while(!check()){if(Date.now()>end)throw Error('Public source results did not settle: '+host.textContent);await new Promise(resolve=>setTimeout(resolve,10));}};
 const click=(label:string,scope:ParentNode=host)=>{const b=[...scope.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label);if(!b)throw Error('Missing source results control '+label+' after '+requests.length+' requests: '+scope.textContent);flushSync(()=>b.click());};
 const sheet=()=>host.querySelector('.search-source-overlay')!;
 const settled=()=>ready(()=>!host.querySelector('[aria-label="停止搜索"]')&&![...host.querySelectorAll('button')].some(b=>b.textContent==='停止加载'));
 const requests:string[]=[];let slow=false,fail=false,empty=false,aborted=0,chosen='';
 window.fetch=async(input,options)=>{const url=new URL(String(input));requests.push(url.href);if(slow)return new Promise<Response>((_resolve,reject)=>{const stop=()=>{aborted++;reject(new DOMException('Public cancel','AbortError'));};if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});});if(fail){fail=false;return new Response('Public source failure',{status:503});}const id=url.pathname.split('/').at(-1),rows=empty?[]:(fixture.pages as any)[url.searchParams.get('page')!]||[];return new Response(JSON.stringify(rows.map((row:any)=>({...row,url:'https://example.com/'+id+'/'+row.id}))),{status:200});};
 const mount=async()=>{flushSync(()=>root.render(<Modal title="Public search" toolbarId="public-source-results-toolbar" close={()=>{throw Error('Parent closed');}}><BookSearch sources={sources} books={[]} prefill="Public" toolbarId="public-source-results-toolbar" manage={()=>{}} choose={item=>{chosen=item.url;}} open={()=>{}} notify={()=>{}}/></Modal>));await ready(()=>!!host.querySelector('form'));};
 try{
  await put('settings','searchOptions',{...defaultSearchOptions,scope:'groups',selected:['Public']});await mount();click('开始搜索');await ready(()=>requests.length===2);await settled();same(host.querySelectorAll('.original-search-result').length,8);const baseline=await backupData();
  click('查看书源结果 Alpha Public');await ready(()=>requests.length===3);await settled();same(sheet().querySelectorAll('.original-search-result').length,8);
  fail=true;click('加载下一页',sheet());await settled();same(sheet().querySelector('[role="alert"]')?.textContent?.includes('HTTP 503'),true);click('重试',sheet());await ready(()=>requests.length===5);await settled();same(sheet().querySelectorAll('.original-search-result').length,10);same(requests.slice(-2).map(url=>new URL(url).searchParams.get('page')),['2','2']);
  click('关闭',sheet());click('查看书源结果 Alpha Public');same(requests.length,5);same(sheet().querySelectorAll('.original-search-result').length,10);
  slow=true;click('加载下一页',sheet());await ready(()=>requests.length===6);click('关闭',sheet());await ready(()=>aborted===1);click('查看书源结果 Alpha Public');same(requests.length,6);slow=false;click('继续加载',sheet());await ready(()=>requests.length===7);await settled();same(sheet().textContent!.includes('已显示全部结果'),true);same(requests.slice(-2).map(url=>new URL(url).searchParams.get('page')),['3','3']);
  flushSync(()=>sheet().querySelector<HTMLButtonElement>('.original-search-result')!.click());same(chosen,'https://example.com/Alpha/one');same(sheet(),null);
  slow=true;click('查看书源结果 Beta Public');await ready(()=>requests.length===8);click('停止加载',sheet());await ready(()=>aborted===2);slow=false;click('继续加载',sheet());await ready(()=>requests.length===9);await settled();same(sheet().querySelectorAll('.original-search-result').length,8);click('关闭',sheet());
  empty=true;click('查看书源结果 Alpha Public');await ready(()=>requests.length===10);await settled();same(sheet().textContent!.includes('没有搜索到书籍'),true);empty=false;click('关闭',sheet());
  const final=await backupData();final.created=baseline.created;same(final,baseline);await put('settings','searchOptions',defaultSearchOptions);await restoreData(baseline);const restored=await backupData();restored.created=baseline.created;same(restored,baseline);
  flushSync(()=>root.render(<span/>));await mount();click('开始搜索');await ready(()=>requests.length===12);await settled();click('查看书源结果 Alpha Public');await ready(()=>requests.length===13);await settled();same(sheet().querySelectorAll('.original-search-result').length,8);const remounted=await backupData();remounted.created=baseline.created;same(remounted,baseline);
  return {scenario:'search-source-results',passed:true};
 }finally{flushSync(()=>root.unmount());host.remove();window.fetch=fetchBefore;for(const key of ['searchOptions','searchHistory'])if(original.managerPreferences[key]===undefined)await remove('settings',key);for(const source of sources)await remove('sourceState',source.bookSourceUrl);await restoreData(original);}
}
