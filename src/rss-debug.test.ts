import 'fake-indexeddb/auto';
import {beforeEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import type {Feed} from './model';
import {debugRssSource,rssDebugEntry,RSS_DEBUG_TEXT_LIMIT} from './rss-debug';
import {fetchText} from './network';
import * as storage from './storage';
import {loadRssPage} from './rss-rule-list';
import type {SourceEvent} from './source-trace';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {SourceRuntime} from './source-runtime';
import {openSourceBrowser,clearBrowserCookies} from './source-browser';

vi.mock('./network',()=>({fetchText:vi.fn()}));
vi.mock('./source-browser',()=>({openSourceBrowser:vi.fn(),clearBrowserCookies:vi.fn()}));
const feed:Feed={id:'debug',url:'https://rss.test/source',name:'Debug public',legacy:{sourceUrl:'https://rss.test/source',sortUrl:'News::/list',ruleArticles:'article',ruleTitle:'h2@text',ruleLink:'a@href',ruleDescription:'p@text',ruleContent:'main@text'}};
const article=(title='One')=>`<article><h2>${title}</h2><a href="/content">Read</a><p>Summary</p></article>`;
const reply=(body:string)=>vi.mocked(fetchText).mockImplementation(async request=>({body,url:request.url,status:200}));
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();vi.resetAllMocks();await storage.put('feeds',feed.id,feed);});
it('loads static categories only when requested without fetching articles',async()=>{
 expect((await debugRssSource(feed,'categories','')).categories).toEqual([{name:'News',url:'https://rss.test/list'}]);expect(fetchText).not.toHaveBeenCalled();
});
it('executes script categories with response and script logs',async()=>{
 reply('News::/list');const events:SourceEvent[]=[];const source={...feed,legacy:{...feed.legacy!,sortUrl:'@js:java.log("category");java.ajax("/categories")'}};
 expect((await debugRssSource(source,'categories','',{onEvent:e=>events.push(e)})).categories).toHaveLength(1);
 expect(events.filter(e=>e.type==='response')).toHaveLength(1);expect(events).toContainEqual(expect.objectContaining({type:'log',text:'category'}));
});
it('traces list response and actual parsing rules without reading article content',async()=>{
 reply(article());const events:SourceEvent[]=[];const result=await debugRssSource(feed,'list','/list',{onEvent:e=>events.push(e)});
 expect(result.list?.articles[0]).toMatchObject({title:'One',sourceUrl:feed.url,url:'https://rss.test/content'});
 expect(vi.mocked(fetchText).mock.calls.map(([r])=>r.url)).toEqual(['https://rss.test/list']);expect(events.filter(e=>e.type==='response')).toHaveLength(1);expect(events).toContainEqual(expect.objectContaining({type:'rule',rule:'h2@text',value:'One'}));
});
it('traces standard RSS without requiring custom rules',async()=>{
 reply('<rss><channel><title>Feed</title><item><title>Standard</title><link>/one</link></item></channel></rss>');const events:SourceEvent[]=[];
 expect((await debugRssSource({...feed,legacy:undefined},'list','',{onEvent:e=>events.push(e)})).list?.articles[0].title).toBe('Standard');expect(events.filter(e=>e.type==='response')).toHaveLength(1);
});
it('reports empty lists as a successful empty result',async()=>{reply('<section/>');expect((await debugRssSource(feed,'list','')).list?.articles).toEqual([]);});
it('executes saved POST/header and encoded search through existing request logic',async()=>{
 reply(article());const source={...feed,legacy:{...feed.legacy!,header:'{"X-Debug":"yes"}',searchUrl:'/search,{"method":"POST","body":"q={{key}}"}'}};
 await debugRssSource(source,'search','中文 & ok');expect(fetchText).toHaveBeenCalledWith(expect.objectContaining({url:'https://rss.test/search',method:'POST',body:'q=%E4%B8%AD%E6%96%87%20%26%20ok',headers:expect.objectContaining({'x-debug':'yes'}),cookieJar:false}),undefined);
});
it('continues the saved list cursor and keeps the original source identity',async()=>{
 const source={...feed,legacy:{...feed.legacy!,ruleNextPage:'PAGE'}};let n=0;vi.mocked(fetchText).mockImplementation(async r=>({body:article('Title '+(++n)).replace('/content','/content'+n),url:r.url,status:200}));
 const first=await debugRssSource(source,'list','/list?page={{page}}');expect(first.list?.next).not.toBeNull();
 const next=await debugRssSource(source,'list','/list?page={{page}}',{},first.list!.next);expect(next.list?.articles[0]).toMatchObject({title:'Title 2',sourceUrl:source.url});expect(vi.mocked(fetchText).mock.calls[1][0].url).toBe('https://rss.test/list?page=2');
});
it('preserves the HTTP error response for inspection',async()=>{
 vi.mocked(fetchText).mockResolvedValue({body:'Public unavailable',url:feed.url,status:503});const events:SourceEvent[]=[];
 await expect(debugRssSource(feed,'list','',{onEvent:e=>events.push(e)})).rejects.toThrow('503');expect(events).toContainEqual(expect.objectContaining({type:'response',status:503,body:'Public unavailable'}));
});
it('loads content and next pages without saving an article',async()=>{
 const source={...feed,legacy:{...feed.legacy!,nextContentUrl:'a.next@href'}};vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:200,body:r.url.endsWith('/first')?'<main>First</main><a class="next" href="/second">Next</a>':'<main>Second</main>'}));
 expect((await debugRssSource(source,'content','/first')).content).toEqual({body:'First\n\nSecond',pages:2});expect(await storage.all('rssHistory')).toEqual([]);expect(await storage.all('rssFavorites')).toEqual([]);
});
it('preserves explicit content POST options',async()=>{reply('<main>Posted</main>');expect((await debugRssSource(feed,'content','/body,{"method":"POST","body":"x=1"}')).content?.body).toBe('Posted');expect(fetchText).toHaveBeenCalledWith(expect.objectContaining({url:'https://rss.test/body',method:'POST',body:'x=1'}),undefined);});
it.each([['search',''],['content',''],['content','file:///private'],['search','x'.repeat(257)]] as const)('rejects invalid %s input without fetching',async(target,input)=>{await expect(debugRssSource(feed,target,input)).rejects.toThrow();expect(fetchText).not.toHaveBeenCalled();});
it.each([{enabled:false},{legacy:{...feed.legacy!,loginUrl:'https://login.test'}},{legacy:{...feed.legacy!,header:{opaque:true}}}])('rejects disabled or unsupported sources before networking %#',async patch=>{await expect(debugRssSource({...feed,...patch},'list','')).rejects.toThrow();expect(fetchText).not.toHaveBeenCalled();});
it('rejects missing search and content rules without a request',async()=>{await expect(debugRssSource(feed,'search','key')).rejects.toThrow('搜索地址');await expect(debugRssSource({...feed,legacy:undefined},'content','/body')).rejects.toThrow('正文规则');expect(fetchText).not.toHaveBeenCalled();});
it('does not persist source variables, cache, cookies, or login info on success',async()=>{
 const key='rss:'+feed.url;await storage.saveSourceState(key,{'java:keep':{value:'original'}});
 const source={...feed,legacy:{...feed.legacy!,ruleTitle:'@js:java.put("keep","changed");cache.put("token","temporary");source.setVariable("temporary");source.putLoginInfo({name:"temporary"});cookie.setCookie(baseUrl,"test=temporary");"One"'}};
 const before=await storage.backupData();reply(article());await debugRssSource(source,'list','');const after=await storage.backupData();expect({...after,created:before.created}).toEqual(before);
 await loadRssPage(source);expect(await storage.sourceState(key)).not.toEqual(before.sourceState[key]);
});
it('discards variables after a parsing exception',async()=>{
 reply(article());const source={...feed,legacy:{...feed.legacy!,ruleTitle:'@js:java.put("orphan","value");throw Error("public failure")'}};
 await expect(debugRssSource(source,'list','')).rejects.toThrow('public failure');expect(await storage.all('sourceState')).toEqual([]);
});
it('aborts actual transport and discards state when stopped during a script request',async()=>{
 const abort=new AbortController(),events:SourceEvent[]=[];let signal:AbortSignal|undefined;
 vi.mocked(fetchText).mockImplementation((r,s)=>{if(!r.url.endsWith('/slow'))return Promise.resolve({url:r.url,status:200,body:article()});signal=s;return new Promise((_resolve,reject)=>s?.addEventListener('abort',()=>reject(new DOMException('stopped','AbortError'))));});
 const source={...feed,legacy:{...feed.legacy!,ruleTitle:'@js:java.put("orphan","value");java.ajax("/slow")'}};
 const task=debugRssSource(source,'list','',{signal:abort.signal,onEvent:e=>events.push(e)});const failure=expect(task).rejects.toMatchObject({name:'AbortError'});
 await vi.waitFor(()=>expect(signal).toBe(abort.signal));abort.abort();await failure;expect(await storage.all('sourceState')).toEqual([]);expect(events.filter(e=>e.type==='response')).toHaveLength(1);
});
it('ignores late responses after cancellation',async()=>{
 const abort=new AbortController(),events:SourceEvent[]=[];let finish!:(v:any)=>void;vi.mocked(fetchText).mockReturnValue(new Promise(resolve=>finish=resolve));const task=debugRssSource(feed,'list','',{signal:abort.signal,onEvent:e=>events.push(e)});const failure=expect(task).rejects.toMatchObject({name:'AbortError'});abort.abort();finish({url:feed.url,body:article(),status:200});await failure;expect(events).toEqual([]);
});
it('rejects pre-cancelled sessions before requests',async()=>{const abort=new AbortController();abort.abort();await expect(debugRssSource(feed,'categories','',{signal:abort.signal})).rejects.toMatchObject({name:'AbortError'});expect(fetchText).not.toHaveBeenCalled();});
it('blocks native browser and cookie-clearing side effects in temporary runtimes',async()=>{
 const vm=await new SourceRuntime({bookSourceUrl:'rss:'+feed.url,bookSourceName:'Public'},{ephemeral:{}}).initialize();
 try{expect(await vm.evaluate('__browser(JSON.stringify({url:"https://public.test"}))')).toContain('调试中');expect(await vm.evaluate('__clearCookies("https://public.test")')).toContain('调试中');}finally{await vm.close();}
 expect(openSourceBrowser).not.toHaveBeenCalled();expect(clearBrowserCookies).not.toHaveBeenCalled();expect(await storage.all('sourceState')).toEqual([]);
});
it('leaves the complete own ZIP payload unchanged across debug and restore',async()=>{
 const snap={sourceUrl:feed.url,sourceName:feed.name,url:'https://article.test/saved',title:'Saved',content:'Summary',body:'Protected'};await storage.saveRssFavorite(snap);await storage.recordRssRead(snap);
 const before=await readBackupArchive(await createBackupArchive(defaultContent));reply(article());await debugRssSource(feed,'list','');reply('<main>Body</main>');await debugRssSource(feed,'content','/content');const after=await readBackupArchive(await createBackupArchive(defaultContent));expect({...after,created:before.created}).toEqual(before);
 await storage.restore(JSON.stringify(after));const restored=await readBackupArchive(await createBackupArchive(defaultContent));expect({...restored,created:before.created}).toEqual(before);
});
it('bounds response detail previews while retaining an explicit truncation notice',()=>{const e=rssDebugEntry(1,'response','x'.repeat(400),'x'.repeat(RSS_DEBUG_TEXT_LIMIT+1));expect(e.title).toHaveLength(300);expect(e.text).toBe('x'.repeat(RSS_DEBUG_TEXT_LIMIT)+'\n[预览已截断]');});
it('keeps temporary variables across content pages but discards them from persistent storage',async()=>{
 const source={...feed,legacy:{...feed.legacy!,ruleContent:'@js:var n=Number(java.get("page-count")||0)+1;java.put("page-count",String(n));"Page "+n',nextContentUrl:'a.next@href'}};
 vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:200,body:r.url.endsWith('/first')?'<a class="next" href="/second">Next</a>':'<main>End</main>'}));
 expect((await debugRssSource(source,'content','/first')).content).toEqual({body:'Page 1\n\nPage 2',pages:2});expect(await storage.all('sourceState')).toEqual([]);
});
it('shares temporary variables with the next list page and resets them in a new run',async()=>{
 const source={...feed,legacy:{...feed.legacy!,ruleTitle:'@js:var n=Number(java.get("counter")||0)+1;java.put("counter",String(n));"Title "+n',ruleNextPage:'PAGE'}};
 vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:200,body:article().replace('/content','/content'+new URL(r.url).searchParams.get('page'))}));
 const session={};const first=await debugRssSource(source,'list','/list?page={{page}}',{session});const second=await debugRssSource(source,'list','',{session},first.list!.next);expect(first.list?.articles[0].title).toBe('Title 1');expect(second.list?.articles[0].title).toBe('Title 2');expect((await debugRssSource(source,'list','/list?page={{page}}')).list?.articles[0].title).toBe('Title 1');expect(await storage.all('sourceState')).toEqual([]);
});
