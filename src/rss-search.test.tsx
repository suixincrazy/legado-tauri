import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {newBook,type Feed} from './model';
import {RssBatchManager} from './RssBatchManager';
import {RssSourceManager} from './RssSourceManager';
import {inFeedScope,sortFeeds} from './rss-management';
import {all,put,remove,saveFeedSettings,selectedFeedSources,applyFeedBatch,moveFeedSources,backup,restore,saveRssFavorite,recordRssRead} from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {saveFile} from './files';
import {shareFile} from './sharing';

vi.mock('./files',()=>({saveFile:vi.fn(),pickFiles:vi.fn()}));
vi.mock('./sharing',()=>({shareFile:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const a:Feed={id:'a',name:'Same Desk',url:'https://feeds.test/alpha',groups:['News'],order:3,legacy:{sourceUrl:'https://other.test/legacy',sourceName:'Opaque only',sourceGroup:'Imported'}};
const b:Feed={id:'b',name:'Same Desk',url:'https://feeds.test/beta',groups:['Newsletter'],order:1,enabled:false};
const c:Feed={id:'c',name:'Public C',url:'https://feeds.test/gamma',groups:['News'],order:2};
const d:Feed={id:'d',name:'Public D',url:'https://feeds.test/delta',order:0};
const feeds=()=>all<Feed>('feeds');
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await feeds();const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();for(const f of [a,b,c,d])await put('feeds',f.id,f);vi.mocked(saveFile).mockResolvedValue(true);vi.mocked(shareFile).mockResolvedValue(true);});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();vi.clearAllMocks();});

it('searches native names, URLs and groups with trimmed case-insensitive literal text',()=>{
  expect([a,b,c,d].filter(f=>inFeedScope(f,'all','  DESK '))).toEqual([a,b]);
  expect([a,b,c,d].filter(f=>inFeedScope(f,'all','ALPHA'))).toEqual([a]);
  expect([a,b,c,d].filter(f=>inFeedScope(f,'all','news'))).toEqual([a,b,c]);
  expect(inFeedScope(a,'all','Opaque')).toBe(false);expect(inFeedScope(a,'all','Imported')).toBe(false);expect(inFeedScope(a,'all','other.test')).toBe(false);
  expect(inFeedScope(a,'all','.*')).toBe(false);expect(inFeedScope(a,'all','\n  ')).toBe(true);
  expect(inFeedScope({...a,name:'中文消息'},'all','消息')).toBe(true);
});
it('intersects search with exact group, enabled and ungrouped scopes without changing order',()=>{
  expect(sortFeeds([a,b,c,d]).filter(f=>inFeedScope(f,'group:News','news')).map(f=>f.id)).toEqual(['c','a']);
  expect([a,b,c,d].filter(f=>inFeedScope(f,'enabled','desk'))).toEqual([a]);expect([a,b,c,d].filter(f=>inFeedScope(f,'disabled','desk'))).toEqual([b]);
  expect([a,b,c,d].filter(f=>inFeedScope(f,'ungrouped','public'))).toEqual([d]);
});
it('rereads both latest search fields and the original selection for export without writing',async()=>{
  await saveFeedSettings('a',{name:'Changed'});await put('feeds','e',{...b,id:'e'});const writes=vi.spyOn(IDBObjectStore.prototype,'put');
  expect(await selectedFeedSources(['a','b','missing'],'all','desk')).toEqual({feeds:[b],skipped:2});expect(writes).not.toHaveBeenCalled();
});
it('skips changed search matches when applying a captured batch and does not include new matches',async()=>{
  await saveFeedSettings('a',{groups:['Elsewhere']});await put('feeds','e',{...c,id:'e'});
  expect(await applyFeedBatch(['a','c'],'all',{type:'addGroup',group:'Picked'},'news')).toEqual({changedIds:['c'],unchanged:0,skipped:1});
  expect(await feeds()).toEqual([{...a,groups:['Elsewhere']},b,{...c,groups:['News','Picked']},d,{...c,id:'e'}]);
});
it('rechecks search before a global move and keeps the visible block and other metadata intact',async()=>{
  await saveFeedSettings('a',{name:'Changed'});
  expect(await moveFeedSources(['a','b'],'all','top','desk')).toEqual({changedIds:['b'],unchanged:0,skipped:1});
  const rows=sortFeeds(await feeds());expect(rows.map(f=>f.id)).toEqual(['b','d','c','a']);expect(rows.at(-1)).toMatchObject({...a,name:'Changed',order:3});
});

