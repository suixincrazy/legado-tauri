import 'fake-indexeddb/auto';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import {cachedExploreKinds,clearExploreCache} from './source-explore-cache';
import {exploreKinds,type ExploreKind} from './sources';
import {exploreUi} from './source-explore';
import {fetchText} from './network';
import * as storage from './storage';
import type {Source} from './model';

vi.mock('./network',()=>({fetchText:vi.fn()}));
const source:Source={bookSourceUrl:'https://cache.test',bookSourceName:'Public cache',exploreUrl:'@js:java.ajax("https://cache.test/categories")'};
const kinds=(title:string):ExploreKind[]=>[{title,url:'/books',style:{layout_flexGrow:1}}];
function deferred<T>(){let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve};}
beforeEach(()=>clearExploreCache());
afterEach(async()=>{await clearExploreCache();vi.resetAllMocks();});

it('reuses successful categories across independent calls without exposing mutable cached objects',async()=>{
  const load=vi.fn().mockResolvedValue(kinds('First'));
  const first=await cachedExploreKinds(source,undefined,load);first[0].title='Modified';first[0].style!.layout_flexGrow=99;
  expect(await cachedExploreKinds({...source},undefined,load)).toEqual(kinds('First'));expect(load).toHaveBeenCalledTimes(1);
  const db=await openDB('legado-explore-cache');expect((await db.get('categories',source.bookSourceUrl)).items).toEqual(kinds('First'));db.close();
});
it('explicit refresh discards old output and an errored refresh remains retryable',async()=>{
  const load=vi.fn().mockResolvedValueOnce(kinds('Old')).mockRejectedValueOnce(Error('Public failed')).mockResolvedValue(kinds('New'));
  await cachedExploreKinds(source,undefined,load);await clearExploreCache([source.bookSourceUrl]);
  await expect(cachedExploreKinds(source,undefined,load)).rejects.toThrow('Public failed');
  expect(await cachedExploreKinds(source,undefined,load)).toEqual(kinds('New'));expect(load).toHaveBeenCalledTimes(3);
});
it('caches empty success but never caches error categories',async()=>{
  const load=vi.fn().mockResolvedValueOnce([{title:'ERROR:public',url:'Public failure'}]).mockResolvedValue([]);
  await cachedExploreKinds(source,undefined,load);expect(await cachedExploreKinds(source,undefined,load)).toEqual([]);
  expect(await cachedExploreKinds(source,undefined,load)).toEqual([]);expect(load).toHaveBeenCalledTimes(2);
});
it('invalidates on source configuration changes regardless of property order',async()=>{
  const load=vi.fn().mockResolvedValue(kinds('Public'));
  await cachedExploreKinds(source,undefined,load);
  await cachedExploreKinds({exploreUrl:source.exploreUrl,bookSourceName:source.bookSourceName,bookSourceUrl:source.bookSourceUrl},undefined,load);
  expect(load).toHaveBeenCalledTimes(1);
  for(const patch of [{exploreUrl:'@js:"Changed"'},{header:'{"Public":"new"}'},{jsLib:'var changed=true'},{mainJs:'var value=2'}])await cachedExploreKinds({...source,...patch},undefined,load);
  expect(load).toHaveBeenCalledTimes(5);
});
it('does not cache canceled work even if an uncooperative transport resolves later',async()=>{
  const slow=deferred<ExploreKind[]>(),started=deferred<void>(),controller=new AbortController();
  const task=cachedExploreKinds(source,{signal:controller.signal},async()=>{started.resolve();return slow.promise;});
  await started.promise;controller.abort();slow.resolve(kinds('Late'));
  await expect(task).rejects.toMatchObject({name:'AbortError'});
  expect(await cachedExploreKinds(source,undefined,async()=>kinds('Fresh'))).toEqual(kinds('Fresh'));
});
it('refresh rejects an old in-flight result and keeps the replacement cache',async()=>{
  const slow=deferred<ExploreKind[]>(),started=deferred<void>();
  const old=cachedExploreKinds(source,undefined,async()=>{started.resolve();return slow.promise;});
  await started.promise;await clearExploreCache([source.bookSourceUrl]);
  await cachedExploreKinds(source,undefined,async()=>kinds('Fresh'));slow.resolve(kinds('Late'));
  await expect(old).rejects.toMatchObject({name:'AbortError'});
  expect(await cachedExploreKinds(source,undefined,async()=>{throw Error('Unexpected reload');})).toEqual(kinds('Fresh'));
});
it('keeps independent consumers running when one cancels',async()=>{
  const first=deferred<ExploreKind[]>(),second=deferred<ExploreKind[]>(),started=deferred<void>();let calls=0;
  const load=vi.fn(async()=>{calls++;if(calls===2)started.resolve();return calls===1?first.promise:second.promise;});
  const controller=new AbortController(),a=cachedExploreKinds(source,{signal:controller.signal},load),b=cachedExploreKinds(source,undefined,load);
  await started.promise;controller.abort();first.resolve(kinds('Canceled'));second.resolve(kinds('Kept'));
  await expect(a).rejects.toMatchObject({name:'AbortError'});expect(await b).toEqual(kinds('Kept'));
  expect(await cachedExploreKinds(source,undefined,load)).toEqual(kinds('Kept'));expect(load).toHaveBeenCalledTimes(2);
});
it('configuration replacement aborts an old task without overwriting new categories',async()=>{
  const slow=deferred<ExploreKind[]>(),started=deferred<void>();
  const old=cachedExploreKinds(source,undefined,async()=>{started.resolve();return slow.promise;});await started.promise;
  const changed={...source,exploreUrl:'Changed'};await cachedExploreKinds(changed,undefined,async()=>kinds('New'));slow.resolve(kinds('Late'));
  await expect(old).rejects.toMatchObject({name:'AbortError'});
  expect(await cachedExploreKinds(changed,undefined,async()=>{throw Error('Unexpected reload');})).toEqual(kinds('New'));
});
it('rejects an already canceled cache hit',async()=>{
  await cachedExploreKinds(source,undefined,async()=>kinds('Saved'));const controller=new AbortController();controller.abort();
  await expect(cachedExploreKinds(source,{signal:controller.signal},async()=>[])).rejects.toMatchObject({name:'AbortError'});
});
it('reuses real runtime categories while reading current control values and keeps cache outside user backups',async()=>{
  const items:ExploreKind[]=[{title:'Order',type:'select',chars:['Old','New'],default:'Old',viewName:'"Current "+infoMap.get("Order")'}];
  vi.mocked(fetchText).mockResolvedValue({url:'https://cache.test/categories',body:JSON.stringify(items),status:200});
  expect(await exploreKinds(source)).toEqual(items);await exploreUi(source,items,{title:'Order',value:'New'});
  const before=await storage.backupData(),again=await exploreKinds(source);
  expect(fetchText).toHaveBeenCalledTimes(1);expect((await exploreUi(source,again)).labels).toEqual(['Current New']);
  const after=await storage.backupData();expect({...after,created:before.created}).toEqual(before);
  expect(JSON.stringify(after)).not.toContain('fingerprint');
});
it('source save, deletion, and own backup restore invalidate cached categories',async()=>{
  const load=vi.fn().mockResolvedValue(kinds('Public'));
  await storage.saveSources([source]);await cachedExploreKinds(source,undefined,load);
  await storage.saveEditedSource({...source,bookSourceName:'Changed'},source.bookSourceUrl);await cachedExploreKinds(source,undefined,load);
  await storage.remove('sources',source.bookSourceUrl);await cachedExploreKinds(source,undefined,load);
  const snapshot=await storage.backupData();await storage.restoreData(snapshot);await cachedExploreKinds(source,undefined,load);
  expect(load).toHaveBeenCalledTimes(4);
});
