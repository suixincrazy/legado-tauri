import {defaultSourceCheckOptions} from './source-check-options';
import 'fake-indexeddb/auto';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import {checkSource} from './source-management';
import {fetchText} from './network';
import * as storage from './storage';
import type {Source} from './model';

vi.mock('./network',()=>({fetchText:vi.fn()}));
const source:Source={bookSourceUrl:'https://public-check.test',bookSourceName:'Public',customOrder:3,extra:{preserved:true},respondTime:10,checkResult:{status:'ok',time:1,message:'Prior',stages:['完成']},searchUrl:'/search',ruleSearch:{bookList:'a',name:'text',bookUrl:'href'},ruleBookInfo:{tocUrl:'a@href'},ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'},ruleContent:{content:'p@text'}};
const outcome={respondTime:25,checkResult:{status:'ok' as const,time:2,message:'Fresh',stages:['完成']}};
function response(url:string){return {url,status:200,body:url.endsWith('/search')?'<a href="/book">Public</a>':url.endsWith('/book')?'<a href="/toc">Contents</a>':url.endsWith('/toc')?'<a href="/chapter">Chapter</a>':'<p>Public body</p>'};}
beforeEach(async()=>{await storage.all('sources');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();await storage.saveSources([source]);});
afterEach(()=>vi.resetAllMocks());

for(const path of ['/search','/book','/toc','/chapter'])it('cancels transport during '+path+' without producing failure metadata',async()=>{
  let ready!:()=>void;const started=new Promise<void>(resolve=>{ready=resolve;}),controller=new AbortController();let canceled=false;
  vi.mocked(fetchText).mockImplementation(async(request,signal)=>{
    if(!request.url.endsWith(path))return response(request.url);
    expect(signal).toBeDefined();ready();return new Promise((_resolve,reject)=>signal!.addEventListener('abort',()=>{canceled=true;reject(new DOMException('Public canceled','AbortError'));},{once:true}));
  });
  const task=checkSource(source,'Public',{...defaultSourceCheckOptions,discovery:false},{signal:controller.signal},()=>{});const rejected=expect(task).rejects.toMatchObject({name:'AbortError'});
  await started;controller.abort();await rejected;expect(canceled).toBe(true);expect(await storage.all('sources')).toEqual([source]);
  expect(vi.mocked(fetchText).mock.calls.at(-1)![0].url).toBe(source.bookSourceUrl+path);
});
it('runs a new full check after cancellation and preserves ordinary failure reporting',async()=>{
  vi.mocked(fetchText).mockImplementation(async request=>response(request.url));const controller=new AbortController();controller.abort();
  await expect(checkSource(source,'Public',{...defaultSourceCheckOptions,discovery:false},{signal:controller.signal},()=>{})).rejects.toMatchObject({name:'AbortError'});expect(fetchText).not.toHaveBeenCalled();
  expect(await checkSource(source,'Public',{...defaultSourceCheckOptions,discovery:false},{},()=>{})).toMatchObject({checkResult:{status:'ok',stages:['搜索','搜索详情','搜索目录','搜索正文','完成']}});
  vi.mocked(fetchText).mockRejectedValue(Error('Public failure https://private.test/token=secret'));
  const failed=await checkSource(source,'Public',{...defaultSourceCheckOptions,discovery:false},{},()=>{});expect(failed.checkResult?.status).toBe('error');expect(failed.checkResult?.message).not.toContain('secret');
});
it('writes only current check metadata and leaves every other collection and source field exact',async()=>{
  await storage.put('settings','publicPreserved',{value:['unchanged']});const before=await storage.backupData(),[target]=await storage.sourceCheckTargets([source]);
  expect(await storage.saveSourceCheck(target,outcome)).toBe(true);const after=await storage.backupData();after.created=before.created;
  expect(after).toEqual({...before,sources:[{...source,...outcome}]});
  expect(await storage.saveSourceCheck(target,{...outcome,respondTime:99})).toBe(false);
});
it('rejects changed or deleted targets and never overwrites unrelated concurrent fields',async()=>{
  const [target]=await storage.sourceCheckTargets([source]);const changed={...source,bookSourceGroup:'Changed',extra:{current:true}};await storage.saveSources([changed]);
  expect(await storage.saveSourceCheck(target,outcome)).toBe(false);expect(await storage.all('sources')).toEqual([changed]);
  const [current]=await storage.sourceCheckTargets([changed]);await storage.remove('sources',source.bookSourceUrl);expect(await storage.saveSourceCheck(current,outcome)).toBe(false);expect(await storage.all('sources')).toEqual([]);
});
it('rejects a removed then identically recreated source and a newer identical result',async()=>{
  const [old]=await storage.sourceCheckTargets([source]);await storage.saveSources([source],[source.bookSourceUrl]);expect(await storage.saveSourceCheck(old,outcome)).toBe(false);
  const [next]=await storage.sourceCheckTargets([source]);expect(await storage.saveSourceCheck(next,{respondTime:source.respondTime,checkResult:source.checkResult})).toBe(true);expect(await storage.saveSourceCheck(next,outcome)).toBe(false);
});
it('filters stale selection before requests and handles property order independently',async()=>{
  const reordered=Object.fromEntries(Object.entries(source).reverse()) as Source;
  expect(await storage.sourceCheckTargets([reordered])).toHaveLength(1);
  expect(await storage.sourceCheckTargets([{...source,searchUrl:'/changed'},{...source,bookSourceUrl:'/missing'}])).toEqual([]);
});
for(const operation of ['put','edit','subscription','auto','restore'] as const)it('invalidates an old check when identical source data is replaced via '+operation,async()=>{
  const [target]=await storage.sourceCheckTargets([source]);
  if(operation==='put')await storage.put('sources',source.bookSourceUrl,source);
  else if(operation==='edit')await storage.saveEditedSource(source,source.bookSourceUrl);
  else if(operation==='subscription')await storage.importBookSourcesWithSubscription([source],new Set([source.bookSourceUrl]),true,true);
  else if(operation==='auto'){
    const entry={id:1,url:'https://public.test/rules',type:0};await storage.saveSourceSubscriptions([entry]);await storage.importSubscribedRules({type:0,items:[source]},new Set([source.bookSourceUrl]),'id:1',true,entry);
  }else await storage.restoreData(await storage.backupData());
  expect(await storage.saveSourceCheck(target,outcome)).toBe(false);
});
it('cancels an in-flight result transaction before it can write',async()=>{
  const [target]=await storage.sourceCheckTargets([source]),controller=new AbortController();
  const task=storage.saveSourceCheck(target,outcome,controller.signal);const rejected=expect(task).rejects.toMatchObject({name:'AbortError'});controller.abort();await rejected;expect(await storage.all('sources')).toEqual([source]);
});

it.each(['Public','  公共词  ','https://example.com/book','发现::/explore','++/toc','--/chapter','  '])('selects the configured keyword before the real search request %j',async keyword=>{
  const configured={...source,searchUrl:'/search?q={{key}}',ruleSearch:{...source.ruleSearch,checkKeyWord:keyword}};
  vi.mocked(fetchText).mockImplementation(async request=>({...response(request.url),body:'<a href="/book">Public</a>'}));
  const result=await checkSource(configured,'Fallback',{...defaultSourceCheckOptions,discovery:false,info:false,toc:false,content:false},{},()=>{});
  expect(result.checkResult?.status).toBe('ok');const expected=['Public','  公共词  '].includes(keyword)?keyword:'Fallback';
  expect(new URL(vi.mocked(fetchText).mock.calls[0][0].url).searchParams.get('q')).toBe(expected);
});
it('accepts an empty manager fallback when the source keyword is valid and rejects both empty before transport',async()=>{
  vi.mocked(fetchText).mockImplementation(async request=>response(request.url));
  expect((await checkSource({...source,ruleSearch:{...source.ruleSearch,checkKeyWord:'Public'}},'',{...defaultSourceCheckOptions,discovery:false},{},()=>{})).checkResult?.status).toBe('ok');
  vi.mocked(fetchText).mockClear();expect((await checkSource(source,'',defaultSourceCheckOptions,{},()=>{})).checkResult?.status).toBe('error');expect(fetchText).not.toHaveBeenCalled();
});