async function view(manager=false){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);let update!:(rows:Feed[])=>void;const changed=vi.fn();
  function Host({initial}:{initial:Feed[]}){const [rows,setRows]=useState(initial);update=setRows;const refresh=async(ids:string[])=>{changed(ids);setRows(await feeds());};return manager?<RssSourceManager feeds={rows} changed={refresh} close={()=>{}} notify={()=>{}}/>:<RssBatchManager feeds={rows} changed={refresh} close={()=>{}}/>;}
  await act(async()=>root.render(<Host initial={await feeds()}/>));dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const element=(name:string)=>[...host.querySelectorAll<HTMLElement>('button,input,textarea,select')].filter(n=>n.getAttribute('aria-label')===name||n.textContent===name).at(-1)!;
  const click=async(name:string)=>act(async()=>element(name).click());
  const field=async(name:string,value:string)=>act(async()=>{const node=element(name) as HTMLInputElement|HTMLSelectElement;Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node),'value')!.set!.call(node,value);node.dispatchEvent(new Event(node instanceof HTMLSelectElement?'change':'input',{bubbles:true}));});
  const wait=async(check:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await feeds();});check();});
  const refresh=async()=>act(async()=>update(await feeds()));const choice=(f:Feed)=>'选择 '+f.name+' '+f.url;
  const names=()=>[...host.querySelectorAll(manager&&!host.querySelector('.rss-batch-manager')?'.rss-managed-source strong':'.rss-batch-row strong')].map(n=>n.textContent);
  return {host,element,click,field,wait,refresh,choice,names,changed};
}
it('shows management search counts and empty results, passing the query into batch management',async()=>{
  const f=await view(true);await f.field('搜索订阅源','DESK');expect(f.names()).toEqual(['Same Desk','Same Desk']);expect(f.host.textContent).toContain('当前 2 / 4 项');
  await f.click('批量管理');expect((f.element('搜索订阅源') as HTMLInputElement).value).toBe('DESK');expect(f.host.textContent).toContain('已选 0 / 2');
  await f.click('关闭');await f.field('搜索订阅源','not found');expect(f.names()).toEqual([]);expect(f.host.textContent).toContain('没有匹配的订阅源');await f.click('清除搜索');expect(f.names()).toEqual(['Public D','Same Desk','Public C','Same Desk']);
  expect(await feeds()).toEqual([a,b,c,d]);expect(f.changed).not.toHaveBeenCalled();
});
it('updates management matches after editing a source and preserves its unrelated fields',async()=>{
  const f=await view(true);await f.field('搜索订阅源','Public C');await f.click('编辑订阅 Public C');await f.field('订阅名称','Renamed');await f.click('保存');
  await f.wait(()=>expect(f.names()).toEqual([]));expect(f.host.textContent).toContain('当前 0 / 4 项');expect((await feeds())[2]).toEqual({...c,name:'Renamed'});
});
it('clears batch selection when search or filter changes and only selects current matches',async()=>{
  const f=await view();await f.click('全选当前列表');await f.field('搜索订阅源','desk');expect(f.host.textContent).toContain('已选 0 / 2');await f.click('全选当前列表');expect(f.host.textContent).toContain('已选 2 / 2');
  await f.field('管理筛选范围','disabled');expect(f.host.textContent).toContain('已选 0 / 1');expect(f.names()).toEqual(['Same Desk']);await f.click('全选当前列表');await f.click('清除搜索');expect(f.host.textContent).toContain('已选 0 / 1');
  await f.field('搜索订阅源','missing');expect(f.host.textContent).toContain('当前范围没有匹配的订阅源');expect((f.element('全选当前列表') as HTMLButtonElement).disabled).toBe(true);
});
it('expands selected intervals only across searched rows and prunes renamed matches',async()=>{
  const f=await view();await f.field('搜索订阅源','desk');await f.click(f.choice(a));await f.click(f.choice(b));await f.click('选中所选区间');expect(f.host.textContent).toContain('已选 2 / 2');
  await saveFeedSettings('a',{name:'Changed'});await f.refresh();expect(f.host.textContent).toContain('已选 1 / 1');expect((f.element(f.choice(b)) as HTMLInputElement).checked).toBe(true);expect(f.element(f.choice(c))).toBeUndefined();
});
it('captures query and IDs for confirmation then skips a source that no longer matches',async()=>{
  const f=await view();await f.field('搜索订阅源','desk');await f.click('全选当前列表');await f.click('批量启用');expect(f.host.textContent).toContain('搜索：desk。确认时跳过已不匹配的源。');await f.click('取消');expect(f.host.textContent).toContain('已选 2 / 2');expect(await feeds()).toEqual([a,b,c,d]);
  await f.click('批量启用');await saveFeedSettings('a',{name:'Changed'});await put('feeds','e',{...b,id:'e'});await f.refresh();await f.click('确认批量启用');
  await f.wait(()=>expect(f.host.textContent).toContain('已更新 1 项，未变 0 项，跳过 1 项'));expect(await feeds()).toEqual([{...a,name:'Changed'},{...b,enabled:true},c,d,{...b,id:'e'}]);
});
it('exports and shares only selected search matches, skipping renamed current data',async()=>{
  const f=await view();await f.field('搜索订阅源','desk');await f.click('全选当前列表');await saveFeedSettings('a',{name:'Changed'});await f.click('导出所选');
  await f.wait(()=>expect(saveFile).toHaveBeenCalledOnce());expect(JSON.parse(vi.mocked(saveFile).mock.calls[0][1]).feeds).toEqual([b]);expect(f.host.textContent).toContain('1 项，跳过 1 项');
  await f.click('分享选中源');await f.wait(()=>expect(shareFile).toHaveBeenCalledOnce());expect(JSON.parse(vi.mocked(shareFile).mock.calls[0][0].text).feeds).toEqual([b]);expect(f.host.textContent).toContain('已选 2 / 2');
  await saveFeedSettings('b',{name:'No match'});await f.click('导出所选');await f.wait(()=>expect(f.host.textContent).toContain('已移除或移出当前范围'));expect(saveFile).toHaveBeenCalledOnce();
});
it('does not persist search state or change protected data, and preserves a searched batch through its own ZIP',async()=>{
  const snap={sourceUrl:a.url,sourceName:a.name,url:'https://article.test/search',title:'Protected',content:'Public content'};const book=newBook('Public book','txt',[{title:'First',content:'Public text'}]);await put('books',book.id,book);await saveRssFavorite(snap);await recordRssRead(snap);
  const before=JSON.parse(await backup()),f=await view();await f.field('搜索订阅源','desk');await f.click('全选当前列表');await f.click('导出所选');await f.wait(()=>expect(saveFile).toHaveBeenCalledOnce());const searched=JSON.parse(await backup());for(const key of Object.keys(before).filter(k=>k!=='created'))expect(searched[key],key).toEqual(before[key]);
  await f.click('批量停用');await f.click('确认批量停用');await f.wait(()=>expect(f.host.textContent).toContain('已更新 1 项'));
  const saved=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(before).filter(k=>k!=='created'&&k!=='feeds'))expect(saved[key],key).toEqual(before[key]);
  await remove('feeds','a');await restore(JSON.stringify(saved));const after=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(saved).filter(k=>k!=='created'))expect(after[key],key).toEqual(saved[key]);
});
