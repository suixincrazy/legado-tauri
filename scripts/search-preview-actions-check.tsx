import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {SearchResultPreview} from '../src/SearchResultPreview';
import {backupData,restoreData,put,remove} from '../src/storage';
import type {Book,SearchResult,Source} from '../src/model';
import baseCss from '../src/styles.css?raw';
import classicCss from '../src/legado.css?raw';
import previewCss from '../src/search-result-preview.css?raw';

export async function checkSearchPreviewActions(){
 const original=await backupData(),oldFetch=window.fetch,host=document.createElement('div'),style=document.createElement('style');
 const viewport=document.querySelector<HTMLMetaElement>('meta[name="viewport"]'),oldViewport=viewport?.content,meta=viewport||document.createElement('meta');meta.name='viewport';meta.content='width=device-width, initial-scale=1';if(!viewport)document.head.append(meta);
 style.textContent=baseCss+'\n'+classicCss+'\n'+previewCss;document.head.append(style);document.body.append(host);const root=createRoot(host);
 const source:Source={bookSourceName:'Public preview actions',bookSourceUrl:'https://preview-actions.example.com',ruleBookInfo:{name:'h1@text',author:'p@text',intro:'section@text'},ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'}};
 const items:SearchResult[]=[0,1].map(index=>({name:'Public preview actions',author:'Public Writer',sourceUrl:source.bookSourceUrl,sourceName:source.bookSourceName,url:source.bookSourceUrl+'/book/'+index,intro:'<p>'+('Public long introduction. '.repeat(160))+'</p><p>Public final line.</p>'}));
 let mode:'slow'|'error'|'normal'='slow',aborted=0,requests=0,closed=0,chosen='',added:Book|undefined;
 const ensure=(condition:unknown,message:string)=>{if(!condition)throw Error('Preview actions: '+message);};
 const ready=async(check:()=>boolean)=>{const end=Date.now()+6000;while(!check()){if(Date.now()>end)throw Error('Preview actions timeout: '+host.textContent);await new Promise(resolve=>setTimeout(resolve,10));}};
 const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
 const content=()=>host.querySelector<HTMLElement>('.search-preview-content')!;
 const button=(name:string)=>{const found=[...host.querySelectorAll<HTMLButtonElement>('.search-preview-actions button')].find(node=>node.textContent===name);ensure(found,'missing '+name);return found!;};
 const visible=()=>{
  const nodes=[...host.querySelectorAll<HTMLButtonElement>('.search-preview-actions button')];ensure(nodes.length===3,'three actions');
  for(const node of nodes){const r=node.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);ensure(r.width>=44&&r.height>=44&&r.x>=0&&r.y>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&!!hit&&(node===hit||node.contains(hit)),JSON.stringify({name:node.textContent,x:r.x,y:r.y,w:r.width,h:r.height,viewport:[innerWidth,innerHeight]}));}
  const feedback=host.querySelector<HTMLElement>('.search-preview-feedback');if(feedback){const r=feedback.getBoundingClientRect();ensure(r.height>0&&r.height<=64&&r.top>=0&&r.bottom<=nodes[0].getBoundingClientRect().top,'visible bounded loading/error feedback');}
  return nodes.map(node=>{const r=node.getBoundingClientRect();return [r.x,r.y,r.width,r.height];});
 };
 const click=(name:string)=>{visible();const node=button(name);ensure(!node.disabled,name+' enabled');flushSync(()=>node.click());};
 const snapshot=async()=>{const value=await backupData();value.created='public';return JSON.stringify(value);};
 const mount=async()=>{flushSync(()=>root.render(<SearchResultPreview items={items} sources={[source]} books={[]} close={()=>{closed++;flushSync(()=>root.render(<span/>));}} choose={value=>{chosen=value.url;}} added={value=>{added=value;}}/>));await frame();};
 window.fetch=async(_url,options)=>{
  requests++;
  if(mode==='slow')return new Promise<Response>((_resolve,reject)=>{const stop=()=>{aborted++;reject(new DOMException('Public cancellation','AbortError'));};if(options?.signal?.aborted)stop();else options?.signal?.addEventListener('abort',stop,{once:true});});
  if(mode==='error')throw Error('Public failure. '.repeat(120));
  return new Response('<html><body><h1>Public preview actions</h1><p>Public Writer</p><section>Public loaded intro</section><a href="/chapter/public">Public chapter</a></body></html>',{status:200});
 };
 try{
  await put('sources',source.bookSourceUrl,source);const before=await snapshot();await mount();
  ensure(content().scrollHeight>content().clientHeight+100,'long content scrolls');ensure(content().clientHeight>44,'readable content height');const initial=JSON.stringify(visible());
  content().scrollTop=content().scrollHeight;await frame();ensure(JSON.stringify(visible())===initial,'actions fixed while reading');ensure(content().scrollTop>0&&content().textContent!.includes('Public final line.'),'full introduction remains available');content().scrollTop=0;
  click('加入书架');await ready(()=>requests===1);await frame();visible();ensure(button('书籍详情').disabled&&button('加入书架').disabled,'loading disables competing actions');click('取消加入');await ready(()=>aborted===1);ensure(await snapshot()===before,'cancel writes nothing');ensure(closed===1&&!added,'cancel dismissed');
  mode='error';await mount();click('加入书架');await ready(()=>!!host.querySelector('[role="alert"]'));await frame();visible();ensure(await snapshot()===before,'failure writes nothing');
  flushSync(()=>{const select=host.querySelector('select')!;select.value='1';select.dispatchEvent(new Event('change',{bubbles:true}));});mode='normal';click('加入书架');await ready(()=>!!added);await frame();visible();ensure(added!.url===items[1].url,'exact candidate saved');ensure(button('已在书架').disabled&&requests===3,'duplicate disabled');click('书籍详情');ensure(chosen===items[1].url&&closed===2,'details keeps candidate');
  return {scenario:'search-preview-actions',passed:true};
 }finally{flushSync(()=>root.unmount());host.remove();style.remove();if(viewport)viewport.content=oldViewport!;else meta.remove();window.fetch=oldFetch;if(added)await remove('books',added.id);await remove('sources',source.bookSourceUrl);await remove('sourceState',source.bookSourceUrl);await restoreData(original);}
}
