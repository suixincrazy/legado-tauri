import 'fake-indexeddb/auto';
import {beforeEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import {fetchText} from './network';
import {loadRssCategories} from './rss-categories';
import {loadRssPage,RSS_ARTICLE_LIMIT,RSS_PAGE_LIMIT} from './rss-rule-list';
import {loadRssContent} from './rss-rule-content';
import {rssSourceSupport} from './rule-subscription-import';
import {RSS_URL_LIMIT} from './rss-url';
import type {Feed} from './model';
import * as storage from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

vi.mock('./network',()=>({fetchText:vi.fn()}));
const base='https://rss.test/source';
const feed:Feed={id:base,url:base,name:'Dynamic pages',legacy:{sourceUrl:base,sortUrl:'News::/list?page={{page}}',ruleArticles:'article',ruleTitle:'h2@text',ruleLink:'a@href',ruleDescription:'p@text',rulePubDate:'time@text',ruleNextPage:' PAGE ',ruleContent:'main@html'}};
const html=(id:string)=>`<article><h2>${id}</h2><a href="/article/${id}">Read</a><p>Summary</p><time>2026-12-03</time></article>`;
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();vi.mocked(fetchText).mockReset();});
const reply=(body:string)=>vi.mocked(fetchText).mockImplementation(async req=>({url:req.url,body,status:200}));

