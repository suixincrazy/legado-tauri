import 'fake-indexeddb/auto';
import {beforeEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import {fetchText} from './network';
import {loadRssCategories,parseRssCategories,RSS_CATEGORY_LIMIT,RSS_CATEGORY_TEXT_LIMIT} from './rss-categories';
import {loadRssPage} from './rss-rule-list';
import {loadRssContent} from './rss-rule-content';
import {rssSourceSupport} from './rule-subscription-import';
import type {Feed} from './model';
import * as storage from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

vi.mock('./network',()=>({fetchText:vi.fn()}));
const base='https://rss.test/source';
const feed:Feed={id:base,url:base,name:'Public categories',legacy:{sourceUrl:base,sortUrl:'News::/news&&Books::/books',ruleArticles:'article',ruleTitle:'h2@text',ruleLink:'a@href',ruleDescription:'p@text',rulePubDate:'time@text',ruleNextPage:'a.next@href',ruleContent:'main@html'}};
const html='<article><h2>Shared article</h2><a href="/shared">Open</a><p>List summary</p><time>2026-12-03</time></article>';
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();vi.mocked(fetchText).mockReset();});

it('parses names and relative addresses with mixed delimiters and keeps first duplicate URL',()=>{
  expect(parseRssCategories(' News :: /news#top &&News::/books\r\nAgain::/news\n ::/last',base)).toEqual([{name:'News',url:'https://rss.test/news'},{name:'News',url:'https://rss.test/books'},{name:'默认分类',url:'https://rss.test/last'}]);
});
it('falls back only for empty configuration and preserves IPv6 and URL query delimiters',()=>{
  expect(parseRssCategories(' \n&& ',base)).toEqual([{name:'全部',url:base}]);
  expect(parseRssCategories('V6::http://[::1]:18886/news?key=a::b',base)[0].url).toBe('http://[::1]:18886/news?key=a::b');
});
it.each(['Missing separator','Name::','Name::javascript:alert(1)','Name::https://u:p@rss.test/a','Name::<js>bad()','Name::/a,{"method":"POST"}'])('rejects malformed or unsupported category %s',value=>{
  expect(()=>parseRssCategories(value,base)).toThrow();
});
it('rejects oversized configuration and too many entries without partial categories',()=>{
  expect(()=>parseRssCategories('a'.repeat(RSS_CATEGORY_TEXT_LIMIT+1),base)).toThrow('64 Ki');
  expect(()=>parseRssCategories(Array.from({length:RSS_CATEGORY_LIMIT+1},(_,i)=>`Item::/${i}`).join('\n'),base)).toThrow('100');
});
it('loads static and absent categories without fetching the source URL',async()=>{
  expect(rssSourceSupport(feed)).toBe('');expect(await loadRssCategories(feed)).toHaveLength(2);
  expect(await loadRssCategories({...feed,legacy:undefined})).toEqual([{name:'全部',url:base}]);expect(fetchText).not.toHaveBeenCalled();
});
it.each(['@js:"News::/news\\nBooks::/books"','<js>"News::/news\\nBooks::/books"</js>'])('evaluates generated categories using the sandbox: %s',sortUrl=>expect(loadRssCategories({...feed,legacy:{...feed.legacy!,sortUrl}})).resolves.toHaveLength(2));
it('executes an HTTP category script with the original source base and cancellation signal',async()=>{
  const signal=new AbortController().signal;vi.mocked(fetchText).mockResolvedValue({url:'https://rss.test/categories',status:200,body:'News::/news'});
  const result=await loadRssCategories({...feed,legacy:{...feed.legacy!,sortUrl:'@js:java.ajax("/categories")'}},signal);
  expect(result).toEqual([{name:'News',url:'https://rss.test/news'}]);expect(fetchText).toHaveBeenCalledWith(expect.objectContaining({url:'https://rss.test/categories',cookieJar:false}),signal);
});
it.each(['<js>"News::/news"','@js:','@js:42','@js:throw new Error("bad categories")','@js:({name:"News"})'])('rejects invalid script output without falling back to the source: %s',async sortUrl=>{
  await expect(loadRssCategories({...feed,legacy:{...feed.legacy!,sortUrl}})).rejects.toThrow();
});
it('propagates script HTTP failure and supports a clean retry',async()=>{
  const source={...feed,legacy:{...feed.legacy!,sortUrl:'@js:java.ajax("/categories")'}};
  vi.mocked(fetchText).mockResolvedValueOnce({url:base,status:503,body:'Unavailable'}).mockResolvedValueOnce({url:base,status:200,body:'News::/news'});
  await expect(loadRssCategories(source)).rejects.toThrow('503');expect(await loadRssCategories(source)).toHaveLength(1);
});
it('cancels generated category requests and ignores their late response',async()=>{
  const controller=new AbortController();let finish!:(value:any)=>void;vi.mocked(fetchText).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const result=loadRssCategories({...feed,legacy:{...feed.legacy!,sortUrl:'@js:java.ajax("/slow")'}},controller.signal);const rejected=expect(result).rejects.toThrow();
  await vi.waitFor(()=>expect(fetchText).toHaveBeenCalledOnce());expect(vi.mocked(fetchText).mock.calls[0][1]).toBe(controller.signal);
  controller.abort();finish({url:base,status:200,body:'Late::/late'});await rejected;
  await expect(loadRssCategories(feed,controller.signal)).rejects.toMatchObject({name:'AbortError'});expect(fetchText).toHaveBeenCalledOnce();
});
it('retains original source identity through category redirects, pagination, body and saved snapshots',async()=>{
  vi.mocked(fetchText).mockImplementation(async request=>({url:request.url==='https://rss.test/news'?'https://rss.test/news/':request.url,status:200,body:request.url==='https://rss.test/shared'?'<main>Saved full body</main>':html+'<a class="next" href="?page=2">Next</a>'}));
  const page=await loadRssPage(feed,null,undefined,'https://rss.test/news');expect(page.articles[0]).toMatchObject({sourceUrl:base,sourceName:feed.name,url:'https://rss.test/shared'});expect(page.next?.url).toBe('https://rss.test/news/?page=2');
  const next=await loadRssPage(feed,page.next);expect(next).toMatchObject({articles:[],next:null,notice:'已停止没有新增文章的分页'});
  const other=await loadRssPage(feed,null,undefined,'https://rss.test/books');expect(other.articles[0]).toEqual(page.articles[0]);
  const article={...page.articles[0],...await loadRssContent(feed,page.articles[0])};await storage.put('feeds',feed.id,feed);await storage.saveRssFavorite(article);await storage.recordRssRead(article);await storage.recordRssRead(other.articles[0]);
  expect(await storage.all('rssFavorites')).toHaveLength(1);expect((await storage.all<any>('rssHistory'))[0]).toMatchObject({sourceUrl:base,body:'Saved full body',content:'List summary',pubDate:'2026-12-03'});
  const before=await readBackupArchive(await createBackupArchive(defaultContent));await storage.removeRssFavorites('all');await storage.clearRssHistory();await storage.restore(JSON.stringify(before));
  const after=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(before).filter(k=>k!=='created'))expect(after[key],key).toEqual(before[key]);
  const db=await openDB('legado-reader');expect((await db.getAll('feeds'))[0].legacy.sortUrl).toBe(feed.legacy!.sortUrl);expect((await db.getAll('rssFavorites'))[0].body).toBe('Saved full body');db.close();
});
it('loads standard RSS category URLs while keeping stable source identity',async()=>{
  vi.mocked(fetchText).mockResolvedValue({url:'https://rss.test/news/',status:200,body:'<rss><channel><title>Category title</title><item><title>RSS item</title><link>one</link></item></channel></rss>'});
  const result=await loadRssPage({...feed,legacy:{sourceUrl:base,sortUrl:'News::/news'}},null,undefined,'https://rss.test/news');
  expect(result.articles[0]).toMatchObject({sourceUrl:base,url:'https://rss.test/news/one'});
});
