import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {Feed} from './model';
import * as storage from './storage';
import {rssArticleStyle,rssImageUrl,type RssArticleStyle} from './rss-presentation';
import {rssSourceDraft} from './rss-source-editor';
import {RssSourceEditor} from './RssSourceEditor';
import {RssArticleList} from './RssArticleList';
import {loadRssPage} from './rss-rule-list';
import {parseFeedArticles,type FeedArticle} from './rss-favorites';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {feedExport,validateFeedDocument} from './rss-transfer';
import {fetchText} from './network';
import {loadRssImage} from './rss-image';

vi.mock('./network',()=>({fetchText:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const feed:Feed={id:'public',name:'Public source',url:'https://feed.test/list',legacy:{sourceUrl:'https://feed.test/list',articleStyle:3,extension:{preserved:1},ruleArticles:'article',ruleTitle:'h2@text',ruleLink:'a@href',ruleImage:'img@src'}};
const article:FeedArticle={sourceUrl:feed.url,sourceName:feed.name,url:'https://feed.test/one',title:'Public article',content:'Public summary',image:'https://images.test/picture.png'};
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const n of db.objectStoreNames)await db.clear(n);db.close();await storage.put('feeds',feed.id,feed);vi.mocked(fetchText).mockReset();});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();vi.unstubAllGlobals();});
const current=()=>storage.get<Feed>('feeds',feed.id);
async function mount(element:React.ReactNode){const host=document.createElement('div');document.body.append(host);const root=createRoot(host);await act(async()=>root.render(element));dispose=async()=>{await act(async()=>root.unmount());host.remove();};return {host,root};}

