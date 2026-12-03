import 'fake-indexeddb/auto';
import {beforeEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import {fetchText} from './network';
import type {Feed} from './model';
import {loadRssPage} from './rss-rule-list';
import {loadRssContent} from './rss-rule-content';
import {loadRssCategories} from './rss-categories';
import {rssSourceSupport} from './rule-subscription-import';
import * as storage from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

vi.mock('./network',()=>({fetchText:vi.fn()}));
const base='https://rss.test/source';
const feed:Feed={id:base,url:base,name:'Requests',legacy:{sourceUrl:base,header:'{"X-Public":"source","Content-Type":"application/json"}',ruleArticles:'article',ruleTitle:'h2@text',ruleLink:'a@href',ruleDescription:'p@text',rulePubDate:'time@text',ruleContent:'main@html',ruleNextPage:'PAGE'}};
const html=(name:string)=>`<article><h2>${name}</h2><a href="/body/${name}">Read</a><p>Summary</p><time>2026-12-03</time></article>`;
const post=(path:string,options:Record<string,unknown>)=>path+','+JSON.stringify({method:'POST',...options});
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const n of db.objectStoreNames)await db.clear(n);db.close();vi.mocked(fetchText).mockReset();});
const reply=()=>vi.mocked(fetchText).mockImplementation(async req=>({url:req.url,body:html(String(JSON.parse(req.body||'{}').page||1)),status:200}));

