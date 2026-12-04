import 'fake-indexeddb/auto';
import {beforeEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import {rssRichContent,RSS_RICH_LIMIT} from './rss-rich-content';
import {parseFeedArticles,type FeedArticle} from './rss-favorites';
import {loadRssPage} from './rss-rule-list';
import {loadRssContent} from './rss-rule-content';
import {fetchText} from './network';
import {DEFAULT_SETTINGS,type Feed} from './model';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';

vi.mock('./network',()=>({fetchText:vi.fn()}));
const base='https://public.test/final/page',feed:Feed={id:'rich',name:'Public rich',url:'https://public.test/feed',legacy:{sourceUrl:'https://public.test/feed',ruleContent:'main@html',nextContentUrl:'a.next@href'}};
const article:FeedArticle={sourceUrl:feed.url,sourceName:feed.name,url:'https://public.test/start',title:'Public article',content:'Summary'};
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const n of db.objectStoreNames)await db.clear(n);db.close();vi.mocked(fetchText).mockReset();});

it('keeps semantic content and resolves links and images without author style or attributes',()=>{
 const result=rssRichContent('<h2 id="x">Title</h2><p style="position:fixed"><strong>Bold</strong> and <em>emphasis</em><br><a href="next" target="_self" download ping="/track">Link</a></p><img src="../image.png" srcset="/track 2x" alt="Public"><table><tr><td colspan="2" rowspan="999">Cell</td></tr></table>',base);
 expect(result.text).toContain('Title');expect(result.text).toContain('Bold and emphasis');expect(result.html).toContain('<strong>Bold</strong>');expect(result.html).toContain('href="https://public.test/final/next"');expect(result.html).toContain('src="https://public.test/image.png"');expect(result.html).toContain('colspan="2"');expect(result.html).not.toMatch(/style=|id=|target=|download|ping=|srcset=|rowspan=/);
});
it('drops active markup, namespaces, forms and executable payloads',()=>{
 const result=rssRichContent('<p>Readable</p><script>window.pwned=1</script><iframe src="/frame"></iframe><style>@import "/track"</style><svg><a href="javascript:bad()">svg text</a></svg><math><mtext>math text</mtext></math><form><input autofocus><button>Submit</button></form><video src="/movie"></video><img src="/image" onerror="bad()"><a href="jav&#x61;script:bad()">Bad link</a><p class="overlay" data-x="secret" onclick="bad()">Final</p>',base);
 expect(result.html).toContain('<p>Readable</p>');expect(result.html).toContain('Bad link');expect(result.html).not.toMatch(/script|iframe|style|svg|math|form|input|button|video|onclick|onerror|class=|data-x|window\.pwned|javascript:/i);
});
it.each(['javascript:alert(1)','data:image/svg+xml,bad','file:///private','https://user:pass@public.test/x','blob:https://public.test/id'])('does not make %s navigable or loadable',url=>{
 const result=rssRichContent(`<a href="${url}">Read</a><img src="${url}" alt="Fallback">`,base);
 expect(result.html).toBeUndefined();expect(result.text).toBe('ReadFallback');
});
it('ignores document base/meta changes and handles malformed markup with an inert allowlist',()=>{
 const result=rssRichContent('<base href="https://other.test/"><meta http-equiv="refresh" content="0;url=/go"><p>A<em>B<img src="pic" href="/extra"><a src="/other" href="more">Link',base);
 expect(result.html).toContain('src="https://public.test/final/pic"');expect(result.html).toContain('href="https://public.test/final/more"');expect(result.html).not.toMatch(/other\.test|meta|base|href="\/extra|src="\/other/);
});
it('bounds raw content, output, nodes and nesting before rendering',()=>{
 expect(()=>rssRichContent('x'.repeat(RSS_RICH_LIMIT+1),base)).toThrow('2 Mi');
 expect(()=>rssRichContent('<span>'.repeat(50)+'Text'+'</span>'.repeat(50),base)).toThrow('结构');
 expect(()=>rssRichContent('<br>'.repeat(4001),base)).toThrow('结构');
});
it('keeps plain text and escapes entities without inventing HTML',()=>{
 expect(rssRichContent('First &amp; second\nNext',base)).toEqual({text:'First & second\nNext'});
 expect(rssRichContent('<script>only active</script>',base)).toEqual({text:''});
});
it('preserves RSS CDATA and Atom HTML/XHTML using element xml bases while Atom text stays literal',()=>{
 const rss=parseFeedArticles('<rss><channel><item><title>Rss</title><link>https://public.test/article</link><description xml:base="/assets/"><![CDATA[<p>Summary <b>bold</b></p><img src="cover.png">]]></description></item></channel></rss>',feed.url,base);
 expect(rss.articles[0]).toMatchObject({content:'Summary bold',contentHtml:'<p>Summary <b>bold</b></p><img src="https://public.test/assets/cover.png">'});
 const atom=parseFeedArticles('<feed xmlns="http://www.w3.org/2005/Atom" xml:base="https://public.test/news/"><entry><title>Html</title><link href="one"/><content type="html">&lt;p&gt;HTML&lt;/p&gt;&lt;a href="next"&gt;Next&lt;/a&gt;</content></entry><entry><title>Xhtml</title><link href="two"/><content type="xhtml" xml:base="assets/"><div xmlns="http://www.w3.org/1999/xhtml"><p>XHTML</p><img src="pic.png"/></div></content></entry><entry><title>Text</title><link href="three"/><content type="text">&lt;b&gt;literal&lt;/b&gt;</content></entry></feed>',feed.url,base);
 expect(atom.articles[0].contentHtml).toContain('https://public.test/news/next');expect(atom.articles[1].contentHtml).toContain('https://public.test/news/assets/pic.png');expect(atom.articles[2].content).toBe('<b>literal</b>');expect(atom.articles[2].contentHtml).toBeUndefined();
});
it('extracts sanitized rich descriptions without starting image requests',async()=>{
 vi.mocked(fetchText).mockResolvedValue({url:base,body:'<article><h2>Title</h2><a href="article">Read</a><section><p>Public <em>description</em></p><img src="photo.png"><script>bad()</script></section></article>',status:200});
 const page=await loadRssPage({...feed,legacy:{...feed.legacy!,ruleArticles:'article',ruleTitle:'h2@text',ruleLink:'a@href',ruleDescription:'section@html'}});
 expect(page.articles[0]).toMatchObject({content:'Public description',contentHtml:'<p>Public <em>description</em></p><img src="https://public.test/final/photo.png">'});expect(fetchText).toHaveBeenCalledOnce();
});
it('combines rich and plain pages using each response address and retains the original summary',async()=>{
 vi.mocked(fetchText).mockResolvedValueOnce({url:base,body:'<main><h2>First</h2><a href="next">Link</a><img src="image.png"></main><a class="next" href="/two">Next</a>',status:200}).mockResolvedValueOnce({url:'https://public.test/final-two/page',body:'<main>Second &amp; last</main>',status:200});
 const result=await loadRssContent(feed,article);
 expect(result).toMatchObject({body:'First\nLink\n\nSecond & last',pages:2});expect(result.bodyHtml).toContain('https://public.test/final/image.png');expect(result.bodyHtml).toContain('<hr><p>Second &amp; last</p>');expect(article.content).toBe('Summary');expect(fetchText).toHaveBeenCalledTimes(2);
});
it('accepts an image-only article while rejecting content with no safe text or images',async()=>{
 vi.mocked(fetchText).mockResolvedValue({url:base,body:'<main><img src="pic.png" alt="Public image"></main>',status:200});
 expect(await loadRssContent({...feed,legacy:{...feed.legacy!,nextContentUrl:''}},article)).toEqual({body:'',bodyHtml:'<img src="https://public.test/final/pic.png" alt="Public image">',pages:1});
 vi.mocked(fetchText).mockResolvedValue({url:base,body:'<main><script>bad()</script><img src="javascript:bad()"></main>',status:200});await expect(loadRssContent(feed,article)).rejects.toThrow('未提取');
});
it('bounds the complete rich structure across pages before committing a partial result',async()=>{
 const blocks='<p>Public block</p>'.repeat(1050);
 vi.mocked(fetchText).mockResolvedValueOnce({url:base,body:'<main>'+blocks+'</main><a class="next" href="/two">Next</a>',status:200}).mockResolvedValueOnce({url:'https://public.test/two',body:'<main>'+blocks+'</main>',status:200});
 await expect(loadRssContent(feed,article)).rejects.toThrow('结构');expect(fetchText).toHaveBeenCalledTimes(2);
});
it('keeps rich snapshots, metadata and other data through actual own ZIP restore and database reopen',async()=>{
 const rich={...article,contentHtml:'<p>Summary</p>',body:'Saved body',bodyHtml:'<p>Saved <b>body</b></p><img src="https://public.test/pic.png">'};
 await storage.put('feeds',feed.id,feed);await storage.saveRssFavorite(rich);await storage.saveRssFavorite(rich,{title:'Edited',group:'Keep'});await storage.recordRssRead(rich);
 const before=await readBackupArchive(await createBackupArchive(defaultContent));await storage.removeRssFavorites('all');await storage.clearRssHistory();await storage.restore(JSON.stringify(before));
 const after=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(before).filter(k=>k!=='created'))expect(after[key],key).toEqual(before[key]);
 const db=await openDB('legado-reader');expect((await db.getAll('rssFavorites'))[0]).toMatchObject({...rich,title:'Edited',group:'Keep'});db.close();
 await storage.recordRssRead(article);expect((await storage.all<any>('rssHistory'))[0]).toMatchObject({body:rich.body,bodyHtml:rich.bodyHtml});
});
it('updates text and rich body together and removes stale markup when refreshing as plain text',async()=>{
 await storage.saveRssFavorite(article);await storage.recordRssRead(article);const before=JSON.parse(await storage.backup());
 await storage.saveRssArticleBody(article,'Rich text',undefined,'<p>Rich <b>text</b></p>');
 for(const name of ['rssFavorites','rssHistory'])expect(await storage.all(name)).toEqual(before[name].map((row:any)=>({...row,body:'Rich text',bodyHtml:'<p>Rich <b>text</b></p>'})));
 await storage.saveRssArticleBody(article,'New plain text');for(const name of ['rssFavorites','rssHistory'])expect((await storage.all<any>(name))[0]).not.toHaveProperty('bodyHtml');
});
it('preserves snapshots on cancellation, disabled history and invalid rich backup types',async()=>{
 await storage.saveRssFavorite(article);await storage.recordRssRead(article);await storage.saveRssArticleBody(article,'Old',undefined,'<p>Old</p>');const before=JSON.parse(await storage.backup());
 const controller=new AbortController();controller.abort();await expect(storage.saveRssArticleBody(article,'Late',controller.signal,'<p>Late</p>')).rejects.toMatchObject({name:'AbortError'});
 await storage.put('settings','reader',{...DEFAULT_SETTINGS,rssHistoryEnabled:false});await storage.saveRssArticleBody(article,'New',undefined,'<p>New</p>');expect(await storage.all('rssHistory')).toEqual(before.rssHistory);
 const current=JSON.parse(await storage.backup());
 for(const key of ['rssFavorites','rssHistory'])for(const extra of [{bodyHtml:3},{contentHtml:{}},{bodyHtml:'<p>Unsafe shape</p>',body:undefined},{contentHtml:'x'.repeat(RSS_RICH_LIMIT+1)}]){
  await expect(storage.restore(JSON.stringify({...current,[key]:[{...current[key][0],...extra}]}))).rejects.toThrow();expect(await storage.all(key)).toEqual(current[key]);
 }
});
