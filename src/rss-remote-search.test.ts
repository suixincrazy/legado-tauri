import 'fake-indexeddb/auto';
import {beforeEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import {fetchText} from './network';
import {loadRssPage} from './rss-rule-list';
import {loadRssContent} from './rss-rule-content';
import {hasRssSearch,RSS_SEARCH_LIMIT} from './rss-remote-search';
import type {Feed} from './model';
import * as storage from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

vi.mock('./network',()=>({fetchText:vi.fn()}));
const url='https://rss.test/source';
const feed:Feed={id:url,url,name:'Public search',legacy:{sourceUrl:url,searchUrl:'/search?q={{key}}&p={{page}}',ruleArticles:'article',ruleTitle:'h2@text',ruleLink:'a@href',ruleDescription:'p@text',rulePubDate:'time@text',ruleNextPage:'PAGE',ruleContent:'main@html'}};
const html=(id:string)=>`<article><h2>${id}</h2><a href="/article/${id}">Read</a><p>Summary</p><time>2026-12-03</time></article>`;
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();vi.mocked(fetchText).mockReset();});
const reply=(body:string)=>vi.mocked(fetchText).mockImplementation(async req=>({url:req.url,body,status:200}));
const search=(key:string,row=feed)=>loadRssPage(row,null,undefined,undefined,key);
it.each(['中文 空格','a&b=1+#?%/','{{page}}<x,y>@js:bad()','quotes " \' ()'])('encodes literal key without query injection or evaluation: %s',async key=>{
  reply(html('one'));const page=await search(key);const request=new URL(vi.mocked(fetchText).mock.calls[0][0].url);
  expect([...request.searchParams.keys()]).toEqual(['q','p']);expect(request.searchParams.get('q')).toBe(key);expect(request.searchParams.get('p')).toBe('1');expect(page.articles[0].sourceUrl).toBe(url);
});
it('keeps raw key in scripts and permits explicit encoding in URL expressions',async()=>{
  reply(html('one'));const key='中文 &%';await search(key,{...feed,legacy:{...feed.legacy!,searchUrl:'<js>"/search?q="+encodeURIComponent(key)+"&p="+page</js>'}});expect(new URL(vi.mocked(fetchText).mock.calls[0][0].url).searchParams.get('q')).toBe(key);
  await search(key,{...feed,legacy:{...feed.legacy!,searchUrl:'/search?q={{encodeURIComponent(key)}}&p={{page}}'}});expect(new URL(vi.mocked(fetchText).mock.calls[1][0].url).searchParams.get('q')).toBe(key);
});
it('preserves query and page template in the cursor through redirects and overlap',async()=>{
  reply(html('one'));const a=await search('  Books  ');expect(a.next?.search).toEqual({sourceUrl:url,key:'Books',template:'/search?q={{key}}&p={{page}}'});
  vi.mocked(fetchText).mockResolvedValue({url:'https://rss.test/redirect/',body:html('one')+html('two'),status:200});const b=await loadRssPage(feed,a.next);
  expect(vi.mocked(fetchText).mock.calls[1][0].url).toBe('https://rss.test/search?q=Books&p=2');expect(b.articles.map(v=>v.title)).toEqual(['two']);
});
it('retains raw query in extraction rules and an extracted static next link',async()=>{
  const row={...feed,legacy:{...feed.legacy!,ruleTitle:'@js:key+" "+page',ruleNextPage:'a.next@href'}};reply(html('one')+'<a class="next" href="/next?token=fixed">Next</a>');
  const a=await search('中文 &',row);expect(a.articles[0].title).toBe('中文 & 1');reply(html('two'));const b=await loadRssPage(row,a.next);
  expect(vi.mocked(fetchText).mock.calls[1][0].url).toBe('https://rss.test/next?token=fixed');expect(b.articles[0].title).toBe('中文 & 2');expect(b.next).toBeNull();
});
it('rejects blank or oversized queries before requesting anything',async()=>{
  reply(html('one'));for(const key of ['', ' \n ', 'a'.repeat(RSS_SEARCH_LIMIT+1)])await expect(search(key)).rejects.toThrow();expect(fetchText).not.toHaveBeenCalled();
  await search('a'.repeat(RSS_SEARCH_LIMIT));expect(fetchText).toHaveBeenCalledOnce();
});
it.each([undefined,42,'','  ','javascript:alert(1)','/search,{"method":"DELETE"}'])('rejects absent or invalid searchUrl: %s',async searchUrl=>{
  await expect(search('word',{...feed,legacy:{...feed.legacy!,searchUrl}})).rejects.toThrow();expect(fetchText).not.toHaveBeenCalled();
});
it('requires restarting when source, key or search configuration differs from the cursor',async()=>{
  reply(html('one'));const a=await search('word');const before=vi.mocked(fetchText).mock.calls.length;
  for(const row of [{...feed,url:'https://rss.test/other'},{...feed,legacy:{...feed.legacy!,searchUrl:'/changed?q={{key}}'}}])await expect(loadRssPage(row,a.next)).rejects.toThrow('重新搜索');
  await expect(loadRssPage(feed,a.next,undefined,undefined,'different')).rejects.toThrow('重新搜索');expect(fetchText).toHaveBeenCalledTimes(before);
});
it('retries the same query and page without advancing the cursor after a failed request',async()=>{
  reply(html('one'));const a=await search('one & two'),saved=structuredClone(a.next);vi.mocked(fetchText).mockRejectedValueOnce(new Error('HTTP 503'));
  await expect(loadRssPage(feed,a.next)).rejects.toThrow('503');reply(html('two'));await loadRssPage(feed,a.next);expect(a.next).toEqual(saved);expect(vi.mocked(fetchText).mock.calls[1][0].url).toBe(vi.mocked(fetchText).mock.calls[2][0].url);
});
it('stops empty and repeated search pages and handles standard RSS search',async()=>{
  reply('<rss><channel><title>Results</title><item><title>One</title><link>/article/one</link></item></channel></rss>');const row={...feed,legacy:{sourceUrl:url,searchUrl:'/search?q={{key}}&p={{page}}',ruleNextPage:'PAGE'}};
  const a=await search('word',row);expect(a.articles[0]).toMatchObject({sourceUrl:url,title:'One'});expect(await loadRssPage(row,a.next)).toMatchObject({next:null,notice:'已停止没有新增文章的分页'});
  reply('<rss><channel><title>Results</title></channel></rss>');expect(await loadRssPage(row,a.next)).toMatchObject({articles:[],next:null,notice:'已停止没有文章的分页'});
});
it('propagates cancellation through search URL scripts and never requests late addresses',async()=>{
  const controller=new AbortController();let complete!:(v:any)=>void;vi.mocked(fetchText).mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;}));
  const row={...feed,legacy:{...feed.legacy!,searchUrl:'@js:java.ajax("/resolve?q="+encodeURIComponent(key))'}};
  const promise=loadRssPage(row,null,controller.signal,undefined,'slow &');const rejected=expect(promise).rejects.toMatchObject({name:'AbortError'});await vi.waitFor(()=>expect(fetchText).toHaveBeenCalledOnce());expect(vi.mocked(fetchText).mock.calls[0][1]).toBe(controller.signal);
  controller.abort();complete({url:'https://rss.test/resolve',body:'/late',status:200});await rejected;expect(fetchText).toHaveBeenCalledOnce();
});
it('shares article identity between browsing and search and restores rules plus independent snapshots',async()=>{
  reply(html('one'));const a=(await loadRssPage(feed)).articles[0],b=(await search('word')).articles[0];expect(b).toEqual(a);
  reply('<main>Complete body</main>');const saved={...b,...await loadRssContent(feed,b)};await storage.put('feeds',feed.id,feed);await storage.saveRssFavorite(saved);await storage.recordRssRead(saved);await storage.recordRssRead(a);
  const before=await readBackupArchive(await createBackupArchive(defaultContent));expect(before.rssHistory).toHaveLength(1);expect(before.rssFavorites).toHaveLength(1);
  await storage.removeRssFavorites('all');await storage.clearRssHistory();await storage.restore(JSON.stringify(before));const after=await readBackupArchive(await createBackupArchive(defaultContent));for(const k of Object.keys(before).filter(k=>k!=='created'))expect(after[k],k).toEqual(before[k]);
  const db=await openDB('legado-reader');expect((await db.getAll('rssFavorites'))[0]).toMatchObject({sourceUrl:url,body:'Complete body',content:'Summary',pubDate:'2026-12-03'});expect(hasRssSearch((await db.getAll('feeds'))[0])).toBe(true);db.close();
});
