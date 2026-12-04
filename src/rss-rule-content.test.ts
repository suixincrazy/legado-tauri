import 'fake-indexeddb/auto';
import {beforeEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import type {Feed} from './model';
import {DEFAULT_SETTINGS,newBook} from './model';
import {fetchText} from './network';
import {loadRssContent,RSS_CONTENT_PAGE_LIMIT,RSS_CONTENT_TEXT_LIMIT} from './rss-rule-content';
import {loadRssPage} from './rss-rule-list';
import {rssSourceSupport} from './rule-subscription-import';
import type {FeedArticle} from './rss-favorites';
import * as storage from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

vi.mock('./network',()=>({fetchText:vi.fn()}));
const feed:Feed={id:'rule',url:'https://rss.test/list',name:'Public',legacy:{sourceUrl:'https://rss.test/list',ruleArticles:'article',ruleTitle:'h2@text',ruleLink:'a@href',ruleContent:'main@html',nextContentUrl:'a.next@href'}};
const article:FeedArticle={sourceUrl:feed.url,sourceName:feed.name,url:'https://rss.test/start',title:'Article',content:'List summary',pubDate:'2026-12-03'};
const reply=(body:string,url=article.url)=>({body,url,status:200});
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();vi.mocked(fetchText).mockReset();});

