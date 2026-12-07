import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {BookSearch} from '../src/BookSearch';
import {Modal} from '../src/ui';
import {backupData,restoreData,put,remove} from '../src/storage';
import type {Source} from '../src/model';
import fixture from './fixtures/search-history.json';

export async function checkSearchHistory(){
 const original=await backupData(),oldFetch=window.fetch,host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const source:Source={bookSourceName:'Public source',bookSourceGroup:'Limited',bookSourceUrl:'https://example.com/history',searchUrl:'https://example.com/public?page={{page}}&key={{key}}',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',bookUrl:'$.url'}};
 const ordered=(v:any):any=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,ordered(v[k])])):v;
 const same=(a:unknown,b:unknown)=>{if(JSON.stringify(ordered(a))!==JSON.stringify(ordered(b)))throw Error('Public history mismatch '+JSON.stringify({a,b}));};
 const ready=async(check:()=>boolean)=>{const end=Date.now()+6000;while(!check()){if(Date.now()>end)throw Error('Public history did not settle: '+host.textContent);await new Promise(resolve=>setTimeout(resolve,10));}};
 const click=(label:string,scope:ParentNode=host)=>{const b=[...scope.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label);if(!b)throw Error('Missing history control '+label);flushSync(()=>b.click());};
 const input=(value:string)=>{const el=host.querySelector<HTMLInputElement>('input[aria-label="书名或作者"]')!;flushSync(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));});};
 const names=()=>[...host.querySelectorAll('.history-row .history-item>span:last-child')].map(el=>el.textContent);
 const dialog=()=>host.querySelector('[role="dialog"][aria-label="清空搜索历史"]')!;
 const requests:string[]=[];let slow=false,aborted=0;
 window.fetch=async(url,options)=>{requests.push(String(url));if(slow)return new Promise<Response>((_resolve,reject)=>{const stop=()=>{aborted++;reject(new DOMException('Public cancel','AbortError'));};if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});});return new Response('[]',{status:200});};
 const mount=async()=>{flushSync(()=>root.render(<Modal title="Public search" toolbarId="public-history-toolbar" close={()=>{}}><BookSearch sources={[source]} books={[]} toolbarId="public-history-toolbar" manage={()=>{}} choose={()=>{}} open={()=>{}} notify={()=>{}}/></Modal>));await ready(()=>!!host.querySelector('form'));};
 const snapshot=async()=>{const data=await backupData();data.created='public';return data;};
 try{
  await put('settings','searchHistory',fixture.history);await put('settings','searchOptions',fixture.options);await mount();const before=await snapshot();same(names(),fixture.history);
  input('  PUBLIC  ');same(names(),['Public Alpha','public 中文']);click('清空');same(dialog().textContent?.includes('全部 4 条'),true);click('取消',dialog());same(await snapshot(),before);same(requests,[]);
  input('missing');same(names(),[]);same(host.textContent?.includes('没有匹配的搜索历史'),true);input('public');click('删除搜索历史 Public Alpha');await ready(()=>names().length===1);const deleted=await snapshot();before.managerPreferences.searchHistory=fixture.history.filter(w=>w!=='Public Alpha');same(deleted,before);
  click('public 中文');await ready(()=>requests.length===1&&!host.querySelector('[aria-label="停止搜索"]'));same(new URL(requests[0]).searchParams.get('key'),'public 中文');same(new URL(requests[0]).searchParams.get('page'),'1');const used=await snapshot();same(used.managerPreferences.searchHistory,['public 中文','Hidden Beta',fixture.history[3]]);same(used.managerPreferences.searchOptions,fixture.options);
  slow=true;click('开始搜索');await ready(()=>requests.length===2);input('missing');click('清空');click('清空全部',dialog());click('停止搜索');await ready(()=>aborted===1);same(host.textContent?.includes('暂无搜索历史'),true);const cleared=await snapshot();used.managerPreferences.searchHistory=[];same(cleared,used);
  flushSync(()=>root.render(<span/>));await mount();same(names(),[]);await restoreData(deleted);flushSync(()=>root.render(<span/>));await mount();same(names(),fixture.history.filter(w=>w!=='Public Alpha'));same(await snapshot(),deleted);
  return {scenario:'search-history',passed:true};
 }finally{flushSync(()=>root.unmount());host.remove();window.fetch=oldFetch;for(const key of ['searchOptions','searchHistory'])if(original.managerPreferences[key]===undefined)await remove('settings',key);await remove('sourceState',source.bookSourceUrl);await restoreData(original);}
}