it.each([
  ['/list?page={{page}}','/list?page=1','/list?page=2'],
  ['/list?offset={{(page-1)*20}}','/list?offset=0','/list?offset=20'],
  ['/list/<first,second,last>','/list/first','/list/second'],
  ['/list/{{page > 1 ? "next" : "first"}}/<a,b>','/list/first/a','/list/next/b'],
  ['@js:"/list?page="+page','/list?page=1','/list?page=2'],
  ['<js>"/list?page={{page}}"</js>','/list?page=1','/list?page=2'],
])('evaluates page addresses in order and retains the original template: %s',async(template,first,second)=>{
  reply(html('one'));const row={...feed,legacy:{...feed.legacy!,sortUrl:'News::'+template}};
  const category=(await loadRssCategories(row))[0];const a=await loadRssPage(row,null,undefined,category.url);
  expect(vi.mocked(fetchText).mock.calls[0][0].url).toBe('https://rss.test'+first);expect(a.next).toMatchObject({page:2,template});
  reply(html('two'));const b=await loadRssPage(row,a.next);expect(vi.mocked(fetchText).mock.calls[1][0].url).toBe('https://rss.test'+second);expect(b.articles[0].sourceUrl).toBe(base);
});
it('uses the last page alternative and stops before requesting the repeated address',async()=>{
  reply(html('one'));const a=await loadRssPage(feed,null,undefined,'/list/<one,two>');
  reply(html('two'));const b=await loadRssPage(feed,a.next);const c=await loadRssPage(feed,b.next);
  expect(c).toMatchObject({articles:[],next:null,notice:'已停止重复地址的分页'});expect(fetchText).toHaveBeenCalledTimes(2);
});
it('allows a page template in the source URL without changing source or article identity',async()=>{
  const url='https://rss.test/feed/{{page}}',row={...feed,url,id:url,legacy:{...feed.legacy!,sourceUrl:url,sortUrl:''}};
  expect(rssSourceSupport(row)).toBe('');reply(html('shared'));const a=await loadRssPage(row);expect(a.articles[0].sourceUrl).toBe(url);expect(vi.mocked(fetchText).mock.calls[0][0].url).toBe('https://rss.test/feed/1');
});
it('distinguishes generated category configuration from the per-page URL script',async()=>{
  const row={...feed,legacy:{...feed.legacy!,sortUrl:'@js:"News::@js:\\"/list?page=\\"+page"'}};
  const category=(await loadRssCategories(row))[0];expect(category.url).toBe('@js:"/list?page="+page');expect(fetchText).not.toHaveBeenCalled();reply(html('one'));await loadRssPage(row,null,undefined,category.url);expect(vi.mocked(fetchText).mock.calls[0][0].url).toBe('https://rss.test/list?page=1');
});
it('uses the source base on every PAGE evaluation and final response base for article links',async()=>{
  vi.mocked(fetchText).mockImplementation(async req=>({url:'https://rss.test/redirect/'+new URL(req.url).search,body:'<article><h2>One</h2><a href="child">Read</a></article>',status:200}));
  const a=await loadRssPage(feed,null,undefined,'list?p={{page}}');expect(a.articles[0].url).toBe('https://rss.test/redirect/child');
  await loadRssPage(feed,a.next);expect(vi.mocked(fetchText).mock.calls.map(v=>v[0].url)).toEqual(['https://rss.test/list?p=1','https://rss.test/list?p=2']);
});
it.each(['@js:3','@js:"javascript:bad()"','@js:"file:///tmp/one"','@js:"https://user:pass@rss.test/one"','@js:"/list,{\\"method\\":\\"DELETE\\"}"','<js>"/list"','/list?page={{missing}}','@js:throw new Error("URL failure")'])('rejects invalid dynamic output before the list request: %s',async template=>{
  await expect(loadRssPage(feed,null,undefined,template)).rejects.toThrow();expect(fetchText).not.toHaveBeenCalled();
});
it('bounds URL input and generated output length',async()=>{
  await expect(loadRssPage(feed,null,undefined,'/'+ 'a'.repeat(RSS_URL_LIMIT))).rejects.toThrow('64 Ki');
  await expect(loadRssPage(feed,null,undefined,'@js:"/"+"a".repeat(65536)')).rejects.toThrow('动态地址');expect(fetchText).not.toHaveBeenCalled();
});
it('stops empty, invalid-only and repeated-content pages while retaining prior cursor data',async()=>{
  reply(html('one'));const a=await loadRssPage(feed,null,undefined,'/list?p={{page}}'),cursor=structuredClone(a.next);
  expect(await loadRssPage(feed,a.next)).toMatchObject({articles:[],next:null,notice:'已停止没有新增文章的分页'});
  reply('<div>empty</div>');expect(await loadRssPage(feed,a.next)).toMatchObject({articles:[],next:null,notice:'已停止没有文章的分页'});
  reply('<article><h2>Bad</h2><a href="javascript:bad()">Read</a></article>');expect((await loadRssPage(feed,a.next)).next).toBeNull();expect(a.next).toEqual(cursor);
});
it('keeps newly discovered articles on overlapping pages and stops redirected loops',async()=>{
  reply(html('one'));const a=await loadRssPage(feed,null,undefined,'/list?p={{page}}');reply(html('one')+html('two'));
  const b=await loadRssPage(feed,a.next);expect(b.articles.map(v=>v.title)).toEqual(['two']);
  vi.mocked(fetchText).mockResolvedValue({url:'https://rss.test/list?p=1',body:html('three'),status:200});expect(await loadRssPage(feed,b.next)).toMatchObject({next:null,notice:expect.stringContaining('重定向')});
});
it('enforces total article and page limits inside the loader',async()=>{
  reply(html('last')+html('overflow'));const keys=Array.from({length:RSS_ARTICLE_LIMIT-1},(_,i)=>'https://rss.test/article/'+i);
  expect(await loadRssPage(feed,{url:base,template:'/list?p={{page}}',page:2,visited:[],articleKeys:keys})).toMatchObject({articles:[expect.objectContaining({title:'last'})],next:null,notice:'已达到 1000 篇文章上限'});
  expect(await loadRssPage(feed,{url:base,template:'/list?p={{page}}',page:RSS_PAGE_LIMIT,visited:[]})).toMatchObject({next:null,notice:'已达到 20 页上限'});
});
it('retries list failures using the same page and template without mutating the cursor',async()=>{
  reply(html('one'));const a=await loadRssPage(feed,null,undefined,'/list?p={{page}}'),cursor=structuredClone(a.next);
  vi.mocked(fetchText).mockRejectedValueOnce(new Error('HTTP 503'));await expect(loadRssPage(feed,a.next)).rejects.toThrow('503');reply(html('two'));
  expect((await loadRssPage(feed,a.next)).articles[0].title).toBe('two');expect(a.next).toEqual(cursor);expect(vi.mocked(fetchText).mock.calls.slice(1).map(v=>v[0].url)).toEqual(['https://rss.test/list?p=2','https://rss.test/list?p=2']);
});
it('retries HTTP URL scripts before requesting the resulting page',async()=>{
  vi.mocked(fetchText).mockResolvedValueOnce({url:'https://rss.test/resolve',body:'error',status:503}).mockResolvedValueOnce({url:'https://rss.test/resolve',body:'/list?p=1',status:200}).mockResolvedValueOnce({url:'https://rss.test/list?p=1',body:html('one'),status:200});
  const template='@js:java.ajax("/resolve?p="+page)';await expect(loadRssPage(feed,null,undefined,template)).rejects.toThrow('503');expect((await loadRssPage(feed,null,undefined,template)).articles[0].title).toBe('one');expect(vi.mocked(fetchText).mock.calls.map(v=>v[0].url)).toEqual(['https://rss.test/resolve?p=1','https://rss.test/resolve?p=1','https://rss.test/list?p=1']);
});
it('cancels URL script HTTP and ignores a late resolved address',async()=>{
  const controller=new AbortController();let finish!:(value:any)=>void;vi.mocked(fetchText).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const result=loadRssPage(feed,null,controller.signal,'@js:java.ajax("/slow")');const rejected=expect(result).rejects.toMatchObject({name:'AbortError'});
  await vi.waitFor(()=>expect(fetchText).toHaveBeenCalledOnce());expect(vi.mocked(fetchText).mock.calls[0][1]).toBe(controller.signal);controller.abort();finish({url:'https://rss.test/slow',body:'/late',status:200});await rejected;expect(fetchText).toHaveBeenCalledOnce();
});
it('cancels the resolved list request and ignores its late articles',async()=>{
  const controller=new AbortController();let finish!:(value:any)=>void;vi.mocked(fetchText).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const result=loadRssPage(feed,null,controller.signal,'/list?p={{page}}');const rejected=expect(result).rejects.toMatchObject({name:'AbortError'});
  await vi.waitFor(()=>expect(fetchText).toHaveBeenCalledOnce());controller.abort();finish({url:'https://rss.test/list?p=1',body:html('late'),status:200});await rejected;
});
it.each(['rss','atom'])('supports PAGE in standard %s and stops repeated linkless articles',async format=>{
  const row={...feed,legacy:{sourceUrl:base,ruleNextPage:'PAGE'}};
  reply(format==='rss'?'<rss><channel><title>RSS</title><item><title>Linkless</title><description>Body</description></item></channel></rss>':'<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom</title><entry><title>Linkless</title><summary>Body</summary></entry></feed>');
  const a=await loadRssPage(row,null,undefined,'/standard?p={{page}}');expect(a.articles[0].title).toBe('Linkless');expect(a.next?.page).toBe(2);expect(await loadRssPage(row,a.next)).toMatchObject({articles:[],next:null,notice:'已停止没有新增文章的分页'});
});
it('preserves dynamic rules and independent saved content across full own ZIP restore and reopen',async()=>{
  reply(html('one'));const category=(await loadRssCategories(feed))[0],a=await loadRssPage(feed,null,undefined,category.url);
  reply('<main>Complete body</main>');const article={...a.articles[0],...await loadRssContent(feed,a.articles[0])};await storage.put('feeds',feed.id,feed);await storage.saveRssFavorite(article);await storage.recordRssRead(article);
  const before=await readBackupArchive(await createBackupArchive(defaultContent));await storage.removeRssFavorites('all');await storage.clearRssHistory();await storage.restore(JSON.stringify(before));
  const after=await readBackupArchive(await createBackupArchive(defaultContent));for(const k of Object.keys(before).filter(k=>k!=='created'))expect(after[k],k).toEqual(before[k]);
  const db=await openDB('legado-reader');expect((await db.getAll('feeds'))[0].legacy.sortUrl).toBe('News::/list?page={{page}}');expect((await db.getAll('rssFavorites'))[0]).toMatchObject({sourceUrl:base,content:'Summary',body:'Complete body',pubDate:'2026-12-03'});db.close();
});
