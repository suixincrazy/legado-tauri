import 'fake-indexeddb/auto';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {checkSource} from './source-management';
import {checkSourceBatch} from './source-check-batch';
import {defaultSourceCheckOptions,sourceCheckConcurrency,validateSourceCheckOptions,SOURCE_CHECK_OPTIONS_KEY} from './source-check-options';
import {fetchText} from './network';
import {openSourceBrowser,clearBrowserCookies} from './source-browser';
import {clearExploreCache} from './source-explore-cache';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import * as storage from './storage';
import type {Source} from './model';

vi.mock('./network',()=>({fetchText:vi.fn()}));
vi.mock('./source-browser',()=>({openSourceBrowser:vi.fn(),clearBrowserCookies:vi.fn()}));
const source:Source={bookSourceUrl:'https://public-quick.test',bookSourceName:'Public',searchUrl:'/search',exploreUrl:'Public::/explore',ruleSearch:{bookList:'a',name:'text',bookUrl:'href'},ruleBookInfo:{tocUrl:'a@href'},ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'},ruleContent:{content:'p@text'}};
const quick={...defaultSourceCheckOptions,quickMode:true};
function response(url:string){const path=new URL(url).pathname;return {url,status:200,body:path.endsWith('/search')||path.endsWith('/explore')?'<a href="'+path+'/book">Public</a>':path.endsWith('/book')?'<a href="'+path+'/toc">Contents</a>':path.endsWith('/toc')?'<a href="'+path+'/chapter">Chapter</a>':'<p>Public body</p>'};}
let held:Map<string,()=>void>,requests:string[],canceled:string[],active:number,peak:number;
beforeEach(async()=>{
  vi.resetAllMocks();
  await storage.all('sources');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();await clearExploreCache();held=new Map();requests=[];canceled=[];active=0;peak=0;
  vi.mocked(fetchText).mockImplementation(async request=>response(request.url));
});
afterEach(()=>vi.restoreAllMocks());
function hold(pattern:RegExp=/(search|explore)$/){
  vi.mocked(fetchText).mockImplementation((request,signal)=>{
    const path=new URL(request.url).pathname;requests.push(path);if(!pattern.test(path))return Promise.resolve(response(request.url));
    return new Promise((resolve,reject)=>{
      active++;peak=Math.max(peak,active);const finish=()=>{active--;held.delete(path);signal?.removeEventListener('abort',stop);};
      const stop=()=>{finish();canceled.push(path);reject(new DOMException('Stopped','AbortError'));};
      held.set(path,()=>{finish();resolve(response(request.url));});signal?.addEventListener('abort',stop,{once:true});
    });
  });
}
const waitHeld=(n:number)=>vi.waitFor(()=>expect(held.size).toBe(n),{timeout:3000});
it('keeps the default branch order and overlaps both complete branches only when enabled',async()=>{
  hold();const sequential=checkSource(source,'Public',defaultSourceCheckOptions,{},()=>{});await waitHeld(1);expect(requests).toEqual(['/search']);held.get('/search')!();await vi.waitFor(()=>expect(held.has('/explore')).toBe(true));expect(requests.slice(0,4)).toEqual(['/search','/search/book','/search/book/toc','/search/book/toc/chapter']);held.get('/explore')!();expect((await sequential).checkResult?.status).toBe('ok');expect(peak).toBe(1);
  requests=[];peak=0;const task=checkSource(source,'Public',quick,{},()=>{});await waitHeld(2);expect(requests.sort()).toEqual(['/explore','/search']);held.get('/explore')!();await vi.waitFor(()=>expect(requests).toContain('/explore/book/toc/chapter'));expect(held.has('/search')).toBe(true);held.get('/search')!();expect((await task).checkResult?.status).toBe('ok');expect(peak).toBe(2);
});
for(const failed of ['search','explore','both'])it('retains '+failed+' failure while allowing the other branch to finish',async()=>{
  const paths:string[]=[];vi.mocked(fetchText).mockImplementation(async request=>{const path=new URL(request.url).pathname;paths.push(path);return failed==='both'||path==='/'+failed?{url:request.url,status:200,body:''}:response(request.url);});
  const result=await checkSource(source,'Public',quick,{},()=>{});expect(result.checkResult?.status).toBe('error');expect(paths).toContain('/search');expect(paths).toContain('/explore');
  if(failed==='both'){expect(result.checkResult?.message).toMatch(/^搜索：.*；发现：/);}else expect(paths).toContain('/'+(failed==='search'?'explore':'search')+'/book/toc/chapter');
});
it('skips disabled or absent discovery and obeys stage selection',async()=>{
  for(const patch of [{enabledExplore:false},{exploreUrl:''}]){vi.mocked(fetchText).mockClear();expect((await checkSource({...source,...patch},'Public',{...quick,info:false,toc:false,content:false},{},()=>{})).checkResult?.status).toBe('ok');expect(vi.mocked(fetchText).mock.calls.map(([request])=>new URL(request.url).pathname)).toEqual(['/search']);}
  vi.mocked(fetchText).mockClear();expect((await checkSource(source,'',{...quick,search:false,toc:false,content:false},{},()=>{})).checkResult?.status).toBe('ok');expect(vi.mocked(fetchText).mock.calls.map(([request])=>new URL(request.url).pathname)).toEqual(['/explore','/explore/book']);
});
it('keeps domain failure before either branch and validates before requests',async()=>{
  vi.mocked(fetchText).mockRejectedValue(Error('Public domain unavailable'));expect((await checkSource(source,'Public',{...quick,domain:true},{},()=>{})).checkResult?.status).toBe('error');expect(fetchText).toHaveBeenCalledTimes(1);expect(vi.mocked(fetchText).mock.calls[0][0].method).toBe('HEAD');
  vi.mocked(fetchText).mockClear();expect((await checkSource(source,'',quick,{},()=>{})).checkResult?.status).toBe('error');expect(fetchText).not.toHaveBeenCalled();
});
it('cancels both branches and returns no metadata or state writes',async()=>{
  hold();const before=await storage.backupData(),controller=new AbortController(),task=checkSource(source,'Public',quick,{signal:controller.signal},()=>{}),rejected=expect(task).rejects.toMatchObject({name:'AbortError'});await waitHeld(2);controller.abort();await rejected;expect(canceled.sort()).toEqual(['/explore','/search']);expect(requests).toHaveLength(2);const after=await storage.backupData();after.created=before.created;expect(after).toEqual(before);
});
it('awaits all branch cleanup after cancellation instead of returning on the first rejection',async()=>{
  let release!:()=>void,slowSignal:AbortSignal|undefined;hold();vi.mocked(fetchText).mockImplementationOnce((request,signal)=>new Promise(resolve=>{slowSignal=signal;release=()=>resolve(response(request.url));}));
  const controller=new AbortController(),task=checkSource(source,'Public',quick,{signal:controller.signal},()=>{}),rejected=expect(task).rejects.toMatchObject({name:'AbortError'});let finished=false;void task.then(()=>{finished=true;},()=>{finished=true;});await vi.waitFor(()=>expect(fetchText).toHaveBeenCalledTimes(2));controller.abort();await vi.waitFor(()=>expect(canceled).toHaveLength(1));expect(slowSignal?.aborted).toBe(true);expect(finished).toBe(false);release();await rejected;expect(fetchText).toHaveBeenCalledTimes(2);
});
it('shares a total deadline across branches and preserves failure after a peer completed',async()=>{
  hold();const task=checkSource(source,'Public',{...quick,timeoutSeconds:1},{},()=>{});await waitHeld(2);held.get('/search')!();await vi.waitFor(()=>expect(requests).toContain('/search/book/toc/chapter'));expect((await task).checkResult).toMatchObject({status:'error',message:'校验超时（1 秒）'});expect(canceled).toEqual(['/explore']);
});
it('keeps branch variables across stages without sharing or persisting them or reusing cached discovery',async()=>{
  await storage.saveSourceState(source.bookSourceUrl,{'source:shared':{value:'original'},'source:loginInfo':{value:'public'}});const before=await storage.backupData();
  const target={...source,exploreUrl:'@js:source.put("category","fresh");"Public::/explore"',mainJs:`function result(label){if(source.get("shared")!=="original")throw Error("Shared state");if(label==="explore"&&source.get("category")!=="fresh")throw Error("Cached category");source.put("shared",label);java.ajax("/"+label);if(source.get("shared")!==label)throw Error("Crossed branches");return [{name:label,bookUrl:"/"+label+"/book"}];}function search(){return result("search")}function explore(){return result("explore")}function getBookInfo(book){if(source.get("shared")!==book.name)throw Error("Lost info state");return {name:book.name,tocUrl:"https://public-quick.test/"+book.name+"/toc"}}function getChapters(book){if(source.get("shared")!==book.name)throw Error("Lost toc state");return [{title:book.name,url:"/"+book.name+"/chapter"}]}function getContent(chapter){if(source.get("shared")!==chapter.title)throw Error("Lost content state");return "Public body"}`};
  for(let i=0;i<2;i++){hold();const task=checkSource(target,'Public',quick,{},()=>{});const ready=await Promise.race([waitHeld(2).then(()=>null),task]);expect(ready).toBeNull();held.get('/search')!();held.get('/explore')!();const result=await task;expect(result.checkResult?.status,result.checkResult?.message).toBe('ok');}
  const after=await storage.backupData();after.created=before.created;expect(after).toEqual(before);
});
it('limits combined source and branch work to four active requests and leaves queued sources unstarted on stop',async()=>{
  const sources=Array.from({length:5},(_,i)=>({...source,bookSourceUrl:source.bookSourceUrl+'/'+i,searchUrl:'/'+i+'/search',exploreUrl:'Public::/'+i+'/explore'}));await storage.saveSources(sources);hold();const controller=new AbortController(),task=checkSourceBatch(await storage.sourceCheckTargets(sources),'Public',{...quick,concurrency:4},controller.signal,{stage:()=>{},result:async()=>{}}),rejected=expect(task).rejects.toMatchObject({name:'AbortError'});await waitHeld(4);expect(new Set(requests.map(path=>path.split('/')[1]))).toEqual(new Set(['0','1']));expect(peak).toBe(4);controller.abort();await rejected;expect(canceled).toHaveLength(4);expect(await storage.all('sources')).toEqual(sources);
  expect(sourceCheckConcurrency({...quick,concurrency:4,discovery:false})).toBe(4);
});
it('keeps interactive windows and browser Cookie removal outside temporary branches',async()=>{
  for(const operation of ['java.startBrowser("https://public-quick.test/login")','cookie.removeCookie("https://public-quick.test")']){
    const target={...source,mainJs:`function search(){${operation};return []}function explore(){return [{name:"Public",bookUrl:"/book"}]}`};
    const result=await checkSource(target,'Public',{...quick,info:false,toc:false,content:false},{},()=>{});
    expect(result.checkResult).toMatchObject({status:'error',message:expect.stringContaining('快速校验不')});
  }
  expect(openSourceBrowser).not.toHaveBeenCalled();expect(clearBrowserCookies).not.toHaveBeenCalled();
});
it('reads legacy quick-mode defaults without writes and validates ZIP restore before modifying collections',async()=>{
  const {quickMode:_,...old}=defaultSourceCheckOptions;await storage.put('settings',SOURCE_CHECK_OPTIONS_KEY,old);const original=await storage.backupData();expect(await storage.sourceCheckOptions()).toEqual(defaultSourceCheckOptions);expect(await storage.saveSourceCheckOptions(defaultSourceCheckOptions)).toBe(false);const untouched=await storage.backupData();untouched.created=original.created;expect(untouched).toEqual(original);
  for(const quickMode of ['true',1,null,{},[]])expect(()=>validateSourceCheckOptions({...quick,quickMode})).toThrow('快速校验');
  await storage.saveSourceCheckOptions(quick);const zip=await readBackupArchive(await createBackupArchive(defaultContent));expect(zip.managerPreferences[SOURCE_CHECK_OPTIONS_KEY]).toEqual(quick);await storage.saveSourceCheckOptions(defaultSourceCheckOptions);await storage.restoreData(zip);expect(await storage.sourceCheckOptions()).toEqual(quick);
  const excluded=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));await storage.restoreData(excluded);expect(await storage.sourceCheckOptions()).toEqual(quick);
  const before=await storage.backupData(),invalid=structuredClone(zip);invalid.sources=[source];invalid.managerPreferences[SOURCE_CHECK_OPTIONS_KEY]={...quick,quickMode:'true'};await expect(storage.restoreData(invalid)).rejects.toThrow('快速校验');const after=await storage.backupData();after.created=before.created;expect(after).toEqual(before);
  await storage.restoreData(original);expect(await storage.sourceCheckOptions()).toEqual(defaultSourceCheckOptions);
});