it('loads plain body separately from the summary and follows final-address relative links once',async()=>{
  vi.mocked(fetchText).mockResolvedValueOnce(reply('<main><p>First &amp; text</p><script>bad()</script><p>Second paragraph</p></main><a class="next" href="2">Next</a>','https://rss.test/content/1'))
    .mockResolvedValueOnce(reply('<main>Last page</main><a class="next" href="/start#loop">Again</a>','https://rss.test/content/2'));
  const controller=new AbortController(),result=await loadRssContent(feed,article,controller.signal);
  expect(result).toEqual({body:'First & text\nSecond paragraph\n\nLast page',bodyHtml:'<p>First &amp; text</p><p>Second paragraph</p><hr><p>Last page</p>',pages:2});expect(article.content).toBe('List summary');
  expect(vi.mocked(fetchText).mock.calls.map(c=>c[0].url)).toEqual([article.url,'https://rss.test/content/2']);
  expect(vi.mocked(fetchText).mock.calls.every(c=>c[1]===controller.signal&&c[0].cookieJar===false)).toBe(true);
});
it.each([
  ['$.body',JSON.stringify({body:'<p>JSON body</p>'}),'JSON body','<p>JSON body</p>'],
  ['//main/text()','<main>XPath body</main>','XPath body',undefined],
  ['@js:JSON.parse(result).body+" "+page',JSON.stringify({body:'Script body'}),'Script body 1',undefined],
])('executes the existing %s content runtime',async(rule,raw,expected,bodyHtml)=>{
  vi.mocked(fetchText).mockResolvedValue(reply(raw));expect(await loadRssContent({...feed,legacy:{...feed.legacy!,ruleContent:rule,nextContentUrl:''}},article)).toEqual({body:expected,...bodyHtml?{bodyHtml}:{},pages:1});
});
it('reads a deduplicated explicit page list in order without recursively expanding each listed page',async()=>{
  vi.mocked(fetchText).mockImplementation(async r=>reply(`<main>${new URL(r.url).pathname}</main>`+(r.url===article.url?'<a class="next" href="/2">2</a><a class="next" href="/3">3</a><a class="next" href="/2#again">2</a>':'<a class="next" href="/unexpected">No</a>'),r.url));
  expect(await loadRssContent(feed,article)).toEqual({body:'/start\n\n/2\n\n/3',pages:3});expect(fetchText).toHaveBeenCalledTimes(3);
});
it('stops when a next page redirects to a previously processed page',async()=>{
  vi.mocked(fetchText).mockResolvedValueOnce(reply('<main>First</main><a class="next" href="/2">Next</a>')).mockResolvedValueOnce(reply('<main>Duplicate</main>'));
  expect(await loadRssContent(feed,article)).toEqual({body:'First',pages:1});expect(fetchText).toHaveBeenCalledTimes(2);
});
it.each(['javascript:bad()','file:///secret','https://user:password@rss.test/2','https://rss.test/{{missing}}'])('rejects invalid next address %s before requesting it',async url=>{
  vi.mocked(fetchText).mockResolvedValue(reply(`<main>First</main><a class="next" href="${url}">Next</a>`));
  await expect(loadRssContent(feed,article)).rejects.toThrow();expect(fetchText).toHaveBeenCalledTimes(1);
});
it('bounds sequential and explicit pagination without returning a partial body as success',async()=>{
  vi.mocked(fetchText).mockImplementation(async r=>{const n=Number(new URL(r.url).searchParams.get('p')||0);return reply(`<main>Page ${n}</main><a class="next" href="?p=${n+1}">Next</a>`,r.url);});
  await expect(loadRssContent(feed,article)).rejects.toThrow('20 页');expect(fetchText).toHaveBeenCalledTimes(RSS_CONTENT_PAGE_LIMIT);
  vi.mocked(fetchText).mockReset().mockResolvedValue(reply('<main>First</main>'+Array.from({length:20},(_,n)=>`<a class="next" href="/${n}">Next</a>`).join('')));
  await expect(loadRssContent(feed,article)).rejects.toThrow('20 页');expect(fetchText).toHaveBeenCalledTimes(1);
});
it('rejects an empty result, HTTP failure and an oversized extracted body',async()=>{
  vi.mocked(fetchText).mockResolvedValue(reply('<main> </main>'));await expect(loadRssContent(feed,article)).rejects.toThrow('未提取');
  vi.mocked(fetchText).mockResolvedValue({...reply('Unavailable'),status:503});await expect(loadRssContent(feed,article)).rejects.toThrow('503');
  vi.mocked(fetchText).mockResolvedValue(reply(JSON.stringify({body:'x'.repeat(RSS_CONTENT_TEXT_LIMIT+1)})));
  await expect(loadRssContent({...feed,legacy:{...feed.legacy!,ruleContent:'$.body'}},article)).rejects.toThrow('2 Mi');
});
it('accepts content-only configuration on standard RSS but still rejects unrelated unsupported settings',async()=>{
  vi.mocked(fetchText).mockResolvedValue(reply('<rss><channel><item><title>Standard</title><link>https://rss.test/one</link><description>Summary</description></item></channel></rss>',feed.url));
  const standard={...feed,legacy:{sourceUrl:feed.url,ruleContent:'main@html'}};
  expect(rssSourceSupport(standard)).toBe('');expect((await loadRssPage(standard)).articles[0].content).toBe('Summary');
  expect(fetchText).toHaveBeenCalledTimes(1);
  for(const extra of [{nextContentUrl:42},{ruleContent:42},{header:4},{loginUrl:42},{injectJs:'x'},{coverDecodeJs:'result'}])expect(rssSourceSupport({...feed,legacy:{...feed.legacy!,...extra}})).not.toBe('');
  expect(rssSourceSupport({...feed,legacy:{sourceUrl:feed.url,nextContentUrl:'a@href'}})).toContain('正文规则');
  await expect(loadRssContent(feed,{...article,sourceUrl:'https://other.test'})).rejects.toThrow('不一致');
});
it('propagates cancellation into requests and discards late responses',async()=>{
  const controller=new AbortController();let finish!:(r:any)=>void;
  vi.mocked(fetchText).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const pending=loadRssContent(feed,article,controller.signal),failed=expect(pending).rejects.toMatchObject({name:'AbortError'});
  await vi.waitFor(()=>expect(fetchText).toHaveBeenCalledOnce());controller.abort();finish(reply('<main>Late</main>'));await failed;
  await expect(loadRssContent(feed,article,controller.signal)).rejects.toMatchObject({name:'AbortError'});expect(fetchText).toHaveBeenCalledOnce();
});
it('propagates cancellation into script-issued content requests',async()=>{
  const controller=new AbortController();let finish!:(r:any)=>void;
  vi.mocked(fetchText).mockResolvedValueOnce(reply('{}')).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const pending=loadRssContent({...feed,legacy:{...feed.legacy!,ruleContent:'@js:java.ajax("/body")'}},article,controller.signal),failed=expect(pending).rejects.toThrow();
  await vi.waitFor(()=>expect(fetchText).toHaveBeenCalledTimes(2));expect(vi.mocked(fetchText).mock.calls[1][1]).toBe(controller.signal);
  controller.abort();finish(reply('Late','https://rss.test/body'));await failed;
});
it('updates only saved body while preserving edited favorite metadata and history time',async()=>{
  await storage.saveRssFavorite(article);await storage.saveRssFavorite(article,{title:'Edited title',group:'Custom'});await storage.recordRssRead(article);
  const other={...article,sourceUrl:'https://other.test'};await storage.saveRssFavorite(other);await storage.recordRssRead(other);
  const before=JSON.parse(await storage.backup());await storage.saveRssArticleBody(article,'Full body');const after=JSON.parse(await storage.backup());
  for(const name of ['rssFavorites','rssHistory'])expect(after[name]).toEqual(before[name].map((row:any)=>row.sourceUrl===article.sourceUrl?{...row,body:'Full body'}:row));
  await storage.recordRssRead(article);expect((await storage.all<any>('rssHistory')).find(row=>row.sourceUrl===article.sourceUrl).body).toBe('Full body');
  await storage.removeRssFavorites({article});await storage.clearRssHistory(article.sourceUrl);await storage.saveRssArticleBody(article,'New body');
  expect(await storage.all('rssFavorites')).toHaveLength(1);expect(await storage.all('rssHistory')).toHaveLength(1);
});
it('honors history disable and cancellation without recreating or replacing snapshots',async()=>{
  await storage.recordRssRead(article);await storage.saveRssFavorite(article);await storage.put('settings','reader',{...DEFAULT_SETTINGS,rssHistoryEnabled:false});
  const controller=new AbortController();controller.abort();await expect(storage.saveRssArticleBody(article,'Cancelled',controller.signal)).rejects.toMatchObject({name:'AbortError'});
  await storage.saveRssArticleBody(article,'Favorite only');expect((await storage.all<any>('rssFavorites'))[0].body).toBe('Favorite only');expect((await storage.all<any>('rssHistory'))[0].body).toBeUndefined();
});
it('keeps full body, summary and date through own ZIP, selective restore and database reopen',async()=>{
  const book={...newBook('Protected','txt',[{title:'One',content:'Protected body'}]),id:'protected'};await storage.put('books',book.id,book);
  await storage.put('feeds',feed.id,feed);await storage.saveRssFavorite(article);await storage.recordRssRead(article);await storage.saveRssArticleBody(article,'Saved text\nSecond paragraph');
  const original=await readBackupArchive(await createBackupArchive(defaultContent));await storage.removeRssFavorites('all');await storage.clearRssHistory();await storage.restore(JSON.stringify(original));
  const after=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(original).filter(k=>k!=='created'))expect(after[key],key).toEqual(original[key]);
  await storage.saveRssArticleBody(article,'Local body');const local=await storage.all('rssFavorites');await storage.restore(JSON.stringify(original),['rssFavorites']);expect(await storage.all('rssFavorites')).toEqual(local);
  const db=await openDB('legado-reader');expect((await db.getAll('rssHistory'))[0]).toMatchObject({...article,body:'Saved text\nSecond paragraph'});db.close();
  await expect(storage.restore(JSON.stringify({...original,rssFavorites:[{...original.rssFavorites[0],body:7}]}))).rejects.toThrow('收藏');
  await expect(storage.restore(JSON.stringify({...original,rssHistory:[{...original.rssHistory[0],body:null}]}))).rejects.toThrow('历史');
});
