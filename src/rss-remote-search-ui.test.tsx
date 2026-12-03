import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import App from './App';
import {RssRemoteSearch} from './RssRemoteSearch';
import {DEFAULT_SETTINGS,type Feed} from './model';
import * as storage from './storage';
import {loadRssPage,type RssListPage} from './rss-rule-list';
import {loadRssContent} from './rss-rule-content';
vi.mock('./rss-rule-list',async original=>({...await original<typeof import('./rss-rule-list')>(),loadRssPage:vi.fn()}));
vi.mock('./rss-rule-content',()=>({loadRssContent:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const a:Feed={id:'a',name:'Public A',url:'https://rss.test/a',legacy:{sourceUrl:'https://rss.test/a',searchUrl:'/search?q={{key}}',sortUrl:'News::/news&&Books::/books',ruleContent:'main@html'}};
const b:Feed={id:'b',name:'Public B',url:'https://rss.test/b',legacy:{sourceUrl:'https://rss.test/b',searchUrl:'/search?q={{key}}'}};
const first:RssListPage={sourceName:a.name,articles:[{sourceUrl:a.url,sourceName:a.name,url:'https://rss.test/one',title:'Article one',content:'Summary',pubDate:'2026-12-03'}],next:{url:'https://rss.test/2',page:2,visited:[a.url],search:{sourceUrl:a.url,key:'Books',template:'/search?q={{key}}'}},notice:''};
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const n of db.objectStoreNames)await db.clear(n);db.close();vi.mocked(loadRssPage).mockReset();vi.mocked(loadRssContent).mockReset();});
afterEach(async()=>{await dispose?.();dispose=undefined;});
async function view(app=false,feeds=[a,b]){
 for(const feed of feeds)await storage.put('feeds',feed.id,feed);await storage.put('settings','reader',{...DEFAULT_SETTINGS,startPage:'subscriptions',welcomeShowTime:0,themeMode:'light'});
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host),open=vi.fn(),close=vi.fn();
 const render=async(rows=feeds)=>act(async()=>root.render(app?<App/>:<RssRemoteSearch feeds={rows} initialSourceUrl={a.url} close={close} open={open} paused={false} bodyUpdate={null}/>));await render();
 dispose=async()=>{await act(async()=>root.unmount());host.remove();};
 const wait=async(fn:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await storage.all('feeds');});fn();});
 if(app)await wait(()=>expect(host.querySelector('[aria-label="订阅分组"]')).not.toBeNull());
 const button=(text:string)=>[...host.querySelectorAll<HTMLButtonElement>('button')].find(n=>n.textContent===text||n.getAttribute('aria-label')===text)!;
 const click=async(text:string)=>act(async()=>button(text).click());
 const input=async(value:string)=>act(async()=>{const n=host.querySelector<HTMLInputElement>('[aria-label="文章关键词"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(n,value);n.dispatchEvent(new Event('input',{bubbles:true}));});
 const select=async(label:string,value:string)=>act(async()=>{const n=host.querySelector<HTMLSelectElement>(`[aria-label="${label}"]`)!;n.value=value;n.dispatchEvent(new Event('change',{bubbles:true}));});
 const titles=()=>[...host.querySelectorAll('.rss-remote-search .article-row h3')].map(n=>n.textContent);
 return {host,click,button,input,select,titles,wait,render,open,close};
}
function pending(){let finish!:(p:RssListPage)=>void;vi.mocked(loadRssPage).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));return (p=first)=>finish(p);}
it('does not search on typing, validates blank input and submits trimmed query only',async()=>{
 const f=await view();await f.input(' \n ');await f.click('搜索文章');expect(f.host.textContent).toContain('请输入文章关键词');expect(loadRssPage).not.toHaveBeenCalled();
 await f.input('  中文 & books  ');expect(loadRssPage).not.toHaveBeenCalled();vi.mocked(loadRssPage).mockResolvedValueOnce({...first,next:null});await f.click('搜索文章');expect(vi.mocked(loadRssPage).mock.calls[0].slice(3)).toEqual([undefined,'中文 & books']);expect(f.host.textContent).toContain('「中文 & books」');
});
it('keeps the submitted query and cursor on next-page failure and retry despite input edits',async()=>{
 vi.mocked(loadRssPage).mockResolvedValueOnce(first).mockRejectedValueOnce(new Error('HTTP 503')).mockResolvedValueOnce({...first,articles:[{...first.articles[0],title:'Two',url:'https://rss.test/two'}],next:null});
 const f=await view();await f.input('Books');await f.click('搜索文章');await f.input('Unsubmitted');await f.click('加载搜索下一页');expect(f.titles()).toEqual(['Article one']);expect(f.host.textContent).toContain('503');
 await f.click('重试下一页');expect(f.titles()).toEqual(['Article one','Two']);expect(vi.mocked(loadRssPage).mock.calls.slice(1).map(v=>[v[1],v[4]])).toEqual([[first.next,'Books'],[first.next,'Books']]);
});
it('stops a pending query, ignores its late response and retries the submitted key',async()=>{
 const finish=pending(),f=await view();await f.input('Books');await f.click('搜索文章');const signal=vi.mocked(loadRssPage).mock.calls[0][2]!;await f.click('停止搜索');expect(signal.aborted).toBe(true);await f.input('Edited');await act(async()=>finish());expect(f.titles()).toEqual([]);
 vi.mocked(loadRssPage).mockResolvedValueOnce({...first,next:null});await f.click('重试搜索');expect(vi.mocked(loadRssPage).mock.calls[1][4]).toBe('Books');
});
it('new submitted query cancels the old request and only renders its own result',async()=>{
 const finish=pending();vi.mocked(loadRssPage).mockResolvedValueOnce({...first,articles:[{...first.articles[0],title:'New query'}],next:null});const f=await view();await f.input('Old');await f.click('搜索文章');const signal=vi.mocked(loadRssPage).mock.calls[0][2]!;
 await f.input('New');await f.click('搜索文章');expect(signal.aborted).toBe(true);await act(async()=>finish());expect(f.titles()).toEqual(['New query']);
});
it('switching source cancels, clears old results and waits for explicit search',async()=>{
 const finish=pending(),f=await view();await f.input('Books');await f.click('搜索文章');const signal=vi.mocked(loadRssPage).mock.calls[0][2]!;await f.select('搜索来源',b.url);expect(signal.aborted).toBe(true);await act(async()=>finish());expect(f.titles()).toEqual([]);expect(loadRssPage).toHaveBeenCalledOnce();
 vi.mocked(loadRssPage).mockResolvedValueOnce({...first,next:null});await f.click('搜索文章');expect(vi.mocked(loadRssPage).mock.calls[1][0]).toEqual(b);
});
it('clear cancels current work, removes retry and query, and focuses the input',async()=>{
 const finish=pending(),f=await view();await f.input('Books');await f.click('搜索文章');const signal=vi.mocked(loadRssPage).mock.calls[0][2]!;await f.click('清除');expect(signal.aborted).toBe(true);await act(async()=>finish());expect(f.titles()).toEqual([]);expect(f.button('重试搜索')).toBeUndefined();expect((document.activeElement as HTMLInputElement).value).toBe('');
});
it.each(['close','unmount'])('cancels when search is left by %s',async mode=>{
 pending();const f=await view();await f.input('Books');await f.click('搜索文章');const signal=vi.mocked(loadRssPage).mock.calls[0][2]!;
 if(mode==='close'){await f.click('关闭');expect(f.close).toHaveBeenCalledOnce();}else{await dispose!();dispose=undefined;}expect(signal.aborted).toBe(true);
});
it('reports empty results and stops offering next pages',async()=>{
 vi.mocked(loadRssPage).mockResolvedValueOnce({...first,articles:[],next:null});const f=await view();await f.input('Absent');await f.click('搜索文章');expect(f.host.textContent).toContain('没有找到文章');expect(f.button('加载搜索下一页')).toBeUndefined();
});
it('removes stale results and cancels if the selected source is disabled',async()=>{
 pending();const f=await view();await f.input('Books');await f.click('搜索文章');const signal=vi.mocked(loadRssPage).mock.calls[0][2]!;await f.render([{...a,enabled:false},b]);expect(signal.aborted).toBe(true);expect(f.host.querySelector<HTMLSelectElement>('[aria-label="搜索来源"]')?.value).toBe(b.url);expect(f.titles()).toEqual([]);
});
it('keeps browsing categories and loaded articles when search closes',async()=>{
 vi.mocked(loadRssPage).mockResolvedValueOnce({...first,next:null}).mockResolvedValueOnce({...first,articles:[{...first.articles[0],title:'Books browse'}],next:null}).mockResolvedValueOnce({...first,articles:[{...first.articles[0],title:'Search result'}],next:null});
 const f=await view(true);await act(async()=>[...f.host.querySelectorAll<HTMLButtonElement>('.source-row button')].find(n=>n.querySelector('strong')?.textContent===a.name)!.click());await f.select('文章分类','https://rss.test/books');await f.click('搜索订阅文章 '+a.name);await f.input('Books');await f.click('搜索文章');expect(f.titles()).toEqual(['Search result']);await f.click('关闭');
 expect(f.host.querySelector<HTMLSelectElement>('[aria-label="文章分类"]')?.value).toBe('https://rss.test/books');expect(f.host.querySelector('.rss-page .article-row h3')?.textContent).toBe('Books browse');expect(loadRssPage).toHaveBeenCalledTimes(3);
});
it('retains loaded search body through article/history return and avoids duplicate history identity',async()=>{
 vi.mocked(loadRssPage).mockResolvedValueOnce({...first,next:null});vi.mocked(loadRssContent).mockResolvedValueOnce({body:'Saved search body',pages:1});const f=await view(true);await f.click('搜索订阅文章 '+a.name);await f.input('Books');await f.click('搜索文章');
 await act(async()=>(f.host.querySelector('.rss-remote-search .article-row') as HTMLElement).click());await f.wait(()=>expect(f.host.querySelector('.rss-content')?.textContent).toContain('Saved search body'));
 await f.click('本来源历史');await f.wait(()=>expect(f.host.querySelector('.rss-history')).not.toBeNull());expect([...f.host.querySelectorAll('[role="dialog"]')].at(-1)?.querySelector('.rss-history')).not.toBeNull();
 await act(async()=>f.host.querySelector('.rss-history')!.closest('.modal')!.querySelector<HTMLButtonElement>('[aria-label="关闭"]')!.click());await f.wait(()=>expect(f.host.querySelector('.rss-content')?.textContent).toContain('Saved search body'));
 await act(async()=>f.host.querySelector('.rss-article')!.closest('.modal')!.querySelector<HTMLButtonElement>('[aria-label="关闭"]')!.click());await act(async()=>(f.host.querySelector('.rss-remote-search .article-row') as HTMLElement).click());expect(loadRssContent).toHaveBeenCalledOnce();expect(await storage.all('rssHistory')).toHaveLength(1);
});
it('shows search actions only for sources with a string search URL',async()=>{
 const f=await view(true,[a,{...b,legacy:{sourceUrl:b.url,searchUrl:4}},{id:'plain',name:'Plain',url:'https://rss.test/plain'}]);expect(f.button('搜索订阅文章 '+a.name)).toBeDefined();expect(f.button('搜索订阅文章 '+b.name)).toBeUndefined();expect(f.button('搜索订阅文章 Plain')).toBeUndefined();
});
