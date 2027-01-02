import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import App from './App';
import {DEFAULT_SETTINGS,newBook,type Feed} from './model';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';
import {feedGroups,parseFeedGroups,visibleFeeds} from './rss-management';
import {rssFeed,rssSourceSupport} from './rule-subscription-import';
import {fetchText} from './network';

vi.mock('./network',async original=>({...await original<typeof import('./network')>(),fetchText:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const a:Feed={id:'public-a',url:'https://feeds.test/a',name:'Public A'},b:Feed={id:'public-b',url:'https://feeds.test/b',name:'Public B',groups:['News']};
const snap={sourceUrl:a.url,sourceName:a.name,title:'Saved article',url:'https://article.test/one',content:'Saved public body'};
const articleXml='<rss><channel><title>Remote</title><item><title>Public online</title><link>https://article.test/one</link><description>Public online body</description></item></channel></rss>';
const feeds=()=>storage.all<Feed>('feeds');
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();vi.mocked(fetchText).mockReset();});
let unmount:(()=>Promise<void>)|undefined;
afterEach(async()=>{await unmount?.();unmount=undefined;vi.unstubAllGlobals();});
async function seed(){await storage.put('feeds',a.id,a);await storage.put('feeds',b.id,b);}
it('shows unconfigured sources without writing defaults and keeps reserved-looking groups distinct',async()=>{
  const rows=[a,b,{...a,id:'hidden',enabled:false,groups:['Only disabled']},{...b,id:'named',groups:['未分组','全部']}];
  expect(visibleFeeds(rows).map(f=>f.id)).toEqual(['named',a.id,b.id]);expect(visibleFeeds(rows,'ungrouped')).toEqual([a]);
  expect(visibleFeeds(rows,'group:未分组').map(f=>f.id)).toEqual(['named']);expect(feedGroups(visibleFeeds(rows))).not.toContain('Only disabled');
  expect(parseFeedGroups(' News \nScience\r\nNews\n \n')).toEqual(['News','Science']);expect(a).not.toHaveProperty('enabled');
});
it('leaves all other feed metadata intact across interleaved edits and toggles',async()=>{
  const legacy={sourceUrl:a.url,sourceGroup:'Imported',enabled:false,sourceName:'Original',extension:{opaque:1}};
  await storage.put('feeds',a.id,{...a,legacy,extra:'kept'});
  await Promise.all([storage.saveFeedSettings(a.id,{enabled:false}),storage.saveFeedSettings(a.id,{name:'  Local name  ',groups:['New']})]);
  expect(await feeds()).toEqual([{...a,name:'Local name',enabled:false,groups:['New'],legacy,extra:'kept'}]);
  await storage.saveFeedSettings(a.id,{enabled:true});expect(rssSourceSupport((await feeds())[0])).toBe('');
});
it('rejects empty names and never recreates a removed feed from an obsolete editor',async()=>{
  await seed();await expect(storage.saveFeedSettings(a.id,{name:' ',groups:['Other']})).rejects.toThrow('请输入订阅名称');
  expect(await feeds()).toEqual([a,b]);await storage.remove('feeds',a.id);
  await expect(storage.saveFeedSettings(a.id,{enabled:true})).rejects.toThrow('已移除');expect(await feeds()).toEqual([b]);
});
it('retains native choices through a rule refresh without copying them into the rule',()=>{
  const old={sourceUrl:a.url,sourceName:'Rule name',sourceGroup:'Rule group',enabled:true,customOrder:4};
  const feed={...a,id:a.url,enabled:false,groups:['Local'],name:'Local title',legacy:old};
  const remote={...old,sourceName:'Updated rule',lastUpdateTime:200};const kept=rssFeed(remote,feed,true);
  expect(kept).toMatchObject({name:'Local title',groups:['Local'],enabled:false,legacy:{...old,lastUpdateTime:200}});
  expect(rssFeed(remote,feed)).toEqual({...feed,name:'Updated rule',legacy:remote});
});
it('round-trips enabled state, names and groups in the own ZIP independently of snapshots and books',async()=>{
  await seed();await storage.saveRssFavorite(snap);await storage.recordRssRead(snap);
  const book=newBook('Public book','txt',[{title:'One',content:'Protected body'}]);await storage.put('books',book.id,book);
  await storage.saveFeedSettings(a.id,{name:'Edited',enabled:false,groups:['Daily','News']});
  const full=await readBackupArchive(await createBackupArchive(defaultContent));expect(full.feeds).toEqual([{...a,name:'Edited',enabled:false,groups:['Daily','News']},b]);
  await storage.remove('feeds',a.id);expect((await storage.all('rssHistory'))).toEqual(full.rssHistory);expect((await storage.all('rssFavorites'))).toEqual(full.rssFavorites);
  await storage.restore(JSON.stringify(full));expect(await feeds()).toEqual(full.feeds);expect(await storage.all('books')).toEqual(full.books);
  const excluded=await readBackupArchive(await createBackupArchive({...defaultContent,sources:false}));expect(excluded.feeds).toEqual([]);
  await storage.saveFeedSettings(a.id,{enabled:true});await storage.restore(JSON.stringify(excluded));expect((await feeds())[0].enabled).toBe(true);
});
it('rejects malformed optional native fields before any existing book or feed is overwritten',async()=>{
  await seed();const good=JSON.parse(await storage.backup());
  for(const fields of [{enabled:'false'},{groups:'News'},{groups:[1]},{groups:['']},{groups:['X','X']},{groups:['A\nB']}]){
    await expect(storage.restore(JSON.stringify({...good,feeds:[{...a,name:'should not stick'},{...b,...fields}]}))).rejects.toThrow('备份订阅');
    expect(await feeds()).toEqual([a,b]);
  }
});
async function app(){
  await seed();await storage.put('settings','reader',{...DEFAULT_SETTINGS,startPage:'subscriptions',welcomeShowTime:0,themeMode:'light',rssHistoryEnabled:false});
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  await act(async()=>root.render(<App/>));unmount=async()=>{await act(async()=>root.unmount());host.remove();};
  const wait=async(check:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await feeds();});check();});
  await wait(()=>expect(host.querySelector('[aria-label="订阅分组"]')).not.toBeNull());
  const el=(label:string)=>[...host.querySelectorAll<HTMLElement>('button,input,textarea,select')].find(n=>n.getAttribute('aria-label')===label||n.textContent===label)!;
  const click=async(label:string)=>{await act(async()=>el(label).click());};
  const manager=async()=>{await click('更多选项');await click('订阅源管理');};
  const close=async()=>{await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('[aria-label="关闭"]')].at(-1)!.click());};
  const choose=async(value:string)=>act(async()=>{const node=el('订阅分组') as HTMLSelectElement;node.value=value;node.dispatchEvent(new Event('change',{bubbles:true}));});
  const fill=async(label:string,value:string)=>act(async()=>{const node=el(label) as HTMLInputElement|HTMLTextAreaElement;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node),'value')!.set!.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));});
  const list=()=>[...host.querySelectorAll('.rss-page .source-row strong')].map(n=>n.textContent);
  return {host,wait,click,manager,close,choose,fill,list};
}
it('edits, filters, disables and re-enables the only source in a group without fetching',async()=>{
  const f=await app();await f.manager();await f.click('编辑订阅 Public A');await f.fill('订阅名称','Edited A');await f.fill('订阅源分组','Daily\nNews\nDaily');await f.click('保存');
  await f.wait(()=>expect(f.host.querySelector('[aria-label="编辑订阅 Edited A"]')).not.toBeNull());await f.close();await f.choose('group:Daily');expect(f.list()).toEqual(['Edited A']);
  await f.manager();await f.click('启用订阅 Edited A');await f.wait(()=>expect((f.host.querySelector('[aria-label="启用订阅 Edited A"]') as HTMLInputElement).checked).toBe(false));
  await f.close();expect(f.list()).toEqual([b.name]);expect((f.host.querySelector('[aria-label="订阅分组"]') as HTMLSelectElement).value).toBe('all');
  await f.manager();await f.click('启用订阅 Edited A');await f.wait(()=>expect((f.host.querySelector('[aria-label="启用订阅 Edited A"]') as HTMLInputElement).checked).toBe(true));await f.close();
  expect(f.list()).toEqual(['Edited A',b.name]);expect(fetchText).not.toHaveBeenCalled();expect((await feeds())[0].groups).toEqual(['Daily','News']);
});
it('cancels an edit and deletion and only deletes the confirmed source, retaining saved article data',async()=>{
  await storage.recordRssRead(snap);await storage.saveRssFavorite(snap);const originalHistory=await storage.all('rssHistory'),originalFavorites=await storage.all('rssFavorites');
  const f=await app();await f.manager();await f.click('编辑订阅 Public A');await f.fill('订阅名称','Discard');await f.click('取消');expect(await feeds()).toEqual([a,b]);
  await f.click('删除订阅 Public A');await f.click('保留');expect(await feeds()).toEqual([a,b]);
  await f.click('删除订阅 Public A');await f.click('确认删除');await f.wait(()=>expect(f.host.querySelector('[aria-label="编辑订阅 Public A"]')).toBeNull());
  expect(await feeds()).toEqual([b]);expect(await storage.all('rssFavorites')).toEqual(originalFavorites);expect(await storage.all('rssHistory')).toEqual(originalHistory);
});
it('ignores an earlier feed response after entering management and disabling that source',async()=>{
  const f=await app();let complete!:(value:any)=>void;vi.mocked(fetchText).mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;}));
  await act(async()=>(f.host.querySelector('.rss-page .source-row button') as HTMLButtonElement).click());
  await f.wait(()=>expect(fetchText).toHaveBeenCalledTimes(1));
  await f.manager();await f.click('启用订阅 Public A');
  await f.wait(()=>expect((f.host.querySelector('[aria-label="启用订阅 Public A"]') as HTMLInputElement).checked).toBe(false));await f.close();
  await act(async()=>complete({url:a.url,body:articleXml,status:200}));expect(f.list()).toEqual([b.name]);expect(f.host.textContent).not.toContain('Public online');
  await f.manager();await f.click('启用订阅 Public A');await f.wait(()=>expect((f.host.querySelector('[aria-label="启用订阅 Public A"]') as HTMLInputElement).checked).toBe(true));await f.close();expect(f.host.textContent).not.toContain('Public online');
  vi.mocked(fetchText).mockResolvedValueOnce({url:a.url,body:articleXml,status:200} as any);await act(async()=>(f.host.querySelector('.rss-page .source-row button') as HTMLButtonElement).click());
  await f.wait(()=>expect(f.host.textContent).toContain('Public online'));await f.choose('group:News');expect(f.host.textContent).not.toContain('Public online');
});
it('opens global group management and falls back from renamed or removed home filters',async()=>{
  const f=await app();await f.choose('group:News');expect(f.list()).toEqual([b.name]);
  await f.manager();await f.click('分组管理');await f.click('重命名分组 News');await f.fill('新订阅分组名称','Daily');await f.click('确认重命名');
  await f.wait(()=>expect(f.host.textContent).toContain('重命名分组：已更新 1 项'));await f.close();await f.close();
  expect((f.host.querySelector('[aria-label="订阅分组"]') as HTMLSelectElement).value).toBe('all');expect(f.list()).toEqual([a.name,b.name]);
  await f.choose('group:Daily');await f.manager();await f.click('分组管理');await f.click('移除分组 Daily');await f.click('确认移除分组');
  await f.wait(()=>expect(f.host.textContent).toContain('没有订阅分组'));await f.close();await f.close();
  expect((f.host.querySelector('[aria-label="订阅分组"]') as HTMLSelectElement).value).toBe('all');await f.choose('ungrouped');expect(f.list()).toEqual([a.name,b.name]);expect(fetchText).not.toHaveBeenCalled();
});
it('refreshes home and filtered order after individual and batch moves without fetching articles',async()=>{
  const f=await app();await f.manager();await f.click('置顶订阅 Public B '+b.url);
  await f.wait(()=>expect([...f.host.querySelectorAll('.rss-managed-source strong')].map(n=>n.textContent)).toEqual([b.name,a.name]));
  await f.close();expect(f.list()).toEqual([b.name,a.name]);await f.choose('group:News');expect(f.list()).toEqual([b.name]);
  await f.manager();await f.click('批量管理');await f.click('选择 Public B '+b.url);await f.click('置底所选');await f.click('确认置底所选');
  await f.wait(()=>expect(f.host.textContent).toContain('已移动 1 项'));await f.close();await f.close();expect(f.list()).toEqual([b.name]);
  await f.choose('all');expect(f.list()).toEqual([a.name,b.name]);expect(fetchText).not.toHaveBeenCalled();
});
it('switches groups during a pending request and ignores both its failure and its loading indicator',async()=>{
  const f=await app();let reject!:(reason:Error)=>void;
  vi.mocked(fetchText).mockImplementationOnce(()=>new Promise((_ok,fail)=>{reject=fail;}));
  await act(async()=>(f.host.querySelector('.rss-page .source-row button') as HTMLButtonElement).click());
  await f.wait(()=>expect(reject).toBeTypeOf('function'));await f.choose('group:News');expect(f.list()).toEqual([b.name]);expect(f.host.querySelector('.busy')).toBeNull();
  vi.mocked(fetchText).mockResolvedValueOnce({url:b.url,body:articleXml,status:200} as any);
  await act(async()=>(f.host.querySelector('.rss-page .source-row button') as HTMLButtonElement).click());
  await act(async()=>reject(new Error('obsolete request')));await f.wait(()=>expect(f.host.textContent).toContain('Public online'));expect(f.host.textContent).not.toContain('obsolete request');
});
