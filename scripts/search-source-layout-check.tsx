import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {BookSearch} from '../src/BookSearch';
import {Modal} from '../src/ui';
import {backupData,restoreData,put,remove} from '../src/storage';
import type {Source} from '../src/model';
import fixture from './fixtures/search-source-layout.json';

export async function checkSearchSourceLayout(){
 const original=await backupData(),oldFetch=window.fetch,host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const sources:Source[]=fixture.sources.map(s=>({bookSourceName:s.name,bookSourceUrl:'https://example.com/'+s.id,bookSourceGroup:'Limited',customOrder:s.order,searchUrl:'https://example.com/public/'+s.id+'?page={{page}}&key={{key}}',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',bookUrl:'$.url'}}));
 const ordered=(v:any):any=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,ordered(v[k])])):v;
 const same=(a:unknown,b:unknown)=>{if(JSON.stringify(ordered(a))!==JSON.stringify(ordered(b)))throw Error('Source layout mismatch '+JSON.stringify({a,b}));};
 const ready=async(check:()=>boolean)=>{const end=Date.now()+6000;while(!check()){if(Date.now()>end)throw Error('Source layout not ready: '+host.textContent);await new Promise(resolve=>setTimeout(resolve,10));}};
 const click=(label:string,scope:ParentNode=host)=>{const b=[...scope.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label);if(!b)throw Error('Missing source layout control '+label);flushSync(()=>b.click());};
 const toggle=(label='按书源分组')=>{click('搜索菜单');click(label);};
 const snapshot=async()=>{const data=await backupData();data.created='public';return data;};
 const sections=()=>[...host.querySelectorAll('.search-source-section')],sheet=()=>host.querySelector('.search-source-overlay')!;
 const requests:string[]=[];let slow=false,aborted=0,chosen='';
 window.fetch=async(url,options)=>{requests.push(String(url));if(slow)return new Promise<Response>((_resolve,reject)=>{const stop=()=>{aborted++;reject(new DOMException('Public cancel','AbortError'));};if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});});const u=new URL(String(url)),page=u.searchParams.get('page'),source=fixture.sources.find(s=>u.pathname.endsWith('/'+s.id))!;return new Response(JSON.stringify(source.rows.map(row=>({...row,url:row.url+'/'+page}))),{status:200});};
 const mount=async()=>{flushSync(()=>root.render(<Modal title="Public source layout" toolbarId="public-layout-toolbar" close={()=>{}}><BookSearch sources={sources} books={[]} prefill={fixture.query} toolbarId="public-layout-toolbar" manage={()=>{}} choose={result=>{chosen=result.url;}} open={()=>{}} notify={()=>{}}/></Modal>));await ready(()=>!!host.querySelector('form'));};
 const settled=()=>ready(()=>!host.querySelector('[aria-label="停止搜索"]'));
 try{
  await put('settings','searchHistory',fixture.history);await put('settings','searchOptions',fixture.options);await remove('settings','searchLayout');await mount();click('开始搜索');await settled();const before=await snapshot();
  toggle();same(sections().map(s=>s.getAttribute('aria-label')),['Alpha Public','Beta Public']);same(sections().map(s=>s.querySelectorAll('.search-source-card').length),[3,2]);same(requests.length,2);
  flushSync(()=>sections()[0].querySelectorAll<HTMLButtonElement>('.search-source-card')[1].click());same(chosen,'https://example.com/book/alpha-other/1');
  const after=await snapshot();same(after.managerPreferences,{...before.managerPreferences,searchLayout:'sources'});delete after.managerPreferences.searchLayout;same(after,before);
  click('加载下一页');await settled();same(sections().map(s=>s.querySelectorAll('.search-source-card').length),[6,4]);toggle('合并结果列表');same(requests.length,4);same(host.querySelectorAll('.original-search-result').length,3);toggle();
  click('查看书源结果 Alpha Public');await ready(()=>!!sheet()?.querySelector('.original-search-result'));click('关闭',sheet());same(requests.length,5);
  slow=true;click('加载下一页');await ready(()=>requests.length===7);toggle('合并结果列表');same(aborted,0);toggle();click('停止搜索');await ready(()=>aborted===2);same(sections().map(s=>s.querySelectorAll('.search-source-card').length),[6,4]);
  const saved=await snapshot();flushSync(()=>root.render(<span/>));await put('settings','searchLayout','list');await restoreData(saved);slow=false;await mount();click('开始搜索');await settled();same(sections().map(s=>s.querySelectorAll('.search-source-card').length),[3,2]);same(await snapshot(),saved);
  click('搜索菜单');click('清空搜索结果');same(sections().length,0);same(await snapshot(),saved);return {scenario:'search-source-layout',passed:true};
 }finally{flushSync(()=>root.unmount());host.remove();window.fetch=oldFetch;for(const key of ['searchLayout','searchOptions','searchHistory'])if(original.managerPreferences[key]===undefined)await remove('settings',key);for(const source of sources)await remove('sourceState',source.bookSourceUrl);await restoreData(original);}
}
