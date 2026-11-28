import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {Feed} from './model';
import {newBook} from './model';
import {RssBatchManager} from './RssBatchManager';
import {applyFeedBatch,all,put,remove,saveFeedSettings,backup,restore,saveRssFavorite,recordRssRead} from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const a:Feed={id:'a',name:'Same title',url:'https://feeds.test/a',groups:['News','Keep'],legacy:{sourceUrl:'https://feeds.test/a',sourceGroup:'Imported',enabled:true}};
const b:Feed={id:'b',name:'Same title',url:'https://feeds.test/b',groups:['Newsletter'],enabled:false};
const c:Feed={id:'c',name:'Public C',url:'https://feeds.test/c'};
const feeds=()=>all<Feed>('feeds');
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await feeds();const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();for(const f of [a,b,c])await put('feeds',f.id,f);});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();});

it('deduplicates IDs and applies enabled state only to requested matching sources',async()=>{
  expect(await applyFeedBatch(['a','a','b','missing'],'enabled',{type:'disable'})).toEqual({changedIds:['a'],unchanged:0,skipped:2});
  expect(await feeds()).toEqual([{...a,enabled:false},b,c]);
  expect(await applyFeedBatch(['a','b'],'all',{type:'disable'})).toEqual({changedIds:[],unchanged:2,skipped:0});
  expect(await applyFeedBatch(['a'],'all',{type:'enable'})).toMatchObject({changedIds:['a']});
  expect((await feeds())[0].legacy).toEqual(a.legacy);
  expect(await applyFeedBatch(['c'],'all',{type:'enable'})).toMatchObject({changedIds:[],unchanged:1});
  expect((await feeds())[2]).not.toHaveProperty('enabled');
});
it('adds and removes exact group names while keeping order and the other groups',async()=>{
  expect(await applyFeedBatch(['a','b'],'all',{type:'addGroup',group:' News '})).toEqual({changedIds:['b'],unchanged:1,skipped:0});
  await applyFeedBatch(['a','b'],'group:News',{type:'removeGroup',group:'News'});
  expect(await feeds()).toEqual([{...a,groups:['Keep']},b,c]);
  expect(await applyFeedBatch(['c'],'ungrouped',{type:'removeGroup',group:'未分组'})).toMatchObject({unchanged:1});
  expect((await feeds())[2]).not.toHaveProperty('groups');
});
it('rereads current fields and preserves overlapping edits and additions',async()=>{
  await Promise.all([saveFeedSettings(a.id,{name:'Latest'}),applyFeedBatch(['a'],'all',{type:'addGroup',group:'First'}),applyFeedBatch(['a'],'all',{type:'addGroup',group:'Second'})]);
  expect((await feeds())[0]).toEqual({...a,name:'Latest',groups:['News','Keep','First','Second']});
});
it('skips deleted and out-of-scope records without reviving or affecting newly added sources',async()=>{
  await remove('feeds','a');await saveFeedSettings('b',{enabled:true});await put('feeds','d',{...c,id:'d',enabled:false});
  expect(await applyFeedBatch(['a','b'],'disabled',{type:'enable'})).toEqual({changedIds:[],unchanged:0,skipped:2});
  expect((await feeds()).map(f=>[f.id,f.enabled])).toEqual([['b',true],['c',undefined],['d',false]]);
});
it('rejects blank and multiline group actions before writing',async()=>{
  for(const group of [' ','A\nB','A\rB'])await expect(applyFeedBatch(['a','b'],'all',{type:'addGroup',group})).rejects.toThrow('分组名称');
  expect(await feeds()).toEqual([a,b,c]);
});
it('rolls the entire batch back when saving a later source fails',async()=>{
  const original=IDBObjectStore.prototype.put;
  const spy=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,value:any,key?:IDBValidKey){
    if(this.name==='feeds'&&key==='b')throw new DOMException('public failure','DataCloneError');
    return original.call(this,value,key!);
  });
  await expect(applyFeedBatch(['a','b'],'all',{type:'addGroup',group:'Atomic'})).rejects.toThrow('public failure');
  spy.mockRestore();expect(await feeds()).toEqual([a,b,c]);
});
it('restores native batch choices and keeps saved article snapshots and library data unchanged',async()=>{
  const snap={sourceUrl:a.url,sourceName:a.name,url:'https://article.test/one',title:'Public article',content:'Public saved body'};
  const book=newBook('Public book','txt',[{title:'Chapter',content:'Original body'}]);await put('books',book.id,book);await saveRssFavorite(snap);await recordRssRead(snap);
  const before=JSON.parse(await backup());await applyFeedBatch(['a','b'],'all',{type:'addGroup',group:'Together'});await applyFeedBatch(['a'],'all',{type:'disable'});
  const saved=await readBackupArchive(await createBackupArchive(defaultContent));
  for(const key of ['books','sources','records','rssFavorites','rssHistory','settings','managerPreferences'])expect(saved[key]).toEqual(before[key]);
  await applyFeedBatch(['a','b'],'all',{type:'removeGroup',group:'Together'});await applyFeedBatch(['a'],'all',{type:'enable'});
  await restore(JSON.stringify(saved));expect(await feeds()).toEqual(saved.feeds);expect(saved.feeds[2]).toEqual(c);
});

