import 'fake-indexeddb/auto';
import {beforeEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import type {Feed} from './model';
import {loadRssPage} from './rss-rule-list';
import {loadRssCategories} from './rss-categories';
import {loadRssContent} from './rss-rule-content';
import {debugRssSource} from './rss-debug';
import {fetchText} from './network';
import * as storage from './storage';
import {rssSourceDraft} from './rss-source-editor';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {SourceRuntime} from './source-runtime';
import {initializeRssRuntime,rssRuntimeSource} from './rss-request';
import {rssLibraryScripts,RSS_LIBRARY_BODY_LIMIT} from './rss-library';
vi.mock('./network',()=>({fetchText:vi.fn()}));
const feed:Feed={id:'library',url:'https://rss.test/source',name:'Public library',legacy:{sourceUrl:'https://rss.test/source',jsLib:'function title(){return "Library title"} function categories(){return "News::/list"}',sortUrl:'@js:categories()',ruleArticles:'article',ruleTitle:'@js:title()',ruleLink:'a@href',ruleContent:'@js:title()',searchUrl:'/search?q={{key}}'}};
const response='<article><a href="/body">Read</a></article>';
const withLibrary=(jsLib:unknown):Feed&{legacy:NonNullable<Feed['legacy']>}=>({...feed,legacy:{...feed.legacy!,jsLib}});
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();vi.resetAllMocks();vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:200,body:response}));});
it('uses inline functions in category, list, search and content rules',async()=>{
 expect(await loadRssCategories(feed)).toEqual([{name:'News',url:'https://rss.test/list'}]);
 expect((await loadRssPage(feed)).articles[0].title).toBe('Library title');
 expect((await loadRssPage(feed,null,undefined,undefined,'public word')).articles[0].title).toBe('Library title');
 expect((await loadRssContent(feed,{sourceUrl:feed.url,sourceName:feed.name,url:'https://rss.test/body',title:'Public',content:''})).body).toBe('Library title');
});
it('executes ordered named inline and remote libraries before source request headers',async()=>{
 const source=withLibrary(JSON.stringify({first:'var label="First";',second:'https://rss.test/library.js',last:'label += " Last";'}));source.legacy.header='@js:({"X-Library":label})';
 vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:200,body:r.url.endsWith('.js')?'label += " Remote"; function title(){return label}':response}));
 expect((await loadRssPage(source)).articles[0].title).toBe('First Remote Last');
 expect(vi.mocked(fetchText).mock.calls.map(([r])=>[r.url,r.headers])).toEqual([['https://rss.test/library.js',undefined],['https://rss.test/source',{'x-library':'First Remote Last'}]]);
});
it('saves and reopens library text without executing it or losing extensions',async()=>{
 const source={...feed,legacy:{...feed.legacy!,extension:{public:42}}};await storage.put('feeds',source.id,source);const draft=rssSourceDraft(source);expect(draft.rules).toHaveProperty('jsLib',feed.legacy!.jsLib);
 draft.rules.jsLib='function title(){return "Edited"}';await storage.saveFeedSource(source,draft);const saved=(await storage.all<Feed>('feeds'))[0];expect(saved.legacy).toMatchObject({jsLib:draft.rules.jsLib,extension:{public:42}});expect(fetchText).not.toHaveBeenCalled();
});
it('initializes the RSS request restrictions before executing library code',async()=>{
 const source=withLibrary('java.ajax("/library-data,{\\"method\\":\\"PUT\\"}");function title(){return "Should not run"}');
 await expect(loadRssPage(source)).rejects.toThrow('请求方法');expect(fetchText).not.toHaveBeenCalled();
});
it('does not persist library changes when using debugger and restores complete own ZIP',async()=>{
 const source=withLibrary('cache.put("probe","temporary");function title(){return cache.get("probe")}');await storage.put('feeds',source.id,source);
 const before=await readBackupArchive(await createBackupArchive(defaultContent));expect((await debugRssSource(source,'list','')).list?.articles[0].title).toBe('temporary');const after=await readBackupArchive(await createBackupArchive(defaultContent));expect({...after,created:before.created}).toEqual(before);
 await storage.restore(JSON.stringify(after));expect({...await readBackupArchive(await createBackupArchive(defaultContent)),created:before.created}).toEqual(before);
});
it.each([42,{opaque:true},'x'.repeat(65537),'{}oops','{"empty":""}','{"invalid":2}','{"file":"file:///tmp/library.js"}','{"secret":"https://user:pass@rss.test/a.js"}',JSON.stringify(Object.fromEntries(Array.from({length:17},(_,i)=>['key'+i,'var n=1'])))] as unknown[])('rejects invalid library configuration before any request %#',async library=>{
 await expect(loadRssPage(withLibrary(library))).rejects.toThrow();expect(fetchText).not.toHaveBeenCalled();
});
it('retains unsupported imported nontext libraries when editing unrelated fields',async()=>{
 const source=withLibrary({opaque:42});await storage.put('feeds',source.id,source);const draft=rssSourceDraft(source);draft.name='Renamed';await storage.saveFeedSource(source,draft);expect((await storage.all<Feed>('feeds'))[0].legacy?.jsLib).toEqual({opaque:42});expect(fetchText).not.toHaveBeenCalled();
});
it('validates library edits even when request headers contain a script',async()=>{
 const source={...feed,legacy:{...feed.legacy!,header:'@js:({})'}};await storage.put('feeds',source.id,source);const draft=rssSourceDraft(source);draft.rules.jsLib='{"bad":false}';await expect(storage.saveFeedSource(source,draft)).rejects.toThrow('脚本库');expect((await storage.all<Feed>('feeds'))[0]).toEqual(source);expect(fetchText).not.toHaveBeenCalled();
});
it('removes a library explicitly while retaining unknown source fields',async()=>{
 const source={...feed,legacy:{...feed.legacy!,extension:{public:true}}};await storage.put('feeds',source.id,source);const draft=rssSourceDraft(source);draft.rules.jsLib='';await storage.saveFeedSource(source,draft);const saved=(await storage.all<Feed>('feeds'))[0];expect(saved.legacy?.jsLib).toBeUndefined();expect(saved.legacy?.extension).toEqual({public:true});
});
it.each([404,503])('rejects HTTP %s library content without requesting the article',async status=>{
 vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status,body:'function title(){return "Error body must not execute"}'}));
 await expect(loadRssPage(withLibrary('{"lib":"https://rss.test/lib.js"}'))).rejects.toThrow(String(status));expect(fetchText).toHaveBeenCalledTimes(1);
});
it('rejects oversized downloaded libraries before evaluating or requesting articles',async()=>{
 vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:200,body:' '.repeat(RSS_LIBRARY_BODY_LIMIT+1)}));await expect(loadRssPage(withLibrary('{"lib":"https://rss.test/lib.js"}'))).rejects.toThrow('1 Mi');expect(fetchText).toHaveBeenCalledTimes(1);
});
it('limits the total downloaded and inline library content',async()=>{
 vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:200,body:' '.repeat(RSS_LIBRARY_BODY_LIMIT)}));await expect(loadRssPage(withLibrary('{"remote":"https://rss.test/lib.js","inline":"var after=1"}'))).rejects.toThrow('总计');expect(fetchText).toHaveBeenCalledTimes(1);
});
it('cancels a library download and never issues the following request',async()=>{
 const controller=new AbortController();let seen=false;
 vi.mocked(fetchText).mockImplementation((r,signal)=>{expect(signal).toBe(controller.signal);seen=true;return new Promise((_resolve,reject)=>signal!.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError'))));});
 const failure=expect(debugRssSource(withLibrary('{"lib":"https://rss.test/slow.js"}'),'list','',{signal:controller.signal})).rejects.toMatchObject({name:'AbortError'});
 await vi.waitFor(()=>expect(seen).toBe(true));controller.abort();await failure;expect(fetchText).toHaveBeenCalledTimes(1);expect(await storage.all('sourceState')).toEqual([]);
});
it('ignores a downloaded library that arrives after cancellation',async()=>{
 const controller=new AbortController();let resolve!:(v:any)=>void;vi.mocked(fetchText).mockImplementation(r=>new Promise(done=>{resolve=done;}));
 const failure=expect(debugRssSource(withLibrary('{"lib":"https://rss.test/late.js"}'),'list','',{signal:controller.signal})).rejects.toMatchObject({name:'AbortError'});
 await vi.waitFor(()=>expect(resolve).toBeDefined());controller.abort();resolve({url:'https://rss.test/late.js',status:200,body:'cache.put("late","bad")'});await failure;expect(fetchText).toHaveBeenCalledTimes(1);expect(await storage.all('sourceState')).toEqual([]);
});
it('interrupts an unbounded library and closes its runtime',async()=>{
 const vm=new SourceRuntime(rssRuntimeSource(feed),{timeoutMs:20,ephemeral:{}});
 try{await expect(initializeRssRuntime(vm,'while(true){}')).rejects.toThrow('interrupted');}finally{await vm.close();}
 expect(fetchText).not.toHaveBeenCalled();
});
it('does not continue after a library syntax error or keep debugger mutations',async()=>{
 const source=withLibrary('{"first":"cache.put(\\"temp\\",\\"bad\\")","second":"function ("}');await expect(debugRssSource(source,'list','')).rejects.toThrow();expect(fetchText).not.toHaveBeenCalled();expect(await storage.all('sourceState')).toEqual([]);
});
it('reloads changed remote library content on a new run',async()=>{
 let name='First';vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:200,body:r.url.endsWith('.js')?`function title(){return "${name}"}`:response}));const source=withLibrary('{"lib":"https://rss.test/lib.js"}');expect((await loadRssPage(source)).articles[0].title).toBe('First');name='Changed';expect((await loadRssPage(source)).articles[0].title).toBe('Changed');expect(vi.mocked(fetchText).mock.calls.filter(([r])=>r.url.endsWith('.js'))).toHaveLength(2);
});
it('recreates globals per page while temporary source state survives debug paging',async()=>{
 const source=withLibrary('var local=0;function title(){cache.put("count",Number(cache.get("count")||0)+1);return (++local)+":"+cache.get("count")}');source.legacy.ruleNextPage='PAGE';vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:200,body:response.replace('/body','/body'+new URL(r.url).searchParams.get('page'))}));const session={};const first=await debugRssSource(source,'list','/list?page={{page}}',{session});const second=await debugRssSource(source,'list','',{session},first.list!.next);expect(first.list?.articles[0].title).toBe('1:1');expect(second.list?.articles[0].title).toBe('1:2');expect(await storage.all('sourceState')).toEqual([]);
});
it('runs libraries for standard RSS and leaves static categories free of requests',async()=>{
 const source:Feed={id:'standard',name:'Standard',url:feed.url,legacy:{sourceUrl:feed.url,jsLib:'java.log("standard")',sortUrl:'News::/rss'}};await loadRssCategories(source);expect(fetchText).not.toHaveBeenCalled();vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:200,body:'<rss><channel><title>Standard</title><item><title>Public</title><link>/body</link></item></channel></rss>'}));expect((await loadRssPage(source)).articles[0].title).toBe('Public');
});
it('retains JavaScript object key ordering and ignores blank libraries',()=>{
 expect(rssLibraryScripts('  ')).toEqual([]);expect(rssLibraryScripts('{"2":"var n=2","1":"var n=1","last":"var n=3"}').map(v=>v.code)).toEqual(['var n=1','var n=2','var n=3']);
});
