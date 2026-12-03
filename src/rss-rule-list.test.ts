import 'fake-indexeddb/auto';
import {beforeEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import {fetchText} from './network';
import {loadRssPage,mergeRssArticles,RSS_ARTICLE_LIMIT,RSS_PAGE_LIMIT} from './rss-rule-list';
import {rssSourceSupport} from './rule-subscription-import';
import type {Feed} from './model';
import * as storage from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

vi.mock('./network',()=>({fetchText:vi.fn()}));
const feed:Feed={id:'rule',url:'https://rss.test/start',name:'Public rules',legacy:{sourceUrl:'https://rss.test/start',ruleArticles:'article',ruleTitle:'h2@text',ruleLink:'a@href',ruleDescription:'p@text',rulePubDate:'time@text',ruleNextPage:'a.next@href'}};
const article=(id:string,title=id)=>`<article><h2>${title}</h2><a href="${id}">Read</a><p>Public &amp; body</p><time>2026-12-03</time></article>`;
const reply=(body:string,url='https://rss.test/list/')=>vi.mocked(fetchText).mockResolvedValue({body,url,status:200});
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();vi.mocked(fetchText).mockReset();});

it('executes HTML list fields against the final response address with dates and plain descriptions',async()=>{
  reply(article('one','First')+'<a class="next" href="?page=2">Next</a>');const signal=new AbortController().signal;
  const page=await loadRssPage(feed,null,signal);
  expect(page.articles).toEqual([{sourceUrl:feed.url,sourceName:feed.name,url:'https://rss.test/list/one',title:'First',content:'Public & body',pubDate:'2026-12-03'}]);
  expect(page.next).toMatchObject({url:'https://rss.test/list/?page=2',page:2,visited:[feed.url,'https://rss.test/list/'],articleKeys:['https://rss.test/list/one']});
  expect(fetchText).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({url:feed.url,cookieJar:false}),signal);
});
it('executes JSONPath, JavaScript and XPath fields using the existing runtime',async()=>{
  reply(JSON.stringify({items:[{name:'JSON <b>title</b>',link:'/one',date:'Today',text:'<p>Summary</p>'}]}));
  const json={...feed,legacy:{sourceUrl:feed.url,ruleArticles:'$.items[*]',ruleTitle:'name',ruleLink:'link',rulePubDate:'date',ruleDescription:'text'}};
  expect((await loadRssPage(json)).articles[0]).toMatchObject({title:'JSON title',content:'Summary',pubDate:'Today'});
  const script={...json,legacy:{...json.legacy,ruleArticles:'@js:JSON.parse(result).items',ruleTitle:'@js:result.name+" "+page'}};
  expect((await loadRssPage(script)).articles[0].title).toBe('JSON title 1');
  reply(article('/xpath'));expect((await loadRssPage({...feed,legacy:{...feed.legacy!,ruleArticles:'//article',ruleTitle:'//h2/text()'}})).articles[0].title).toBe('/xpath');
});
it('reverses the list, ignores invalid entries and merges repeated identities while separating sources',async()=>{
  reply(article('a')+article('b')+article('a')+article('javascript:bad()')+article('empty',''));
  const page=await loadRssPage({...feed,legacy:{...feed.legacy!,ruleArticles:'-article'}});
  expect(page.articles.map(a=>a.title)).toEqual(['a','b']);
  expect(mergeRssArticles(page.articles,[page.articles[0],{...page.articles[0],sourceUrl:'https://rss.test/other'}])).toHaveLength(3);
});
it('keeps standard RSS and Atom with redirected relative links and linkless articles readable',async()=>{
  const plain={...feed,legacy:undefined};reply('<rss><channel><title>RSS</title><item><title>RSS article</title><link>one</link><description>Body</description></item><item><title>Linkless</title></item></channel></rss>');
  const rss=await loadRssPage(plain);expect(rss.articles.map(a=>a.url)).toEqual(['https://rss.test/list/one','']);expect(rss.next).toBeNull();
  reply('<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom</title><entry><title>Atom article</title><link href="two"/><summary>Summary</summary></entry></feed>');
  expect((await loadRssPage(plain)).articles[0]).toMatchObject({title:'Atom article',url:'https://rss.test/list/two',content:'Summary'});
});
it('returns an empty list and does not fetch article content when descriptions are absent',async()=>{
  reply('<div>No articles</div><a class="next" href="/2">Next</a>');expect(await loadRssPage(feed)).toMatchObject({articles:[],next:null});
  reply(article('one'));const result=await loadRssPage({...feed,legacy:{...feed.legacy!,ruleDescription:''}});expect(result.articles[0].content).toBe('');expect(fetchText).toHaveBeenCalledTimes(2);
});
it('stops pagination loops, redirects back to a read page, invalid links and the page limit',async()=>{
  reply(article('one')+'<a class="next" href="/start#again">Next</a>');expect(await loadRssPage(feed)).toMatchObject({next:null,notice:'已停止重复地址的分页'});
  reply(article('one')+'<a class="next" href="/next">Next</a>');expect(await loadRssPage(feed,{url:'https://rss.test/last',page:RSS_PAGE_LIMIT,visited:[]})).toMatchObject({next:null,notice:`已达到 ${RSS_PAGE_LIMIT} 页上限`});
  expect(await loadRssPage(feed,{url:feed.url,page:2,visited:[feed.url]})).toMatchObject({next:null,notice:expect.stringContaining('重复')});
  expect(await loadRssPage(feed,{url:'https://rss.test/2',page:2,visited:['https://rss.test/list/']})).toMatchObject({next:null,notice:expect.stringContaining('重定向')});
  reply(article('one')+'<a class="next" href="javascript:bad()">Next</a>');expect(await loadRssPage(feed)).toMatchObject({next:null,notice:expect.stringContaining('不是有效')});
});
it('bounds per-page extraction and the total merged list',async()=>{
  reply(JSON.stringify({items:Array.from({length:RSS_ARTICLE_LIMIT+1},(_,n)=>({name:'Item '+n,link:'/item/'+n}))}));
  const page=await loadRssPage({...feed,legacy:{sourceUrl:feed.url,ruleArticles:'$.items[*]',ruleTitle:'name',ruleLink:'link'}});
  expect(page.articles).toHaveLength(RSS_ARTICLE_LIMIT);expect(page.notice).toContain('1000');
  expect(mergeRssArticles(page.articles,[{...page.articles[0],url:'https://rss.test/extra'}])).toHaveLength(RSS_ARTICLE_LIMIT);
},20000);
it('rejects unsupported settings before making requests',async()=>{
  for(const extension of [{header:4},{ruleContent:4},{sortUrl:4},{singleUrl:true},{type:1},{ruleTitle:4},{ruleArticles:' '},{ruleLink:''}]){
    const value={...feed,legacy:{...feed.legacy!,...extension}};expect(rssSourceSupport(value)).not.toBe('');await expect(loadRssPage(value)).rejects.toThrow();
  }
  await expect(loadRssPage({...feed,url:'ftp://rss.test/a'})).rejects.toThrow('暂不支持');
  expect(fetchText).not.toHaveBeenCalled();
});
it('rejects HTTP failures and a response arriving after cancellation',async()=>{
  vi.mocked(fetchText).mockResolvedValue({url:feed.url,body:'error',status:503});await expect(loadRssPage(feed)).rejects.toThrow('503');
  const controller=new AbortController();let finish!:(value:any)=>void;vi.mocked(fetchText).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const result=loadRssPage(feed,null,controller.signal);const rejected=expect(result).rejects.toMatchObject({name:'AbortError'});await vi.waitFor(()=>expect(finish).toBeTypeOf('function'));controller.abort();finish({url:feed.url,body:article('one'),status:200});await rejected;
  const calls=vi.mocked(fetchText).mock.calls.length;await expect(loadRssPage(feed,null,controller.signal)).rejects.toMatchObject({name:'AbortError'});expect(fetchText).toHaveBeenCalledTimes(calls);
});
it('passes cancellation into script-issued requests',async()=>{
  const controller=new AbortController();let finish!:(value:any)=>void;
  vi.mocked(fetchText).mockResolvedValueOnce({url:feed.url,body:'{}',status:200}).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const result=loadRssPage({...feed,legacy:{sourceUrl:feed.url,ruleArticles:'@js:JSON.parse(java.ajax("/api")).items',ruleTitle:'name',ruleLink:'link'}},null,controller.signal);
  const rejected=expect(result).rejects.toThrow();await vi.waitFor(()=>expect(fetchText).toHaveBeenCalledTimes(2));expect(vi.mocked(fetchText).mock.calls[1][1]).toBe(controller.signal);
  controller.abort();finish({url:'https://rss.test/api',body:'{"items":[]}',status:200});await rejected;
});
it('keeps dated snapshots across complete own ZIP restore, ignored collections and database reopen',async()=>{
  reply(article('one'));const row=(await loadRssPage(feed)).articles[0];await storage.put('feeds',feed.id,feed);await storage.saveRssFavorite(row);await storage.recordRssRead(row);
  await storage.saveRssFavorite({...row,sourceUrl:'https://rss.test/other'});await storage.recordRssRead({...row,sourceUrl:'https://rss.test/other'});
  const original=await readBackupArchive(await createBackupArchive(defaultContent));expect(original.rssFavorites).toHaveLength(2);expect(original.rssHistory).toHaveLength(2);
  await storage.removeRssFavorites('all');await storage.clearRssHistory();await storage.restore(JSON.stringify(original));
  const restored=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(original).filter(k=>k!=='created'))expect(restored[key],key).toEqual(original[key]);
  await storage.recordRssRead({...row,pubDate:'Local date'});const local=await storage.all('rssHistory');await storage.restore(JSON.stringify(original),['rssHistory']);expect(await storage.all('rssHistory')).toEqual(local);
  const db=await openDB('legado-reader');expect((await db.getAll('rssFavorites'))[0].pubDate).toBe(row.pubDate);db.close();
  const invalid={...original,rssFavorites:[{...original.rssFavorites![0],pubDate:123}]};await expect(storage.restore(JSON.stringify(invalid))).rejects.toThrow('收藏');
});
