import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {RssArticleViews} from './RssFavorites';
import {RssRichContent} from './RssRichContent';
import {loadRssContent} from './rss-rule-content';
import {fetchText} from './network';
import type {FeedArticle} from './rss-favorites';
import type {Feed} from './model';
import * as storage from './storage';

vi.mock('./rss-rule-content',()=>({loadRssContent:vi.fn()}));
vi.mock('./network',()=>({fetchText:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const feed:Feed={id:'rich',name:'Public',url:'https://public.test/feed',legacy:{sourceUrl:'https://public.test/feed',ruleContent:'main@html'}};
const article:FeedArticle={sourceUrl:feed.url,sourceName:feed.name,url:'https://public.test/one',title:'Public article',content:'Summary'};
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();vi.mocked(loadRssContent).mockReset();vi.mocked(fetchText).mockReset();});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.unstubAllGlobals();vi.restoreAllMocks();});
async function mount(element:React.ReactNode){const host=document.createElement('div');document.body.append(host);const root=createRoot(host);await act(async()=>root.render(element));dispose=async()=>{await act(async()=>root.unmount());host.remove();};return {host,root};}
async function view(initial=article,list=false){
 let select!:(v:FeedArticle|null)=>void;
 function Host(){const [current,setCurrent]=useState<FeedArticle|null>(list?null:initial);select=setCurrent;return <RssArticleViews list={list} article={current} feeds={[feed]} open={setCurrent} closeList={()=>{}} notify={()=>{}}/>;}
 const {host}=await mount(<Host/>),button=(label:string)=>[...host.querySelectorAll<HTMLButtonElement>('button')].find(n=>n.textContent===label||n.getAttribute('aria-label')===label)!;
 const wait=async(check:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await storage.all('rssFavorites');});check();});
 return {host,button,wait,click:async(label:string)=>act(async()=>button(label).click()),select:async(v:FeedArticle|null)=>act(async()=>select(v))};
}

it('renders a hostile saved snapshot as semantic elements without direct network URLs or active content',async()=>{
 let finish!:(v:any)=>void;vi.mocked(fetchText).mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 const {host}=await mount(<RssRichContent base={article.url} text="Fallback" html={'<p>Public <b>bold</b></p><img src="/pic" alt="Public image" onerror="bad()"><a href="/link" ping="/track">Link</a><iframe src="/frame"></iframe><script>bad()</script><form>Hidden<input></form>'}/>);
 expect(host.querySelector('b')?.textContent).toBe('bold');expect(host.querySelector('a')?.getAttribute('href')).toBe('https://public.test/link');expect(host.querySelector('a')?.getAttribute('rel')).toBe('noopener noreferrer');expect(host.querySelector('a')?.getAttribute('target')).toBe('_blank');
 expect(host.querySelector('iframe,script,form,input,img')).toBeNull();expect(host.innerHTML).not.toContain('onerror');expect(fetchText).toHaveBeenCalledExactlyOnceWith({url:'https://public.test/pic',responseHex:true,cookieJar:false},expect.any(AbortSignal));
 const signal=vi.mocked(fetchText).mock.calls[0][1]!;await dispose!();dispose=undefined;expect(signal.aborted).toBe(true);await act(async()=>finish({body:'ab',status:200,headers:{'content-type':'image/png'}}));
});
it('loads nearby inline images as blobs and releases them when leaving the article',async()=>{
 const create=vi.fn(()=> 'blob:public-image'),revoke=vi.fn();vi.stubGlobal('URL',class extends URL{static createObjectURL=create;static revokeObjectURL=revoke;});
 vi.mocked(fetchText).mockResolvedValue({url:'https://public.test/pic',body:'89504e470d0a1a0a',status:200,headers:{'content-type':'image/png'}});
 const {host}=await mount(<RssRichContent base={article.url} text="Body" html='<p>Body</p><img src="/pic" alt="Picture"/>'/>);
 await vi.waitFor(async()=>{await act(async()=>{});expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:public-image');});expect(host.querySelector('img')?.alt).toBe('Picture');await dispose!();dispose=undefined;expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:public-image');
});
it('keeps body text and links readable when an inline image fails',async()=>{
 vi.mocked(fetchText).mockRejectedValue(new Error('404'));
 const {host}=await mount(<RssRichContent base={article.url} text="Body" html='<p>Body</p><img src="/missing" alt="Public image"><a href="/link">Link</a>'/>);
 await vi.waitFor(async()=>{await act(async()=>{});expect(host.textContent).toContain('图片不可用');});expect(host.textContent).toContain('Body');expect(host.querySelector('a')?.href).toBe('https://public.test/link');
});
it('keeps plain bodies as text and falls back to the saved text for rejected rich structure',async()=>{
 const {host,root}=await mount(<RssRichContent base={article.url} text={'Literal <b>text</b>\nNext'} />);expect(host.querySelector('b')).toBeNull();expect(host.textContent).toContain('<b>text</b>');
 await act(async()=>root.render(<RssRichContent base={article.url} text="Saved fallback" html={'<div>'.repeat(50)+'Bad'+'</div>'.repeat(50)}/>));expect(host.textContent).toBe('Saved fallback');
});
it('updates favorite and history rich bodies, reopens without fetching, and clears markup on plain refresh',async()=>{
 await storage.saveRssFavorite(article);await storage.recordRssRead(article);vi.mocked(loadRssContent).mockResolvedValueOnce({body:'Full body',bodyHtml:'<p>Full <strong>body</strong></p>',pages:1});const f=await view(article,true);
 await f.wait(()=>expect(f.button('Public articlePublic')).toBeTruthy());await f.click('Public articlePublic');await f.wait(()=>expect(f.host.querySelector('.rss-content strong')?.textContent).toBe('body'));
 for(const name of ['rssFavorites','rssHistory'])expect((await storage.all<any>(name))[0]).toMatchObject({body:'Full body',bodyHtml:'<p>Full <strong>body</strong></p>'});
 await f.select(null);await f.click('Public articlePublic');expect(f.host.querySelector('.rss-content strong')?.textContent).toBe('body');expect(loadRssContent).toHaveBeenCalledOnce();
 vi.mocked(loadRssContent).mockResolvedValueOnce({body:'New plain',pages:1});await f.click('重新获取正文');await f.wait(()=>expect(f.host.querySelector('.rss-content')?.textContent).toBe('New plain'));expect(f.host.querySelector('.rss-content strong')).toBeNull();
 await f.select(null);await f.click('Public articlePublic');expect(f.host.querySelector('.rss-content')?.textContent).toBe('New plain');expect(loadRssContent).toHaveBeenCalledTimes(2);
});
it('does not replace saved rich content after cancellation or refresh errors',async()=>{
 const saved={...article,body:'Saved body',bodyHtml:'<p>Saved <em>body</em></p>'};await storage.saveRssFavorite(saved);await storage.recordRssRead(saved);const before=JSON.parse(await storage.backup()),f=await view(saved);
 let finish!:(v:any)=>void;vi.mocked(loadRssContent).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));await f.click('重新获取正文');await f.click('停止加载正文');await act(async()=>finish({body:'Late',bodyHtml:'<p>Late</p>',pages:1}));expect(f.host.querySelector('.rss-content em')?.textContent).toBe('body');
 vi.mocked(loadRssContent).mockRejectedValueOnce(Error('HTTP 503'));await f.click('重新获取正文');await f.wait(()=>expect(f.host.textContent).toContain('503'));for(const name of ['rssFavorites','rssHistory'])expect(await storage.all(name)).toEqual(before[name]);expect(f.host.querySelector('.rss-content em')?.textContent).toBe('body');
});
