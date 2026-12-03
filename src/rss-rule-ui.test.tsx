import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import App from './App';
import {DEFAULT_SETTINGS,type Feed} from './model';
import * as storage from './storage';
import {loadRssPage,RSS_ARTICLE_LIMIT,type RssListPage} from './rss-rule-list';
import {loadRssContent} from './rss-rule-content';
import {loadRssCategories} from './rss-categories';

vi.mock('./rss-rule-list',async original=>({...await original<typeof import('./rss-rule-list')>(),loadRssPage:vi.fn()}));
vi.mock('./rss-rule-content',()=>({loadRssContent:vi.fn()}));
vi.mock('./rss-categories',async original=>{const actual=await original<typeof import('./rss-categories')>();return {...actual,loadRssCategories:vi.fn(actual.loadRssCategories)};});
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const a:Feed={id:'a',name:'Public A',url:'https://rss.test/a'},b:Feed={id:'b',name:'Public B',url:'https://rss.test/b',groups:['News']};
const first={sourceName:a.name,articles:[{sourceUrl:a.url,sourceName:a.name,url:'https://rss.test/one',title:'Article one',content:'Public summary',pubDate:'2026-12-03'}],next:{url:'https://rss.test/2',page:2,visited:[a.url]},notice:''};
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();vi.mocked(loadRssPage).mockReset();vi.mocked(loadRssContent).mockReset();vi.mocked(loadRssCategories).mockClear();});
afterEach(async()=>{await dispose?.();dispose=undefined;});
async function view(initialFeeds=[a,b]){
  for(const feed of initialFeeds)await storage.put('feeds',feed.id,feed);
  await storage.put('settings','reader',{...DEFAULT_SETTINGS,startPage:'subscriptions',welcomeShowTime:0,themeMode:'light'});
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);await act(async()=>root.render(<App/>));
  dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const wait=async(check:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await storage.all('feeds');});check();});
  await wait(()=>expect(host.querySelector('[aria-label="订阅分组"]')).not.toBeNull());
  const button=(text:string)=>[...host.querySelectorAll<HTMLButtonElement>('button')].find(n=>n.getAttribute('aria-label')===text||n.textContent===text)!;
  const click=async(text:string)=>act(async()=>button(text).click());
  const source=async(name:string)=>act(async()=>[...host.querySelectorAll<HTMLButtonElement>('.source-row button')].find(n=>n.querySelector('strong')?.textContent===name)!.click());
  const titles=()=>[...host.querySelectorAll('.article-row h3')].map(n=>n.textContent);
  return {host,button,click,source,titles,wait};
}
function pending(){let complete!:(page:RssListPage)=>void;vi.mocked(loadRssPage).mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;}));return (page=first)=>complete(page);}
it('appends a page without duplicates, keeps existing rows after failure and retries the same cursor',async()=>{
  vi.mocked(loadRssPage).mockResolvedValueOnce(first).mockRejectedValueOnce(new Error('HTTP 503')).mockResolvedValueOnce({...first,articles:[first.articles[0],{...first.articles[0],url:'https://rss.test/two',title:'Article two'}],next:null});
  const f=await view();await f.source(a.name);expect(f.titles()).toEqual(['Article one']);expect(f.host.textContent).toContain('2026-12-03');
  await f.click('加载下一页');expect(f.titles()).toEqual(['Article one']);expect(f.host.textContent).toContain('HTTP 503');
  await f.click('重新加载下一页');expect(f.titles()).toEqual(['Article one','Article two']);expect(f.button('加载下一页')).toBeUndefined();
  expect(vi.mocked(loadRssPage).mock.calls.slice(1).map(c=>c[1])).toEqual([first.next,first.next]);
});
it('stops a pending page immediately and rejects its late result before retrying',async()=>{
  vi.mocked(loadRssPage).mockResolvedValueOnce(first);const finish=pending();const f=await view();await f.source(a.name);await f.click('加载下一页');
  const signal=vi.mocked(loadRssPage).mock.calls[1][2]!;await f.click('停止加载');expect(signal.aborted).toBe(true);expect(f.host.textContent).toContain('加载已停止');
  await act(async()=>finish({...first,articles:[{...first.articles[0],title:'Stale'}]}));expect(f.titles()).toEqual(['Article one']);
  vi.mocked(loadRssPage).mockResolvedValueOnce({...first,articles:[],next:null});await f.click('重新加载下一页');expect(f.titles()).toEqual(['Article one']);
});
it('switches sources during a request and never inserts the old source response',async()=>{
  const finish=pending();vi.mocked(loadRssPage).mockResolvedValueOnce({...first,sourceName:b.name,articles:[{...first.articles[0],sourceUrl:b.url,sourceName:b.name,title:'B article'}],next:null});
  const f=await view();await f.source(a.name);const signal=vi.mocked(loadRssPage).mock.calls[0][2]!;await f.source(b.name);expect(signal.aborted).toBe(true);
  await act(async()=>finish());expect(f.titles()).toEqual(['B article']);
});
it.each(['group','management','tab','unmount'])('cancels on %s and ignores late results',async mode=>{
  const finish=pending();const f=await view();await f.source(a.name);const signal=vi.mocked(loadRssPage).mock.calls[0][2]!;
  if(mode==='group')await act(async()=>{const select=f.host.querySelector('select')!;select.value='group:News';select.dispatchEvent(new Event('change',{bubbles:true}));});
  else if(mode==='management'){await f.click('更多选项');await f.click('订阅源管理');}
  else if(mode==='tab')await f.click('我的');
  else{await dispose!();dispose=undefined;}
  expect(signal.aborted).toBe(true);await act(async()=>finish());expect(f.titles()).toEqual([]);
});
it('stops offering next pages at the total article cap',async()=>{
  vi.mocked(loadRssPage).mockResolvedValueOnce({...first,articles:Array.from({length:RSS_ARTICLE_LIMIT},(_,n)=>({...first.articles[0],url:'https://rss.test/'+n}))});
  const f=await view();await f.source(a.name);expect(f.titles()).toHaveLength(1000);expect(f.host.textContent).toContain('已达到 1000 篇文章上限');expect(f.button('加载下一页')).toBeUndefined();
});
it('opens an empty summary with date and original link and records the same snapshot',async()=>{
  vi.mocked(loadRssPage).mockResolvedValueOnce({...first,articles:[{...first.articles[0],content:''}],next:null});
  const f=await view();await f.source(a.name);expect(f.host.textContent).toContain('暂无摘要');await act(async()=>(f.host.querySelector('.article-row') as HTMLElement).click());
  await f.wait(()=>expect(f.host.querySelector('.rss-article')).not.toBeNull());expect(f.host.querySelector('.rss-article')?.textContent).toContain('2026-12-03');
  expect(f.host.querySelector('.rss-article a')?.getAttribute('href')).toBe(first.articles[0].url);expect((await storage.all<any>('rssHistory'))[0]).toMatchObject({...first.articles[0],content:''});
});
it('keeps loaded content when returning through source history and reopening the current list',async()=>{
  vi.mocked(loadRssPage).mockResolvedValueOnce({...first,next:null});vi.mocked(loadRssContent).mockResolvedValueOnce({body:'Complete article body',pages:2});
  const f=await view([{...a,legacy:{sourceUrl:a.url,ruleContent:'main@html'}},b]);await f.source(a.name);
  await act(async()=>(f.host.querySelector('.article-row') as HTMLElement).click());await f.wait(()=>expect(f.host.querySelector('.rss-content')?.textContent).toContain('Complete article body'));
  await f.click('本来源历史');await f.wait(()=>expect(f.host.querySelector('.rss-history')).not.toBeNull());
  await act(async()=>f.host.querySelector<HTMLButtonElement>('.rss-history')!.closest('.modal')!.querySelector<HTMLButtonElement>('[aria-label="关闭"]')!.click());
  await f.wait(()=>expect(f.host.querySelector('.rss-content')?.textContent).toContain('Complete article body'));expect(loadRssContent).toHaveBeenCalledOnce();
  await act(async()=>f.host.querySelector('.rss-article')!.closest('.modal')!.querySelector<HTMLButtonElement>('[aria-label="关闭"]')!.click());
  await act(async()=>(f.host.querySelector('.article-row') as HTMLElement).click());expect(f.host.querySelector('.rss-content')?.textContent).toContain('Complete article body');expect(loadRssContent).toHaveBeenCalledOnce();
  expect((await storage.all<any>('rssHistory'))[0]).toMatchObject({...first.articles[0],body:'Complete article body'});
});
const categorized={...a,legacy:{sourceUrl:a.url,sortUrl:'Same::/news&&Same::/books'}};
async function category(host:HTMLElement,url:string){await act(async()=>{const select=host.querySelector<HTMLSelectElement>('[aria-label="文章分类"]')!;select.value=url;select.dispatchEvent(new Event('change',{bubbles:true}));});}
it('selects categories with duplicate names, stable source identity and a fresh page cursor',async()=>{
  vi.mocked(loadRssPage).mockResolvedValueOnce(first).mockResolvedValueOnce({...first,articles:[{...first.articles[0],title:'Books'}],next:null});
  const f=await view([categorized]);await f.source(a.name);
  expect([...f.host.querySelectorAll('[aria-label="文章分类"] option')].map(n=>n.textContent)).toEqual(['Same（1）','Same（2）']);
  expect(vi.mocked(loadRssPage).mock.calls[0][3]).toBe('https://rss.test/news');
  await category(f.host,'https://rss.test/books');expect(f.titles()).toEqual(['Books']);
  expect(vi.mocked(loadRssPage).mock.calls[1].slice(0,2)).toEqual([categorized,null]);expect(vi.mocked(loadRssPage).mock.calls[1][3]).toBe('https://rss.test/books');
});
it('cancels a slow category page and never mixes its late result with the newly selected category',async()=>{
  const finish=pending();vi.mocked(loadRssPage).mockResolvedValueOnce({...first,articles:[{...first.articles[0],title:'Current books'}],next:null});
  const f=await view([categorized]);await f.source(a.name);const signal=vi.mocked(loadRssPage).mock.calls[0][2]!;
  await category(f.host,'https://rss.test/books');expect(signal.aborted).toBe(true);await act(async()=>finish());expect(f.titles()).toEqual(['Current books']);
});
it('stops and retries the exact category without refetching or switching its generated options',async()=>{
  vi.mocked(loadRssPage).mockResolvedValueOnce(first);const finish=pending();const f=await view([categorized]);await f.source(a.name);await category(f.host,'https://rss.test/books');
  const signal=vi.mocked(loadRssPage).mock.calls[1][2]!;await f.click('停止加载');expect(signal.aborted).toBe(true);await act(async()=>finish());expect(f.titles()).toEqual([]);
  vi.mocked(loadRssPage).mockResolvedValueOnce({...first,next:null});await f.click('重新加载');expect(vi.mocked(loadRssPage).mock.calls[2][3]).toBe('https://rss.test/books');expect(loadRssCategories).toHaveBeenCalledOnce();
});
it('retries failed category pages and retains a selection when refreshing category definitions',async()=>{
  vi.mocked(loadRssPage).mockResolvedValueOnce(first).mockRejectedValueOnce(new Error('Category HTTP 503')).mockResolvedValue(first);
  const f=await view([categorized]);await f.source(a.name);await category(f.host,'https://rss.test/books');expect(f.host.textContent).toContain('Category HTTP 503');
  await f.click('重新加载');expect(vi.mocked(loadRssPage).mock.calls[2][3]).toBe('https://rss.test/books');await f.click('刷新分类');
  expect(loadRssCategories).toHaveBeenCalledTimes(2);expect(vi.mocked(loadRssPage).mock.calls[3][3]).toBe('https://rss.test/books');expect(f.titles()).toEqual(['Article one']);
});
it('falls back to the first category when a refreshed category list removes the selected URL',async()=>{
  vi.mocked(loadRssPage).mockResolvedValue(first);const f=await view([categorized]);await f.source(a.name);await category(f.host,'https://rss.test/books');
  vi.mocked(loadRssCategories).mockResolvedValueOnce([{name:'Updated',url:'https://rss.test/updated'}]);await f.click('刷新分类');
  expect(vi.mocked(loadRssPage).mock.calls.at(-1)?.[3]).toBe('https://rss.test/updated');expect(f.host.querySelector<HTMLSelectElement>('[aria-label="文章分类"]')?.value).toBe('https://rss.test/updated');
});
it('cancels pending category generation on source switch and ignores its late categories',async()=>{
  let finish!:(rows:any)=>void;vi.mocked(loadRssCategories).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));vi.mocked(loadRssPage).mockResolvedValueOnce({...first,sourceName:b.name,articles:[{...first.articles[0],sourceUrl:b.url,title:'B article'}],next:null});
  const f=await view([categorized,b]);await f.source(a.name);const signal=vi.mocked(loadRssCategories).mock.calls[0][1]!;await f.source(b.name);expect(signal.aborted).toBe(true);
  await act(async()=>finish([{name:'Late',url:'https://rss.test/late'}]));expect(f.titles()).toEqual(['B article']);expect(f.host.querySelector('[aria-label="文章分类"]')).toBeNull();expect(loadRssPage).toHaveBeenCalledOnce();
});
it('retries category generation errors before requesting articles and resets categories on group changes',async()=>{
  vi.mocked(loadRssCategories).mockRejectedValueOnce(new Error('Category script HTTP 503'));vi.mocked(loadRssPage).mockResolvedValueOnce(first);
  const f=await view([categorized,b]);await f.source(a.name);expect(f.host.textContent).toContain('Category script HTTP 503');expect(loadRssPage).not.toHaveBeenCalled();
  await f.click('重新加载');expect(f.titles()).toEqual(['Article one']);expect(f.host.querySelector('[aria-label="文章分类"]')).not.toBeNull();
  await act(async()=>{const select=f.host.querySelector<HTMLSelectElement>('[aria-label="订阅分组"]')!;select.value='group:News';select.dispatchEvent(new Event('change',{bubbles:true}));});expect(f.host.querySelector('[aria-label="文章分类"]')).toBeNull();expect(f.titles()).toEqual([]);
});
