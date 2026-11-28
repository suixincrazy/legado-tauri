import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {newBook,type Feed} from './model';
import {RssBatchManager} from './RssBatchManager';
import {all,put,remove,saveFeedSettings,deleteFeedSources,restore,saveRssFavorite,recordRssRead} from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const a:Feed={id:'a',name:'Same Desk',url:'https://feeds.test/a',groups:['News'],order:3,legacy:{sourceUrl:'https://feeds.test/a',ruleArticles:'item'}};
const b:Feed={id:'b',name:'Same Desk',url:'https://feeds.test/b',groups:['News'],order:1,enabled:false};
const c:Feed={id:'c',name:'Public C',url:'https://feeds.test/c',groups:['Newsletter'],order:2};
const d:Feed={id:'d',name:'Public D',url:'https://feeds.test/d',order:0};
const feeds=()=>all<Feed>('feeds');
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await feeds();const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();for(const f of [a,b,c,d])await put('feeds',f.id,f);});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();});

it('handles empty selections and deduplicates IDs without changing other sources or their order',async()=>{
  const writes=vi.spyOn(IDBObjectStore.prototype,'delete');
  expect(await deleteFeedSources([],'all')).toEqual({changedIds:[],skipped:0});expect(writes).not.toHaveBeenCalled();
  expect(await deleteFeedSources(['a','a','missing'],'all')).toEqual({changedIds:['a'],skipped:1});expect(await feeds()).toEqual([b,c,d]);
});
it('intersects search with the latest enabled, exact-group and ungrouped scopes',async()=>{
  expect(await deleteFeedSources(['a','b','c'],'disabled',' DESK ')).toEqual({changedIds:['b'],skipped:2});
  expect(await deleteFeedSources(['a','c'],'group:News','news')).toEqual({changedIds:['a'],skipped:1});
  expect(await deleteFeedSources(['c','d'],'ungrouped','/D')).toEqual({changedIds:['d'],skipped:1});expect(await feeds()).toEqual([c]);
});
it('skips removed and changed matches and never includes new matching IDs',async()=>{
  await remove('feeds','a');await saveFeedSettings('b',{name:'Changed'});await put('feeds','e',{...a,id:'e'});
  expect(await deleteFeedSources(['a','b'],'group:News','desk')).toEqual({changedIds:[],skipped:2});
  expect(await feeds()).toEqual([{...b,name:'Changed'},c,d,{...a,id:'e'}]);
});
it('rolls back earlier deletions if a later delete fails',async()=>{
  const original=IDBObjectStore.prototype.delete;
  const spy=vi.spyOn(IDBObjectStore.prototype,'delete').mockImplementation(function(this:IDBObjectStore,key:IDBValidKey|IDBKeyRange){if(this.name==='feeds'&&key==='b')throw Error('public delete failure');return original.call(this,key);});
  await expect(deleteFeedSources(['a','b'],'all')).rejects.toThrow('public delete failure');spy.mockRestore();expect(await feeds()).toEqual([a,b,c,d]);
});
it('preserves saved article snapshots and the library, and restores deleted sources from its own ZIP',async()=>{
  const article={sourceUrl:a.url,sourceName:a.name,url:'https://article.test/deleted-source',title:'Public article',content:'Public saved body'};
  const book=newBook('Public book','txt',[{title:'First',content:'Public text'}]);await put('books',book.id,book);await saveRssFavorite(article);await recordRssRead(article);
  const before=await readBackupArchive(await createBackupArchive(defaultContent));await deleteFeedSources(['a','b'],'all','desk');const after=await readBackupArchive(await createBackupArchive(defaultContent));
  for(const key of Object.keys(before).filter(k=>k!=='created'&&k!=='feeds'))expect(after[key],key).toEqual(before[key]);expect(after.feeds).toEqual([c,d]);
  await restore(JSON.stringify(before));expect(await feeds()).toEqual([a,b,c,d]);
  const restored=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(before).filter(k=>k!=='created'))expect(restored[key],key).toEqual(before[key]);
  expect(await all('rssFavorites')).toEqual(before.rssFavorites);expect(await all('rssHistory')).toEqual(before.rssHistory);
});