it('sends source headers with plain GET and combines URL headers without case duplicates',async()=>{
 reply();expect(rssSourceSupport(feed)).toBe('');await loadRssPage(feed,null,undefined,'/list');
 expect(vi.mocked(fetchText).mock.calls[0][0]).toMatchObject({url:'https://rss.test/list',headers:{'x-public':'source','content-type':'application/json'},cookieJar:false});
 await loadRssPage(feed,null,undefined,'/list,{"headers":{"x-PUBLIC":"override","X-Extra":"yes"}}');
 expect(vi.mocked(fetchText).mock.calls[1][0].headers).toEqual({'x-public':'override','x-extra':'yes','content-type':'application/json'});
});
it('POSTs object bodies through the same URL on successive PAGE requests and stops repeated bodies',async()=>{
 reply();const template=post('/list',{body:{page:'{{page}}'}});const first=await loadRssPage(feed,null,undefined,template),second=await loadRssPage(feed,first.next);
 expect(first.articles[0].title).toBe('1');expect(second.articles[0].title).toBe('2');expect(fetchText).toHaveBeenCalledTimes(2);
 expect(vi.mocked(fetchText).mock.calls.map(v=>v[0].url)).toEqual(['https://rss.test/list','https://rss.test/list']);
 expect(first.next?.requestKeys?.every(v=>/^[a-f0-9]{64}$/.test(v))).toBe(true);
 vi.mocked(fetchText).mockClear();const once=await loadRssPage(feed,null,undefined,post('/fixed',{body:{page:1}}));
 expect((await loadRssPage(feed,once.next)).notice).toContain('重复');expect(fetchText).toHaveBeenCalledOnce();
});
it('encodes search key in POST form while keeping the raw key in source header scripts',async()=>{
 reply();const key='中文 &+/?',row={...feed,legacy:{...feed.legacy!,header:'@js:JSON.stringify({"X-Public":encodeURIComponent(key)})',searchUrl:post('/search',{body:'q={{key}}&page={{page}}'})}};
 vi.mocked(fetchText).mockImplementation(async req=>({url:req.url,body:html('one'),status:200}));
 await loadRssPage(row,null,undefined,undefined,key);
 expect(vi.mocked(fetchText).mock.calls[0][0]).toMatchObject({method:'POST',body:'q='+encodeURIComponent(key)+'&page=1',headers:{'x-public':encodeURIComponent(key),'content-type':'application/x-www-form-urlencoded; charset=UTF-8'}});
});
it('retries the same POST page without persisting resolved headers or bodies',async()=>{
 reply();const first=await loadRssPage(feed,null,undefined,post('/list',{body:{page:'{{page}}'}})),cursor=structuredClone(first.next);
 vi.mocked(fetchText).mockRejectedValueOnce(new Error('503'));await expect(loadRssPage(feed,first.next)).rejects.toThrow('503');await loadRssPage(feed,first.next);
 expect(vi.mocked(fetchText).mock.calls[1][0]).toEqual(vi.mocked(fetchText).mock.calls[2][0]);expect(first.next).toEqual(cursor);
 expect(JSON.stringify(cursor)).not.toContain('"x-public"');
});
it('accepts request options in source identity while retaining that original identity',async()=>{
 reply();const url=base+',{"headers":{"X-Extra":"yes"}}',row={...feed,id:url,url,legacy:{...feed.legacy!,sourceUrl:url}};
 const result=await loadRssPage(row);expect(result.articles[0].sourceUrl).toBe(url);expect(vi.mocked(fetchText).mock.calls[0][0]).toMatchObject({url:base,headers:{'x-extra':'yes'}});
});
it('follows a static POST next-page option relative to the final response address',async()=>{
 const row={...feed,legacy:{...feed.legacy!,ruleNextPage:'a.next@href'}};
 const next=post('next',{body:{page:2}}).replaceAll('"','&quot;');vi.mocked(fetchText).mockResolvedValueOnce({url:'https://rss.test/final/',body:html('1')+`<a class="next" href="${next}">Next</a>`,status:200}).mockResolvedValueOnce({url:'https://rss.test/final/next',body:html('2'),status:200});
 const a=await loadRssPage(row);await loadRssPage(row,a.next);expect(vi.mocked(fetchText).mock.calls[1][0]).toMatchObject({url:'https://rss.test/final/next',method:'POST',body:'{"page":2}'});
});
it('applies headers to content and POST options to its next page without replacing the summary',async()=>{
 const article={sourceUrl:base,sourceName:'Requests',url:'https://rss.test/body/start',title:'Saved',content:'Summary',pubDate:'2026-12-03'};
 const row={...feed,legacy:{...feed.legacy!,nextContentUrl:'@js:JSON.parse(result).next',ruleContent:'$.body'}};
 vi.mocked(fetchText).mockResolvedValueOnce({url:'https://rss.test/final/',body:JSON.stringify({body:'First',next:post('next',{body:{page:2},headers:{'X-Public':'next'}})}),status:200}).mockResolvedValueOnce({url:'https://rss.test/final/next',body:JSON.stringify({body:'Second'}),status:200});
 expect(await loadRssContent(row,article)).toEqual({body:'First\n\nSecond',pages:2});expect(article.content).toBe('Summary');
 expect(vi.mocked(fetchText).mock.calls[0][0].headers?.['x-public']).toBe('source');expect(vi.mocked(fetchText).mock.calls[1][0]).toMatchObject({method:'POST',url:'https://rss.test/final/next',body:'{"page":2}',headers:{'x-public':'next'}});
});
it('allows script-issued POST category requests with source and explicit headers',async()=>{
 const row={...feed,legacy:{...feed.legacy!,sortUrl:'@js:java.post("/categories","x=1",{"X-Extra":"script"}).body()'}};
 vi.mocked(fetchText).mockResolvedValue({url:'https://rss.test/categories',body:'News::/list',status:200});expect(await loadRssCategories(row)).toEqual([{name:'News',url:'https://rss.test/list'}]);
 expect(vi.mocked(fetchText).mock.calls[0][0]).toMatchObject({method:'POST',body:'x=1',headers:{'x-public':'source','x-extra':'script'}});
});
it('resolves a script-produced POST template and sends options intact',async()=>{
 reply();const template='@js:'+JSON.stringify(post('/list',{body:{page:'{{page}}'},headers:{'X-Extra':'script'}}));
 await loadRssPage(feed,null,undefined,template);expect(vi.mocked(fetchText).mock.calls[0][0]).toMatchObject({method:'POST',body:'{"page":"1"}',headers:{'x-extra':'script'}});
});
it.each(['webView','webJs','js','bodyJs','retry','type','proxy','timeout','followRedirects','unknown'])('rejects unsupported option %s before transport',async option=>{
 await expect(loadRssPage(feed,null,undefined,post('/list',{[option]:true}))).rejects.toThrow('选项');expect(fetchText).not.toHaveBeenCalled();
});
it.each([{method:'DELETE'},{method:'GET',body:'x=1'},{method:'POST',body:42},{charset:'gbk'},{headers:[]},{headers:{Bad:4}},{headers:{'Bad Name':'x'}},{headers:{Bad:'a\nb'}}])('rejects invalid request configuration %#',async options=>{
 await expect(loadRssPage(feed,null,undefined,'/list,'+JSON.stringify(options))).rejects.toThrow();expect(fetchText).not.toHaveBeenCalled();
});
it('reports browser-forbidden headers rather than silently dropping them',async()=>{
 await expect(loadRssPage({...feed,legacy:{...feed.legacy!,header:'{"Cookie":"public=1"}'}})).rejects.toThrow('浏览器不能设置');expect(fetchText).not.toHaveBeenCalled();
});
it('keeps request option validation for requests issued inside parsing scripts',async()=>{
 vi.mocked(fetchText).mockResolvedValue({url:base,body:'{}',status:200});
 await expect(loadRssPage({...feed,legacy:{...feed.legacy!,ruleArticles:'@js:java.ajax(\'/unexpected,{"webView":true}\')'}})).rejects.toThrow('选项');expect(fetchText).toHaveBeenCalledOnce();
});
it('cancels configured POST transport and discards its late response',async()=>{
 const controller=new AbortController();let finish!:(v:any)=>void;vi.mocked(fetchText).mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 const pending=loadRssPage(feed,null,controller.signal,post('/slow',{body:'x=1'})),failed=expect(pending).rejects.toMatchObject({name:'AbortError'});
 await vi.waitFor(()=>expect(fetchText).toHaveBeenCalledOnce());expect(vi.mocked(fetchText).mock.calls[0][1]).toBe(controller.signal);controller.abort();finish({url:base,body:html('late'),status:200});await failed;
});
it('preserves source configuration and independent article bodies in its own backup',async()=>{
 reply();const row={...feed,legacy:{...feed.legacy!,searchUrl:post('/search',{body:{page:'{{page}}'}})}};const article=(await loadRssPage(row,null,undefined,undefined,'word')).articles[0];
 await storage.put('feeds',row.id,row);await storage.saveRssFavorite({...article,body:'Saved full body'});await storage.recordRssRead({...article,body:'Saved full body'});
 const original=await readBackupArchive(await createBackupArchive(defaultContent));await storage.remove('feeds',row.id);await storage.removeRssFavorites('all');await storage.clearRssHistory();await storage.restore(JSON.stringify(original));
 const restored=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(original).filter(k=>k!=='created'))expect(restored[key],key).toEqual(original[key]);
 expect((restored.rssFavorites as any[])[0]).toMatchObject({sourceUrl:base,body:'Saved full body',content:'Summary',pubDate:'2026-12-03'});
});
it('uses the redirected base for dynamic static-next options',async()=>{
 const row={...feed,legacy:{...feed.legacy!,ruleNextPage:'@js:JSON.parse(result).next',ruleArticles:'$.items[*]',ruleTitle:'name',ruleLink:'link'}};
 vi.mocked(fetchText).mockResolvedValueOnce({url:'https://rss.test/redirect/',body:JSON.stringify({items:[{name:'One',link:'/one'}],next:'next/{{page}},{"method":"POST","body":"p={{page}}"}'}),status:200}).mockResolvedValueOnce({url:'https://rss.test/redirect/next/2',body:JSON.stringify({items:[{name:'Two',link:'/two'}]}),status:200});
 const a=await loadRssPage(row);expect(a.next,JSON.stringify(a)).not.toBeNull();await loadRssPage(row,a.next);expect(vi.mocked(fetchText).mock.calls[1][0]).toMatchObject({url:'https://rss.test/redirect/next/2',body:'p=2'});
});
it('finishes a content loop exactly at the 20-page boundary',async()=>{
 const article={sourceUrl:base,sourceName:'Requests',url:'https://rss.test/body?p=1',title:'Saved',content:'Summary'};
 vi.mocked(fetchText).mockImplementation(async req=>{const page=Number(new URL(req.url).searchParams.get('p'));return {url:req.url,body:JSON.stringify({body:'Part '+page,next:'?p='+(page===20?1:page+1)}),status:200};});
 const row={...feed,legacy:{...feed.legacy!,ruleContent:'$.body',nextContentUrl:'$.next'}};
 expect((await loadRssContent(row,article)).pages).toBe(20);expect(fetchText).toHaveBeenCalledTimes(20);
});
