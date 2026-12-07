import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {BookSearch} from '../src/BookSearch';
import {Modal} from '../src/ui';
import {backupData,restoreData,put,remove} from '../src/storage';
import type {Source} from '../src/model';
import fixture from './fixtures/search-results-clear.json';

export async function checkSearchResultsClear(){
 const original=await backupData(),oldFetch=window.fetch,host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const source:Source={bookSourceName:'Public source',bookSourceGroup:'Limited',bookSourceUrl:'https://example.com/clear',searchUrl:'https://example.com/public?page={{page}}&key={{key}}',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',bookUrl:'$.url',intro:'$.intro'}};
 const ordered=(v:any):any=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,ordered(v[k])])):v;
 const same=(a:unknown,b:unknown)=>{if(JSON.stringify(ordered(a))!==JSON.stringify(ordered(b)))throw Error('Public clear mismatch '+JSON.stringify({a,b}));};
 const ready=async(check:()=>boolean)=>{const end=Date.now()+6000;while(!check()){if(Date.now()>end)throw Error('Public clear did not settle: '+host.textContent);await new Promise(resolve=>setTimeout(resolve,10));}};
 const click=(label:string,scope:ParentNode=host)=>{const b=[...scope.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label);if(!b)throw Error('Missing clear control '+label);flushSync(()=>b.click());};
 const input=(value:string)=>{const el=host.querySelector<HTMLInputElement>('input[aria-label="书名或作者"]')!;flushSync(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));});};
 const clear=()=>{click('搜索菜单');click('清空搜索结果');};
 const snapshot=async()=>{const data=await backupData();data.created='public';return data;};
 const sheet=()=>host.querySelector('.search-source-overlay')!;
 const idle=()=>{same(host.querySelector<HTMLInputElement>('input[aria-label="书名或作者"]')!.value,'');same(host.querySelectorAll('.original-search-result').length,0);same(!!host.querySelector('.search-progress,.search-stop,.search-source-links,.search-empty,.search-error-link,.search-load-more,.search-source-overlay'),false);same([...host.querySelectorAll('.history-row .history-item>span:last-child')].map(el=>el.textContent),fixture.history);};
 const requests:string[]=[];let mode='normal',aborted=0;
 window.fetch=async(url,options)=>{requests.push(String(url));if(mode==='slow')return new Promise<Response>((_resolve,reject)=>{const stop=()=>{aborted++;reject(new DOMException('Public cancel','AbortError'));};if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});});if(mode==='error')return new Response('Public failure',{status:503});const page=new URL(String(url)).searchParams.get('page');return new Response(JSON.stringify(fixture.rows.map(row=>({...row,url:row.url+'/'+page,name:row.name+' '+page}))),{status:200});};
 const mount=async()=>{flushSync(()=>root.render(<Modal title="Public search" toolbarId="public-clear-toolbar" close={()=>{}}><BookSearch sources={[source]} books={[]} prefill={fixture.query} toolbarId="public-clear-toolbar" manage={()=>{}} choose={()=>{}} open={()=>{}} notify={()=>{}}/></Modal>));await ready(()=>!!host.querySelector('form'));};
 const settled=()=>ready(()=>!host.querySelector('[aria-label="停止搜索"]'));
 try{
  await put('settings','searchHistory',fixture.history);await put('settings','searchOptions',fixture.options);await mount();const before=await snapshot();
  click('开始搜索');await settled();click('加载下一页');await settled();same(host.querySelectorAll('.original-search-result').length,2);input('Unsubmitted');clear();idle();same(await snapshot(),before);
  click('Public');await settled();same(new URL(requests.at(-1)!).searchParams.get('page'),'1');click('查看书源结果 Public source');await ready(()=>!!sheet()?.querySelector('.original-search-result'));click('关闭',sheet());clear();idle();
  mode='slow';click('Public');await ready(()=>requests.length===5);clear();await ready(()=>aborted===1);idle();same(await snapshot(),before);
  mode='normal';click('Public');await settled();click('查看书源结果 Public source');await ready(()=>!!sheet()?.querySelector('.original-search-result'));same(requests.length,7);same(new URL(requests.at(-1)!).searchParams.get('page'),'1');click('关闭',sheet());clear();
  mode='error';click('Public');await settled();same(!!host.querySelector('.search-error-link'),true);clear();idle();same(await snapshot(),before);
  flushSync(()=>root.render(<span/>));await mount();clear();idle();same(await snapshot(),before);await restoreData(before);same(await snapshot(),before);
  return {scenario:'search-results-clear',passed:true};
 }finally{flushSync(()=>root.unmount());host.remove();window.fetch=oldFetch;for(const key of ['searchOptions','searchHistory'])if(original.managerPreferences[key]===undefined)await remove('settings',key);await remove('sourceState',source.bookSourceUrl);await restoreData(original);}
}