async function view(refreshFailure=false){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);let update!:(r:Feed[])=>void;const onChanged=vi.fn();
  function Host({initial}:{initial:Feed[]}){
    const [rows,setRows]=useState(initial);update=setRows;
    return <RssBatchManager feeds={rows} changed={async ids=>{onChanged(ids);if(refreshFailure)throw Error('read failed');setRows(await feeds());}} close={()=>{}}/>;
  }
  await act(async()=>root.render(<Host initial={await feeds()}/>));
  dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const wait=async(test:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await feeds();});test();});
  const element=(name:string)=>[...host.querySelectorAll<HTMLElement>('button,input,select')].filter(n=>n.getAttribute('aria-label')===name||n.textContent===name).at(-1)!;
  const click=async(name:string)=>act(async()=>element(name).click());
  const field=async(name:string,value:string)=>act(async()=>{
    const node=element(name) as HTMLInputElement|HTMLSelectElement;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node),'value')!.set!.call(node,value);node.dispatchEvent(new Event(node instanceof HTMLSelectElement?'change':'input',{bubbles:true}));
  });
  const refresh=async()=>act(async()=>update(await feeds()));
  const choice=(f:Feed)=>'选择 '+f.name+' '+f.url;
  return {host,wait,element,click,field,refresh,choice,onChanged};
}
it('selects and inverts only the visible list and resets selection on scope changes',async()=>{
  const f=await view();await f.field('管理筛选范围','disabled');await f.click('全选当前列表');expect(f.host.textContent).toContain('已选 1 / 1');
  expect((f.element(f.choice(b)) as HTMLInputElement).checked).toBe(true);await f.click('反选');expect(f.host.textContent).toContain('已选 0 / 1');
  await f.click('全选当前列表');await f.field('管理筛选范围','all');expect(f.host.textContent).toContain('已选 0 / 3');
  await f.click('全选当前列表');await f.click(f.choice(a));expect(f.host.textContent).toContain('已选 2 / 3');await f.click('清除选择');expect(f.host.textContent).toContain('已选 0 / 3');
});
it('cancels without writing, then enables only the checked same-title source and clears selection',async()=>{
  const f=await view();await f.click(f.choice(b));await f.click('批量启用');await f.click('取消');expect(await feeds()).toEqual([a,b,c]);expect(f.host.textContent).toContain('已选 1 / 3');
  await f.click('批量启用');await f.click('确认批量启用');await f.wait(()=>expect(f.host.textContent).toContain('已更新 1 项'));
  expect(await feeds()).toEqual([a,{...b,enabled:true},c]);expect(f.onChanged).toHaveBeenCalledWith(['b']);expect(f.host.textContent).toContain('已选 0 / 3');
});
it('adds one group and confirms removal without substring matches or duplicate membership',async()=>{
  const f=await view();await f.click(f.choice(a));await f.click(f.choice(b));await f.click('添加分组');await f.field('要添加的分组','News');await f.click('确认添加分组');
  await f.wait(()=>expect(f.host.textContent).toContain('已更新 1 项，未变 1 项'));await f.click(f.choice(a));await f.click(f.choice(b));await f.click('移除分组');await f.field('要移除的分组','News');await f.click('取消');
  expect((await feeds())[0].groups).toContain('News');await f.click('移除分组');await f.field('要移除的分组','News');await f.click('确认移除分组');
  await f.wait(()=>expect(f.host.textContent).toContain('已更新 2 项'));expect(await feeds()).toEqual([{...a,groups:['Keep']},b,c]);
});
it('prunes stale selections, captures confirmation IDs and reports missing selected records',async()=>{
  const f=await view();await f.click(f.choice(a));await remove('feeds','a');await f.refresh();expect(f.host.textContent).toContain('已选 0 / 2');
  await f.click('全选当前列表');await f.click('批量停用');await remove('feeds','b');await put('feeds','d',{...c,id:'d',name:'New after confirmation'});await f.refresh();
  await f.click('确认批量停用');await f.wait(()=>expect(f.host.textContent).toContain('已更新 1 项，未变 0 项，跳过 1 项'));
  expect(await feeds()).toEqual([{...c,enabled:false},{...c,id:'d',name:'New after confirmation'}]);
});
it('reports a committed change when refreshing the parent list fails without offering a repeated confirmation',async()=>{
  const f=await view(true);await f.click(f.choice(a));await f.click('批量停用');await f.click('确认批量停用');
  await f.wait(()=>expect(f.host.textContent).toContain('操作已保存，列表刷新失败'));expect((await feeds())[0].enabled).toBe(false);expect(f.element('确认批量停用')).toBeUndefined();
});
