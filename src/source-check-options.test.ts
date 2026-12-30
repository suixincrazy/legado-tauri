import 'fake-indexeddb/auto';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {checkSource} from './source-management';
import {fetchText} from './network';
import {clearExploreCache} from './source-explore-cache';
import {defaultSourceCheckOptions,sourceCheckDependencies,validateSourceCheckOptions,SOURCE_CHECK_OPTIONS_KEY,type SourceCheckOptions} from './source-check-options';
import * as storage from './storage';
import type {Source} from './model';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

vi.mock('./network',()=>({fetchText:vi.fn()}));
const source:Source={bookSourceUrl:'https://public-options.test/base',bookSourceName:'Public',searchUrl:'/search',exploreUrl:'Public::/explore',ruleSearch:{bookList:'a',name:'text',bookUrl:'href'},ruleBookInfo:{tocUrl:'a@href'},ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'},ruleContent:{content:'p@text'}};
const searchOnly={...defaultSourceCheckOptions,discovery:false};
const discoveryOnly={...defaultSourceCheckOptions,search:false};
const domainOnly:SourceCheckOptions={timeoutSeconds:1,concurrency:1,quickMode:false,writeSourceComment:true,domain:true,search:false,discovery:false,info:false,toc:false,content:false};
const paths=()=>vi.mocked(fetchText).mock.calls.map(([request])=>new URL(request.url).pathname);
function response(url:string){const path=new URL(url).pathname;return {url,status:200,body:path==='/search'||path==='/explore'?'<a href="'+path+'-book">Public</a>':path.endsWith('-book')?'<a href="'+path+'-toc">Contents</a>':path.endsWith('-toc')?'<a href="'+path+'-chapter">Chapter</a>':'<p>Public body</p>'};}
beforeEach(async()=>{await storage.all('sources');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();await clearExploreCache();vi.mocked(fetchText).mockImplementation(async request=>response(request.url));});
afterEach(()=>vi.resetAllMocks());

it('executes both complete branches in order without silently sharing the search result',async()=>{
  const result=await checkSource(source,'Public',defaultSourceCheckOptions,{},()=>{});
  expect(result.checkResult?.status).toBe('ok');expect(paths()).toEqual(['/search','/search-book','/search-book-toc','/search-book-toc-chapter','/explore','/explore-book','/explore-book-toc','/explore-book-toc-chapter']);
  expect(result.checkResult?.stages).toEqual(['搜索','搜索详情','搜索目录','搜索正文','发现分类','发现','发现详情','发现目录','发现正文','完成']);
});
it('does not request disabled info, toc or content stages',async()=>{
  for(const flags of [{info:false,toc:false,content:false},{info:true,toc:false,content:false},{info:true,toc:true,content:false}]){
    vi.mocked(fetchText).mockClear();const result=await checkSource(source,'Public',{...searchOnly,...flags},{},()=>{});expect(result.checkResult?.status).toBe('ok');
    expect(paths()).toEqual(['/search',...(flags.info?['/search-book']:[]),...(flags.toc?['/search-book-toc']:[])]);
  }
});
it('allows discovery without a search keyword and does not request search',async()=>{
  const result=await checkSource(source,'',discoveryOnly,{},()=>{});expect(result.checkResult?.status).toBe('ok');expect(paths()[0]).toBe('/explore');expect(paths().some(path=>path.includes('search'))).toBe(false);
});
it('checks source origin using HEAD without cookies and accepts an HTTP error as connectivity only',async()=>{
  vi.mocked(fetchText).mockResolvedValue({url:'https://public-options.test/',status:403,body:''});
  expect((await checkSource(source,'',domainOnly,{},()=>{})).checkResult).toMatchObject({status:'ok',stages:['域名','完成']});
  expect(vi.mocked(fetchText).mock.calls[0][0]).toEqual({url:'https://public-options.test/',method:'HEAD',cookieJar:false});
});
it('reports invalid domains and connection failures before starting rule requests',async()=>{
  expect((await checkSource({...source,bookSourceUrl:'source-id'},'',domainOnly,{},()=>{})).checkResult?.status).toBe('error');expect(fetchText).not.toHaveBeenCalled();
  vi.mocked(fetchText).mockRejectedValue(Error('Unreachable'));const result=await checkSource(source,'Public',{...defaultSourceCheckOptions,domain:true},{},()=>{});expect(result.checkResult?.status).toBe('error');expect(paths()).toEqual(['/']);
});
for(const variant of [{exploreUrl:''},{enabledExplore:false}])it('reports discovery skip without turning an empty run into success '+JSON.stringify(variant),async()=>{
  const target={...source,...variant};expect((await checkSource(target,'',discoveryOnly,{},()=>{})).checkResult?.message).toBe('没有可执行的校验项目');expect(fetchText).not.toHaveBeenCalled();
  expect((await checkSource(target,'Public',defaultSourceCheckOptions,{},()=>{})).checkResult?.status).toBe('ok');expect(paths()).toHaveLength(4);
});
it('rejects unsupported text source checks and empty or control-only discovery lists',async()=>{
  expect((await checkSource({...source,bookSourceType:1},'Public',searchOnly,{},()=>{})).checkResult?.status).toBe('error');
  for(const exploreUrl of ['[]','[{"title":"Control","url":"/explore","type":"button"}]','[{"title":"ERROR: invalid","url":"/explore"}]'])expect((await checkSource({...source,exploreUrl},'',discoveryOnly,{},()=>{})).checkResult?.status).toBe('error');
  expect(fetchText).not.toHaveBeenCalled();
});
it('still checks discovery after search failure and retains failure if the other branch succeeds',async()=>{
  vi.mocked(fetchText).mockImplementation(async request=>request.url.endsWith('/search')?{url:request.url,body:'',status:200}:response(request.url));
  const result=await checkSource(source,'Public',defaultSourceCheckOptions,{},()=>{});expect(result.checkResult?.status).toBe('error');expect(result.checkResult?.message).toContain('搜索');expect(paths()).toContain('/explore-book-toc-chapter');
});
it('reports an empty discovery result even when search succeeded',async()=>{
  vi.mocked(fetchText).mockImplementation(async request=>request.url.endsWith('/explore')?{url:request.url,body:'',status:200}:response(request.url));
  const result=await checkSource(source,'Public',defaultSourceCheckOptions,{},()=>{});expect(result.checkResult?.status).toBe('error');expect(result.checkResult?.message).toContain('没有发现结果');
});
it('refreshes dynamic discovery categories for every check',async()=>{
  const target={...source,exploreUrl:'@js:java.ajax("https://public-options.test/categories")'};let version=0;
  vi.mocked(fetchText).mockImplementation(async request=>request.url.endsWith('/categories')?{url:request.url,body:JSON.stringify([{title:'Public',url:++version===1?'/explore':'/fresh'}]),status:200}:response(request.url));
  await checkSource(target,'',{...discoveryOnly,info:false,toc:false,content:false},{},()=>{});await checkSource(target,'',{...discoveryOnly,info:false,toc:false,content:false},{},()=>{});
  expect(paths()).toEqual(['/categories','/explore','/categories','/fresh']);
});
it('distinguishes the total timeout from explicit cancellation and aborts the transport',async()=>{
  let aborted=0;vi.mocked(fetchText).mockImplementation(async(_request,signal)=>new Promise((_resolve,reject)=>signal!.addEventListener('abort',()=>{aborted++;reject(new DOMException('Stopped','AbortError'));},{once:true})));
  const result=await checkSource(source,'',domainOnly,{},()=>{});expect(result.checkResult?.message).toBe('校验超时（1 秒）');expect(result.checkResult?.status).toBe('error');expect(aborted).toBe(1);
  const controller=new AbortController(),task=checkSource(source,'',domainOnly,{signal:controller.signal},()=>{});const rejected=expect(task).rejects.toMatchObject({name:'AbortError'});await vi.waitFor(()=>expect(fetchText).toHaveBeenCalledTimes(2));controller.abort();await rejected;expect(aborted).toBe(2);
});
it('uses a single deadline across stages and never starts work after timeout',async()=>{
  let canceled=false,started!:()=>void;
  const details=new Promise<void>(resolve=>{started=resolve;});
  vi.useFakeTimers({toFake:['Date','setTimeout','clearTimeout']});
  try{
    vi.mocked(fetchText).mockImplementation(async(request,signal)=>{
      if(request.url.endsWith('/search')){
        vi.advanceTimersByTime(650);
        return response(request.url);
      }
      return new Promise((_resolve,reject)=>{
        signal!.addEventListener('abort',()=>{canceled=true;reject(new DOMException('Stopped','AbortError'));},{once:true});
        started();
      });
    });
    const task=checkSource(source,'Public',{...searchOnly,timeoutSeconds:1},{},()=>{});
    await Promise.race([details,task]);
    expect(paths()).toEqual(['/search','/search-book']);
    vi.advanceTimersByTime(349);
    expect(canceled).toBe(false);
    vi.advanceTimersByTime(1);
    expect(canceled).toBe(true);
    const result=await task;
    expect(result.respondTime).toBe(1000);
    expect(result.checkResult?.message).toBe('校验超时（1 秒）');
    expect(paths()).toEqual(['/search','/search-book']);
  }finally{vi.useRealTimers();}
});
it('reports a transport AbortError without caller cancellation as a retryable failure',async()=>{
  vi.mocked(fetchText).mockRejectedValue(new DOMException('Request timed out','AbortError'));expect((await checkSource(source,'',domainOnly,{},()=>{})).checkResult).toMatchObject({status:'error',message:'请求中断或超时，请重试'});
});
it('interrupts synchronous source script work at the total deadline without waiting for its timer',async()=>{
  const start=Date.now(),target={...source,mainJs:'function search(){while(true){}}'};
  const result=await checkSource(target,'Public',{...searchOnly,timeoutSeconds:1},{},()=>{});
  expect(result.checkResult?.message).toBe('校验超时（1 秒）');expect(Date.now()-start).toBeLessThan(1800);expect(fetchText).not.toHaveBeenCalled();
});
it('checks pure JS sources without invoking disabled chapter functions',async()=>{
  const target={...source,mainJs:'function search(){return [{name:"Public",bookUrl:"/book"}]} function getBookInfo(book){return {name:book.name,tocUrl:"/toc"}} function getChapters(){throw Error("unexpected chapters")}'};
  expect((await checkSource(target,'Public',{...searchOnly,toc:false,content:false},{},()=>{})).checkResult?.status).toBe('ok');expect(fetchText).not.toHaveBeenCalled();
});
it('skips volume headings and reads the first real chapter',async()=>{
  const target={...source,mainJs:'function search(){return [{name:"Public",bookUrl:"/book"}]} function getChapters(){return [{title:"Volume",url:"Volume",isVolume:true},{title:"Chapter",url:"/real"}]} function getContent(chapter){if(chapter.url.indexOf("/real")<0)throw Error("wrong chapter");return "Public body"}'};
  expect((await checkSource(target,'Public',searchOnly,{},()=>{})).checkResult?.status).toBe('ok');
});
it('validates timeout bounds, selection and stage dependencies before work',async()=>{
  for(const value of [0,301,1.5,NaN,'10'])expect(()=>validateSourceCheckOptions({...defaultSourceCheckOptions,timeoutSeconds:value})).toThrow();
  expect(()=>validateSourceCheckOptions({...domainOnly,domain:false})).toThrow();expect(()=>validateSourceCheckOptions({...defaultSourceCheckOptions,info:false})).toThrow();
  expect(sourceCheckDependencies({...defaultSourceCheckOptions,search:false,discovery:false,domain:true})).toEqual({...domainOnly,timeoutSeconds:180});
  await expect(checkSource(source,'',{...domainOnly,timeoutSeconds:0},{},()=>{})).rejects.toThrow();expect(fetchText).not.toHaveBeenCalled();
});
it('validates bounded concurrency and reads old settings without writing defaults',async()=>{
  for(const concurrency of [0,5,-1,1.5,NaN,'2',null])expect(()=>validateSourceCheckOptions({...domainOnly,concurrency})).toThrow('同时校验书源数');
  for(const concurrency of [1,2,3,4])expect(validateSourceCheckOptions({...domainOnly,concurrency}).concurrency).toBe(concurrency);
  const {concurrency:_,...legacy}=domainOnly;await storage.put('settings',SOURCE_CHECK_OPTIONS_KEY,legacy);
  const before=await storage.backupData();expect(await storage.sourceCheckOptions()).toEqual(domainOnly);expect(await storage.saveSourceCheckOptions(domainOnly)).toBe(false);
  const after=await storage.backupData();after.created=before.created;expect(after).toEqual(before);
});
it('restores old settings with default concurrency and rejects invalid settings before any collection writes',async()=>{
  await storage.saveSources([source]);await storage.saveSourceCheckOptions({...domainOnly,concurrency:4});const snapshot=await storage.backupData();
  const old=structuredClone(snapshot);delete (old.managerPreferences[SOURCE_CHECK_OPTIONS_KEY] as Partial<SourceCheckOptions>).concurrency;
  await storage.restoreData(old);expect(await storage.sourceCheckOptions()).toEqual(domainOnly);
  const before=await storage.backupData(),bad=structuredClone(snapshot);bad.sources=[{...source,bookSourceName:'Must not be written'}];bad.managerPreferences[SOURCE_CHECK_OPTIONS_KEY]={...domainOnly,concurrency:5};
  await expect(storage.restoreData(bad)).rejects.toThrow('同时校验书源数');const after=await storage.backupData();after.created=before.created;expect(after).toEqual(before);
  const excluded=structuredClone(snapshot);delete excluded.managerPreferences[SOURCE_CHECK_OPTIONS_KEY];await storage.saveSourceCheckOptions({...domainOnly,concurrency:3});await storage.restoreData(excluded);expect((await storage.sourceCheckOptions()).concurrency).toBe(3);
});
it('saves only changed settings, includes them in own backup and validates before restore writes',async()=>{
  const before=await storage.backupData();expect(await storage.saveSourceCheckOptions(defaultSourceCheckOptions)).toBe(false);expect(await storage.preference(SOURCE_CHECK_OPTIONS_KEY,null)).toBeNull();
  expect(await storage.saveSourceCheckOptions(domainOnly)).toBe(true);expect(await storage.saveSourceCheckOptions(domainOnly)).toBe(false);const snapshot=await storage.backupData();
  expect(snapshot.managerPreferences[SOURCE_CHECK_OPTIONS_KEY]).toEqual(domainOnly);
  const bad=structuredClone(snapshot);bad.managerPreferences[SOURCE_CHECK_OPTIONS_KEY]={...domainOnly,timeoutSeconds:0};await expect(storage.restoreData(bad)).rejects.toThrow();expect(await storage.sourceCheckOptions()).toEqual(domainOnly);
  await storage.saveSourceCheckOptions(searchOnly);await storage.restoreData(snapshot);expect(await storage.sourceCheckOptions()).toEqual(domainOnly);
  const after=await storage.backupData();after.created=before.created;delete after.managerPreferences[SOURCE_CHECK_OPTIONS_KEY];expect(after).toEqual(before);
});
it('cancels a setting transaction before writing',async()=>{
  const controller=new AbortController(),task=storage.saveSourceCheckOptions(domainOnly,controller.signal),rejected=expect(task).rejects.toMatchObject({name:'AbortError'});controller.abort();await rejected;expect(await storage.preference(SOURCE_CHECK_OPTIONS_KEY,null)).toBeNull();
});
it('includes check options only when system ZIP settings are selected',async()=>{
  await storage.saveSourceCheckOptions(domainOnly);
  const included=await readBackupArchive(await createBackupArchive(defaultContent));expect(included.managerPreferences[SOURCE_CHECK_OPTIONS_KEY]).toEqual(domainOnly);
  const excluded=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));expect(excluded.managerPreferences[SOURCE_CHECK_OPTIONS_KEY]).toBeUndefined();
  await storage.saveSourceCheckOptions(searchOnly);await storage.restoreData(excluded);expect(await storage.sourceCheckOptions()).toEqual(searchOnly);
});