it('uses the imported layout until the user chooses an independent source setting',async()=>{
 expect(rssArticleStyle(feed)).toBe(3);expect(rssArticleStyle({...feed,articleStyle:0})).toBe(0);expect(rssArticleStyle({...feed,legacy:{sourceUrl:feed.url,articleStyle:'3'}})).toBe(0);
 const saved=(await storage.saveFeedSource(feed,{...rssSourceDraft(feed),articleStyle:0})).feed;expect(saved).toEqual({...feed,articleStyle:0});expect(fetchText).not.toHaveBeenCalled();
});
it.each([0,1,2,3,4] as RssArticleStyle[])('persists layout %s without changing rules, identity, sessions or snapshots',async style=>{
 await storage.saveRssFavorite(article);await storage.recordRssRead(article);await storage.put('sourceState','public-session',{value:'keep'});
 const before=JSON.parse(await storage.backup());const saved=(await storage.saveFeedSource(feed,{...rssSourceDraft(feed),articleStyle:style})).feed;
 expect(rssArticleStyle(saved)).toBe(style);expect(saved.legacy).toEqual(feed.legacy);const after=JSON.parse(await storage.backup());
 for(const key of Object.keys(before).filter(k=>!['feeds','created'].includes(k)))expect(after[key],key).toEqual(before[key]);
 expect(fetchText).not.toHaveBeenCalled();
});
it('creates a source with a selected layout and merges an unrelated concurrent name edit',async()=>{
 const draft={...rssSourceDraft(),name:'New source',url:'https://new.test/rss',articleStyle:4 as const};expect((await storage.saveFeedSource(null,draft)).feed.articleStyle).toBe(4);
 await storage.put('feeds',feed.id,{...feed,name:'Current name'});expect((await storage.saveFeedSource(feed,{...rssSourceDraft(feed),articleStyle:1})).feed).toMatchObject({name:'Current name',articleStyle:1});
});
it('rejects a conflicting layout write and does not revive a deleted source',async()=>{
 await storage.put('feeds',feed.id,{...feed,articleStyle:2});await expect(storage.saveFeedSource(feed,{...rssSourceDraft(feed),articleStyle:1})).rejects.toThrow('其他位置');expect((await current())?.articleStyle).toBe(2);
 await storage.remove('feeds',feed.id);await expect(storage.saveFeedSource(feed,{...rssSourceDraft(feed),articleStyle:1})).rejects.toThrow('移除');
});
it('rejects malformed layout imports, backups and edits without mutating data',async()=>{
 const backup=JSON.parse(await storage.backup());
 for(const value of [-1,5,1.5,'2',null]){
  expect(()=>validateFeedDocument({format:'legado-feeds',version:1,feeds:[{...feed,articleStyle:value}]})).toThrow('布局');
  await expect(storage.restore(JSON.stringify({...backup,feeds:[{...feed,articleStyle:value}]}))).rejects.toThrow('布局');
  await expect(storage.saveFeedSource(feed,{...rssSourceDraft(feed),articleStyle:value as any})).rejects.toThrow('布局');
 }
 expect(await current()).toEqual(feed);
});
it('restores the complete source layout and article image snapshots from its own ZIP and source file',async()=>{
 await storage.saveFeedSource(feed,{...rssSourceDraft(feed),articleStyle:4});await storage.saveRssFavorite(article);await storage.recordRssRead(article);
 const saved=await readBackupArchive(await createBackupArchive(defaultContent)),file=JSON.parse(feedExport(saved.feeds).text!);
 expect(saved.rssFavorites?.[0].image).toBe(article.image);expect(saved.rssHistory?.[0].image).toBe(article.image);
 await storage.remove('feeds',feed.id);await storage.importFeedDocument(file);expect((await current())?.articleStyle).toBe(4);
 await storage.restore(JSON.stringify(saved));const result=await readBackupArchive(await createBackupArchive(defaultContent));
 for(const key of Object.keys(saved).filter(k=>k!=='created'))expect(result[key],key).toEqual(saved[key]);
});
it('resolves image rules against the final response and keeps unsafe image addresses out of articles',async()=>{
 vi.mocked(fetchText).mockResolvedValue({url:'https://redirect.test/items/',status:200,body:'<article><h2>First</h2><a href="/one">Read</a><img src="../picture.png"></article><article><h2>Unsafe</h2><a href="/two">Read</a><img src="javascript:alert(1)"></article>'});
 const result=await loadRssPage(feed);expect(result.articles[0].image).toBe('https://redirect.test/picture.png');expect(result.articles[1]).not.toHaveProperty('image');expect(fetchText).toHaveBeenCalledTimes(1);
});
it('executes a JavaScript image field in JSON results for list and remote search',async()=>{
 vi.mocked(fetchText).mockResolvedValue({url:feed.url,status:200,body:JSON.stringify([{title:'JSON',url:'/one',picture:'/one.png'}])});
 const source={...feed,legacy:{sourceUrl:feed.url,ruleArticles:'$[*]',ruleTitle:'title',ruleLink:'url',ruleImage:'@js:result.picture',searchUrl:'/search?q={{key}}'}};
 expect((await loadRssPage(source)).articles[0].image).toBe('https://feed.test/one.png');expect((await loadRssPage(source,null,undefined,undefined,'Public')).articles[0].image).toBe('https://feed.test/one.png');
});
it('extracts RSS media thumbnails and Atom image enclosures with inherited bases',()=>{
 const rss=parseFeedArticles('<rss xmlns:media="http://search.yahoo.com/mrss/"><channel><item><title>RSS</title><link>/one</link><media:thumbnail url="../one.png"/></item></channel></rss>',feed.url,'https://cdn.test/items/rss');expect(rss.articles[0].image).toBe('https://cdn.test/one.png');
 const atom=parseFeedArticles('<feed xmlns="http://www.w3.org/2005/Atom" xml:base="/images/"><entry xml:base="2026/"><title>Atom</title><link href="/article"/><link rel="enclosure" type="image/png" href="one.png"/></entry></feed>',feed.url,'https://cdn.test/atom');expect(atom.articles[0].image).toBe('https://cdn.test/images/2026/one.png');
});
it('rejects non-HTTP images, embedded credentials and invalid image snapshot metadata',async()=>{
 for(const url of ['javascript:x','file:///a.png','data:image/png;base64,a','https://user:pass@images.test/a']){
  expect(rssImageUrl(url)).toBe('');await expect(storage.saveRssFavorite({...article,image:url})).rejects.toThrow();
 }
 const saved=JSON.parse(await storage.backup());await expect(storage.restore(JSON.stringify({...saved,rssFavorites:[{...article,image:2,group:'Default',savedAt:1}]}))).rejects.toThrow('收藏');
});
it('downloads public images without session headers or cookies and produces a bounded image blob',async()=>{
 vi.mocked(fetchText).mockResolvedValue({url:article.image!,status:200,body:'89504e470d0a1a0a',headers:{'content-type':'image/png; charset=binary'}});const signal=new AbortController().signal;
 const blob=await loadRssImage(article.image!,signal);expect(blob.type).toBe('image/png');expect(blob.size).toBe(8);expect(fetchText).toHaveBeenCalledExactlyOnceWith({url:article.image,responseHex:true,cookieJar:false},signal);
});
it('rejects image HTTP errors, wrong media and oversized or cancelled responses',async()=>{
 for(const response of [{status:403,body:'ab',headers:{'content-type':'image/png'}},{status:200,body:'ab',headers:{'content-type':'text/html'}},{status:200,body:'not-hex',headers:{'content-type':'image/png'}},{status:200,body:'ab'.repeat(4*1024*1024+1),headers:{'content-type':'image/png'}}]){
  vi.mocked(fetchText).mockResolvedValue({url:article.image!,...response});await expect(loadRssImage(article.image!,new AbortController().signal)).rejects.toThrow();
 }
 const controller=new AbortController();vi.mocked(fetchText).mockImplementation(async()=>{controller.abort();return {url:article.image!,status:200,body:'ab',headers:{'content-type':'image/png'}};});await expect(loadRssImage(article.image!,controller.signal)).rejects.toMatchObject({name:'AbortError'});
});
it('edits and cancels source presentation without executing network requests',async()=>{
 const close=vi.fn(),changed=vi.fn(async()=>{});const {host}=await mount(<RssSourceEditor feed={feed} close={close} changed={changed} notify={vi.fn()}/>);
 const select=host.querySelector<HTMLSelectElement>('[aria-label="文章布局"]')!;expect(select.value).toBe('3');await act(async()=>{select.value='4';select.dispatchEvent(new Event('change',{bubbles:true}));});
 expect(await current()).toEqual(feed);expect(fetchText).not.toHaveBeenCalled();await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='取消')!.click());expect(close).toHaveBeenCalledOnce();expect(await current()).toEqual(feed);
});
it('saves the layout selector through the real editor',async()=>{
 const close=vi.fn(),{host}=await mount(<RssSourceEditor feed={feed} close={close} changed={async()=>{}} notify={vi.fn()}/>);
 const select=host.querySelector<HTMLSelectElement>('[aria-label="文章布局"]')!;await act(async()=>{select.value='2';select.dispatchEvent(new Event('change',{bubbles:true}));});await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='保存')!.click());
 await vi.waitFor(async()=>{await act(async()=>{await current();});expect(close).toHaveBeenCalledOnce();});expect((await current())?.articleStyle).toBe(2);expect(fetchText).not.toHaveBeenCalled();
});
it('keeps article identity and order when changing all layouts',async()=>{
 const open=vi.fn(),rows=[{...article,image:undefined},{...article,image:undefined,url:'https://feed.test/two',title:'Second'}],{host,root}=await mount(<RssArticleList articles={rows} feed={feed} open={open}/>);
 for(const style of [0,1,2,3,4] as const){await act(async()=>root.render(<RssArticleList articles={rows} feed={{...feed,articleStyle:style}} open={open}/>));expect([...host.querySelectorAll('h3')].map(e=>e.textContent)).toEqual(['Public article','Second']);await act(async()=>(host.querySelector('.article-row') as HTMLButtonElement).click());expect(open).toHaveBeenLastCalledWith(rows[0]);}
});
it('cancels image downloads on unmount and ignores late results',async()=>{
 let finish!:(value:any)=>void;vi.mocked(fetchText).mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));const {host}=await mount(<RssArticleList articles={[article]} feed={feed} open={vi.fn()}/>);
 expect(fetchText).toHaveBeenCalledOnce();const signal=vi.mocked(fetchText).mock.calls[0][1]!;await dispose!();dispose=undefined;expect(signal?.aborted).toBe(true);await act(async()=>finish({url:article.image,status:200,body:'ab',headers:{'content-type':'image/png'}}));expect(host.querySelector('img')).toBeNull();
});
it('ignores already queued resize callbacks after leaving the article list',async()=>{
 const callbacks:(()=>void)[]=[];vi.stubGlobal('ResizeObserver',class{constructor(callback:()=>void){callbacks.push(callback);}observe(){}disconnect(){}});
 await mount(<RssArticleList articles={[{...article,image:undefined}]} feed={feed} open={vi.fn()}/>);expect(callbacks).toHaveLength(2);await dispose!();dispose=undefined;
 expect(()=>callbacks.forEach(callback=>callback())).not.toThrow();
});
