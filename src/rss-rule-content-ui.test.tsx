import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {RssArticleViews} from './RssFavorites';
import type {Feed} from './model';
import type {FeedArticle} from './rss-favorites';
import {loadRssContent} from './rss-rule-content';
import * as storage from './storage';

vi.mock('./rss-rule-content',()=>({loadRssContent:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const feed:Feed={id:'a',name:'Public',url:'https://rss.test/list',legacy:{sourceUrl:'https://rss.test/list',ruleContent:'main@html'}};
const article:FeedArticle={sourceUrl:feed.url,sourceName:feed.name,url:'https://rss.test/one',title:'First',content:'Summary',pubDate:'2026-12-03'};
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();vi.mocked(loadRssContent).mockReset();});
afterEach(async()=>{await dispose?.();dispose=undefined;});
async function view(initial:FeedArticle|null=article,list=false,feeds=[feed]){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);let change!:(a:FeedArticle|null)=>void;
  function Host(){const [current,setCurrent]=useState(initial);change=setCurrent;return <RssArticleViews article={current} list={list} feeds={feeds} open={setCurrent} closeList={()=>{}} notify={()=>{}}/>;}
  await act(async()=>root.render(<Host/>));dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const wait=async(check:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await storage.all('rssFavorites');});check();});
  const button=(text:string)=>[...host.querySelectorAll<HTMLButtonElement>('button')].find(n=>n.getAttribute('aria-label')===text||n.textContent===text)!;
  const click=(text:string)=>act(async()=>button(text).click());
  const select=(a:FeedArticle|null)=>act(async()=>change(a));
  return {host,wait,button,click,select};
}
function pending(){let finish!:(r:{body:string;pages:number})=>void;vi.mocked(loadRssContent).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));return (body='Late body')=>finish({body,pages:1});}
it('loads body while keeping date and original link, then saves full text on favorite creation',async()=>{
  await storage.recordRssRead(article);vi.mocked(loadRssContent).mockResolvedValue({body:'Full text\nNext paragraph',pages:2});const f=await view();
  await f.wait(()=>expect(f.host.querySelector('.rss-content')?.textContent).toContain('Full text'));
  expect(f.host.textContent).toContain('2026-12-03');expect(f.host.querySelector('.rss-article a')?.getAttribute('href')).toBe(article.url);
  await f.wait(()=>expect(f.button('收藏文章').disabled).toBe(false));await f.click('收藏文章');await f.wait(()=>expect(f.host.querySelector('.favorite-form')).not.toBeNull());
  expect((await storage.all('rssFavorites'))[0]).toMatchObject({...article,body:'Full text\nNext paragraph'});expect((await storage.all('rssHistory'))[0]).toMatchObject({...article,body:'Full text\nNext paragraph'});
});
it('stops immediately, ignores late completion and retries without changing the summary',async()=>{
  const finish=pending(),f=await view();await f.wait(()=>expect(loadRssContent).toHaveBeenCalledOnce());const signal=vi.mocked(loadRssContent).mock.calls[0][2]!;
  await f.click('停止加载正文');expect(signal.aborted).toBe(true);await act(async()=>finish());expect(f.host.querySelector('.rss-content')?.textContent).toBe('Summary');expect(f.host.textContent).toContain('正文加载已停止');
  vi.mocked(loadRssContent).mockResolvedValueOnce({body:'Retry body',pages:1});await f.click('加载正文');await f.wait(()=>expect(f.host.textContent).toContain('Retry body'));
});
it.each(['close','switch','unmount'])('cancels on %s and never stores the late result',async mode=>{
  await storage.saveRssFavorite(article);await storage.recordRssRead(article);const before=JSON.parse(await storage.backup()),finish=pending(),f=await view();
  await f.wait(()=>expect(loadRssContent).toHaveBeenCalledOnce());const signal=vi.mocked(loadRssContent).mock.calls[0][2]!;
  if(mode==='unmount'){await dispose!();dispose=undefined;}
  else if(mode==='close')await f.select(null);
  else await f.select({...article,url:'https://rss.test/two',title:'Second',body:'Second saved body'});
  expect(signal.aborted).toBe(true);await act(async()=>finish());expect((await storage.all('rssFavorites'))).toEqual(before.rssFavorites);expect((await storage.all('rssHistory'))).toEqual(before.rssHistory);
  expect(f.host.textContent).not.toContain('Late body');
});
it('keeps an offline saved body without auto-fetch and preserves it after refresh failure',async()=>{
  vi.mocked(loadRssContent).mockRejectedValueOnce(new Error('HTTP 503'));const f=await view({...article,body:'Saved full body'});
  expect(loadRssContent).not.toHaveBeenCalled();expect(f.host.textContent).toContain('Saved full body');await f.click('重新获取正文');await f.wait(()=>expect(f.host.textContent).toContain('HTTP 503'));
  expect(f.host.textContent).toContain('Saved full body');vi.mocked(loadRssContent).mockResolvedValueOnce({body:'Updated body',pages:1});await f.click('重试正文');await f.wait(()=>expect(f.host.textContent).toContain('Updated body'));
});
it('reopens a favorite updated in the same list without another network request',async()=>{
  await storage.saveRssFavorite(article);vi.mocked(loadRssContent).mockResolvedValueOnce({body:'Favorite offline body',pages:1});const f=await view(null,true);
  await f.wait(()=>expect(f.button('FirstPublic')).toBeTruthy());await f.click('FirstPublic');await f.wait(()=>expect(f.host.textContent).toContain('Favorite offline body'));
  await f.select(null);await f.click('FirstPublic');expect(f.host.textContent).toContain('Favorite offline body');expect(loadRssContent).toHaveBeenCalledOnce();
});
it('reads a saved body after the source has been removed and leaves standard summary-only articles unchanged',async()=>{
  const f=await view({...article,body:'Detached saved body'},false,[]);expect(f.host.textContent).toContain('Detached saved body');expect(loadRssContent).not.toHaveBeenCalled();
  await f.select({...article,url:'https://rss.test/standard'});expect(f.host.querySelector('.rss-content')?.textContent).toBe('Summary');expect(f.button('加载正文')).toBeUndefined();
});
