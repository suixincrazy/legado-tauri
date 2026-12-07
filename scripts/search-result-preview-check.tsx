import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {BookSearch} from '../src/BookSearch';
import {Modal} from '../src/ui';
import {backupData,restoreData,put,remove,all} from '../src/storage';
import type {Book,Source} from '../src/model';
import fixture from './fixtures/search-result-preview.json';

export async function checkSearchResultPreview(){
 const original=await backupData(),oldFetch=window.fetch,host=document.createElement('div');document.body.append(host);const root=createRoot(host);
 const sources:Source[]=fixture.sources.map(s=>({bookSourceName:s.name,bookSourceUrl:'https://preview.example.com/'+s.id,customOrder:s.order,searchUrl:'https://preview.example.com/public/'+s.id+'?page={{page}}&key={{key}}',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',bookUrl:'$.url',intro:'$.intro'},ruleBookInfo:{name:'h1@text',author:'p@text',intro:'section@text'},ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'}}));
 const ordered=(v:any):any=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,ordered(v[k])])):v;
 const same=(a:unknown,b:unknown)=>{if(JSON.stringify(ordered(a))!==JSON.stringify(ordered(b)))throw Error('Search preview mismatch '+JSON.stringify({a,b}));};
 const ready=async(check:()=>boolean)=>{const end=Date.now()+6000;while(!check()){if(Date.now()>end)throw Error('Search preview not ready: '+host.textContent);await new Promise(resolve=>setTimeout(resolve,10));}};
 const click=(label:string,scope:ParentNode=host)=>{const b=[...scope.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label);if(!b)throw Error('Missing preview control '+label);flushSync(()=>b.click());};
 const snapshot=async()=>{const d=await backupData();d.created='public';return d;};
 const preview=()=>host.querySelector('.search-result-preview')!,requests:string[]=[],added:Book[]=[];let slow=false,aborted=0,chosen='';
 window.fetch=async(url,options)=>{requests.push(String(url));const u=new URL(String(url));if(u.pathname.startsWith('/public/')){const source=fixture.sources.find(s=>u.pathname.endsWith('/'+s.id))!;return new Response(JSON.stringify(source.rows.map(row=>({...row,intro:fixture.intro}))),{status:200});}if(slow)return new Promise<Response>((_resolve,reject)=>{const stop=()=>{aborted++;reject(new DOMException('Public cancellation','AbortError'));};if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});});return new Response('<html><body><h1>Public shared</h1><p>Writer</p><section>Public loaded synopsis</section><a href="/chapter/public">Public chapter</a></body></html>',{status:200});};
 const mount=async()=>{flushSync(()=>root.render(<Modal title="Public preview" toolbarId="preview-toolbar" close={()=>{}}><BookSearch sources={sources} books={added} prefill={fixture.query} toolbarId="preview-toolbar" manage={()=>{}} choose={value=>{chosen=value.url;}} onAdded={value=>{added.push(value);}} open={()=>{}} notify={()=>{}}/></Modal>));await ready(()=>!!host.querySelector('form'));};
 const peek=(node=host.querySelector('.original-search-result')!)=>flushSync(()=>node.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true})));
 const select=(value:number)=>flushSync(()=>{const node=preview().querySelector('select')!;node.value=String(value);node.dispatchEvent(new Event('change',{bubbles:true}));});
 try{
  for(const source of sources)await put('sources',source.bookSourceUrl,source);await put('settings','searchHistory',fixture.history);await put('settings','searchOptions',fixture.options);await remove('settings','searchLayout');await mount();click('开始搜索');await ready(()=>!host.querySelector('[aria-label="停止搜索"]'));const before=await snapshot();
  peek();same(preview().querySelectorAll('option').length,3);same(preview().querySelector('script,img'),null);same(preview().textContent!.includes('Second & final paragraph.'),true);same(requests.length,2);click('关闭预览',preview());same(await snapshot(),before);
  peek();select(1);click('书籍详情',preview());same(chosen,'https://preview.example.com/book/alpha-other');same(requests.length,2);
  peek();slow=true;click('加入书架',preview());await ready(()=>requests.length===3);click('取消加入',preview());await ready(()=>aborted===1);same(await snapshot(),before);same(added.length,0);
  slow=false;peek();select(1);click('加入书架',preview());await ready(()=>added.length===1);same(added[0].url,'https://preview.example.com/book/alpha-other');same(added[0].chapters[0].title,'Public chapter');same(requests.length,4);const saved=await snapshot(),without=JSON.parse(JSON.stringify(saved));without.books=before.books;same(without,before);click('已在书架',preview());same(requests.length,4);click('关闭预览',preview());
  click('搜索菜单');click('按书源分组');peek(host.querySelector('.search-source-card')!);click('关闭预览',preview());click('查看书源结果 Alpha Public');await ready(()=>!!host.querySelector('.search-source-overlay .original-search-result'));peek(host.querySelector('.search-source-overlay .original-search-result')!);click('关闭预览',preview());click('关闭',host.querySelector('.search-source-overlay')!);same(requests.length,5);
  const final=await snapshot();flushSync(()=>root.render(<span/>));await remove('books',added[0].id);await put('settings','searchLayout','list');await restoreData(final);same(await snapshot(),final);same((await all<Book>('books')).some(book=>book.id===added[0].id),true);
  return {scenario:'search-result-preview',passed:true};
 }finally{flushSync(()=>root.unmount());host.remove();window.fetch=oldFetch;for(const value of added)await remove('books',value.id);for(const key of ['searchLayout','searchOptions','searchHistory'])if(original.managerPreferences[key]===undefined)await remove('settings',key);for(const source of sources){await remove('sources',source.bookSourceUrl);await remove('sourceState',source.bookSourceUrl);}await restoreData(original);}
}