async function view(refreshFailure=false){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);let update!:(rows:Feed[])=>void;const changed=vi.fn();
  function Host({initial}:{initial:Feed[]}){const [rows,setRows]=useState(initial);update=setRows;return <RssBatchManager feeds={rows} changed={async ids=>{changed(ids);if(refreshFailure)throw Error('read failed');setRows(await feeds());}} close={()=>{}}/>;}
  await act(async()=>root.render(<Host initial={await feeds()}/>));dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const element=(name:string)=>[...host.querySelectorAll<HTMLElement>('button,input,select')].filter(n=>n.getAttribute('aria-label')===name||n.textContent===name).at(-1)!;
  const click=async(name:string)=>act(async()=>element(name).click());
  const field=async(name:string,value:string)=>act(async()=>{const node=element(name) as HTMLInputElement|HTMLSelectElement;Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node),'value')!.set!.call(node,value);node.dispatchEvent(new Event(node instanceof HTMLSelectElement?'change':'input',{bubbles:true}));});
  const wait=async(check:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await feeds();});check();});
  const refresh=async()=>act(async()=>update(await feeds()));const choice=(f:Feed)=>'选择 '+f.name+' '+f.url;
  return {host,element,click,field,wait,refresh,choice,changed};
}
it('disables empty deletion and cancels with selection and all data retained',async()=>{
  const f=await view();expect((f.element('删除所选') as HTMLButtonElement).disabled).toBe(true);await f.field('搜索订阅源','desk');await f.click('全选当前列表');await f.click('删除所选');
  expect(f.host.textContent).toContain('选中的 2 个订阅源');expect(f.host.textContent).toContain('文章收藏和阅读历史会保留');expect(f.host.textContent).toContain('搜索：desk');
  const writes=vi.spyOn(IDBObjectStore.prototype,'delete');await f.click('取消');expect(writes).not.toHaveBeenCalled();expect(f.host.textContent).toContain('已选 2 / 2');expect(await feeds()).toEqual([a,b,c,d]);expect(f.changed).not.toHaveBeenCalled();
});
it('deletes only the filtered same-title selection and clears it after committing',async()=>{
  const f=await view();await f.field('搜索订阅源','desk');await f.field('管理筛选范围','disabled');await f.click('全选当前列表');await f.click('删除所选');expect(f.host.textContent).toContain('筛选范围：已停用');
  await f.click('确认删除所选');await f.wait(()=>expect(f.host.textContent).toContain('已删除 1 项，跳过 0 项'));expect(await feeds()).toEqual([a,c,d]);expect(f.changed).toHaveBeenCalledExactlyOnceWith(['b']);expect(f.host.textContent).toContain('已选 0 / 0');
});
it('captures confirmation IDs and scope while rechecking renamed, regrouped and new records',async()=>{
  const f=await view();await f.field('搜索订阅源','desk');await f.field('管理筛选范围','group:News');await f.click('全选当前列表');await f.click('删除所选');
  await saveFeedSettings('a',{groups:['Elsewhere']});await put('feeds','e',{...a,id:'e'});await f.refresh();await f.click('确认删除所选');
  await f.wait(()=>expect(f.host.textContent).toContain('已删除 1 项，跳过 1 项'));expect(await feeds()).toEqual([{...a,groups:['Elsewhere']},c,d,{...a,id:'e'}]);expect(f.changed).toHaveBeenCalledWith(['b']);
});
it('keeps a failed atomic confirmation available without clearing selection, then permits retry',async()=>{
  const f=await view();await f.field('搜索订阅源','desk');await f.click('全选当前列表');await f.click('删除所选');
  const original=IDBObjectStore.prototype.delete;const spy=vi.spyOn(IDBObjectStore.prototype,'delete').mockImplementation(function(this:IDBObjectStore,key:IDBValidKey|IDBKeyRange){if(this.name==='feeds'&&key==='a')throw Error('public delete failure');return original.call(this,key);});
  await f.click('确认删除所选');await f.wait(()=>expect(f.host.textContent).toContain('public delete failure'));expect(await feeds()).toEqual([a,b,c,d]);expect(f.host.textContent).toContain('已选 2 / 2');expect(f.changed).not.toHaveBeenCalled();spy.mockRestore();
  await f.click('确认删除所选');await f.wait(()=>expect(f.host.textContent).toContain('已删除 2 项，跳过 0 项'));expect(await feeds()).toEqual([c,d]);
});
it('guards repeated confirmation and reports committed deletion when parent refresh fails',async()=>{
  const f=await view(true);await f.click(f.choice(a));await f.click('删除所选');const button=f.element('确认删除所选');await act(async()=>{button.click();button.click();});
  await f.wait(()=>expect(f.host.textContent).toContain('操作已保存，列表刷新失败'));expect(f.changed).toHaveBeenCalledExactlyOnceWith(['a']);expect(f.element('确认删除所选')).toBeUndefined();expect(await feeds()).toEqual([b,c,d]);
});
