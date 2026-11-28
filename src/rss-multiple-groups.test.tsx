import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {newBook,type Feed} from './model';
import {RssGroupManager} from './RssGroupManager';
import {all,put,remove,saveFeedSettings,removeFeedGroups,restore,saveRssFavorite,recordRssRead} from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const a:Feed={id:'a',name:'Same title',url:'https://feeds.test/a',groups:['News','Daily','Keep'],order:3,legacy:{sourceUrl:'https://feeds.test/a',sourceGroup:'Opaque'}};
const b:Feed={id:'b',name:'Same title',url:'https://feeds.test/b',groups:['Daily','News','Newsletter'],enabled:false,order:1};
const c:Feed={id:'c',name:'Public C',url:'https://feeds.test/c',groups:['Newsletter'],order:2};
const d:Feed={id:'d',name:'Public D',url:'https://feeds.test/d',order:0};
const feeds=()=>all<Feed>('feeds');
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await feeds();const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();for(const f of [a,b,c,d])await put('feeds',f.id,f);});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();});

it('deduplicates selected groups and updates each overlapping member once, including disabled sources',async()=>{
  const writes=vi.spyOn(IDBObjectStore.prototype,'put');
  expect(await removeFeedGroups(['News','Daily','News','Gone'])).toEqual({changedIds:['a','b'],removedGroups:['News','Daily'],missingGroups:['Gone']});
  expect(writes.mock.calls.map(call=>call[1])).toEqual(['a','b']);expect(await feeds()).toEqual([{...a,groups:['Keep']},{...b,groups:['Newsletter']},c,d]);
});
it('matches exact case-sensitive names, including reserved-looking names, without substring removal',async()=>{
  await saveFeedSettings('a',{groups:['全部','未分组','News','news','Newsletter']});await removeFeedGroups(['全部','未分组','News']);
  expect((await feeds())[0].groups).toEqual(['news','Newsletter']);expect((await feeds())[1].groups).toEqual(['Daily','Newsletter']);expect((await feeds())[3]).not.toHaveProperty('groups');
});
it('does not write for empty or missing groups and rejects invalid names before any change',async()=>{
  const writes=vi.spyOn(IDBObjectStore.prototype,'put');
  expect(await removeFeedGroups([])).toEqual({changedIds:[],removedGroups:[],missingGroups:[]});expect(await removeFeedGroups(['Gone','Gone'])).toEqual({changedIds:[],removedGroups:[],missingGroups:['Gone']});
  for(const group of [' ','A\nB','A\rB'])await expect(removeFeedGroups(['News',group])).rejects.toThrow('分组名称');expect(writes).not.toHaveBeenCalled();expect(await feeds()).toEqual([a,b,c,d]);
});
it('rereads current members and fields without reviving deleted sources or touching newly named groups',async()=>{
  await remove('feeds','a');await saveFeedSettings('b',{name:'Latest',groups:['Daily','Elsewhere']});await put('feeds','e',{...d,id:'e',groups:['News','Daily','New group']});
  expect(await removeFeedGroups(['News','Daily'])).toEqual({changedIds:['b','e'],removedGroups:['News','Daily'],missingGroups:[]});
  expect(await feeds()).toEqual([{...b,name:'Latest',groups:['Elsewhere']},c,d,{...d,id:'e',groups:['New group']}]);
});
it('rolls all membership changes back when a later source write fails',async()=>{
  const original=IDBObjectStore.prototype.put;const spy=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,value:any,key?:IDBValidKey){if(this.name==='feeds'&&key==='b')throw Error('public group failure');return original.call(this,value,key!);});
  await expect(removeFeedGroups(['News','Daily'])).rejects.toThrow('public group failure');spy.mockRestore();expect(await feeds()).toEqual([a,b,c,d]);
});
it('preserves every other collection and restores the original memberships from its own ZIP',async()=>{
  const article={sourceUrl:a.url,sourceName:a.name,url:'https://article.test/groups',title:'Public article',content:'Public saved body'};
  const book=newBook('Public book','txt',[{title:'First',content:'Public text'}]);await put('books',book.id,book);await saveRssFavorite(article);await recordRssRead(article);
  const before=await readBackupArchive(await createBackupArchive(defaultContent));await removeFeedGroups(['News','Daily']);const after=await readBackupArchive(await createBackupArchive(defaultContent));
  for(const key of Object.keys(before).filter(k=>k!=='created'&&k!=='feeds'))expect(after[key],key).toEqual(before[key]);expect(after.feeds).toEqual([{...a,groups:['Keep']},{...b,groups:['Newsletter']},c,d]);
  await restore(JSON.stringify(before));const restored=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(before).filter(k=>k!=='created'))expect(restored[key],key).toEqual(before[key]);
});

async function view(refreshFailure=false){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);let update!:(rows:Feed[])=>void;const changed=vi.fn();
  function Host({initial}:{initial:Feed[]}){const [rows,setRows]=useState(initial);update=setRows;return <RssGroupManager feeds={rows} changed={async ids=>{changed(ids);if(refreshFailure)throw Error('read failed');setRows(await feeds());}} close={()=>{}}/>;}
  await act(async()=>root.render(<Host initial={await feeds()}/>));dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const element=(name:string)=>[...host.querySelectorAll<HTMLElement>('button,input')].filter(n=>n.getAttribute('aria-label')===name||n.textContent===name).at(-1)!;
  const click=async(name:string)=>act(async()=>element(name).click());const refresh=async()=>act(async()=>update(await feeds()));
  const wait=async(check:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await feeds();});check();});return {host,element,click,refresh,wait,changed};
}
it('selects all existing groups, clears selection and prunes disappeared groups without selecting new ones',async()=>{
  const f=await view();expect((f.element('移除所选分组') as HTMLButtonElement).disabled).toBe(true);await f.click('全选分组');expect(f.host.textContent).toContain('已选 4 / 4 个分组');await f.click('清除选择');expect(f.host.textContent).toContain('已选 0 / 4 个分组');
  await f.click('选择分组 News');await removeFeedGroups(['News']);await saveFeedSettings('d',{groups:['New group']});await f.refresh();expect(f.host.textContent).toContain('已选 0 / 4 个分组');expect((f.element('选择分组 New group') as HTMLInputElement).checked).toBe(false);
});
it('shows unique and disabled member counts and cancels without writes or losing selection',async()=>{
  const f=await view();await f.click('选择分组 News');await f.click('选择分组 Daily');await f.click('移除所选分组');expect(f.host.textContent).toContain('共涉及 2 个订阅源');expect(f.host.textContent).toContain('其中 1 个已停用');expect(f.host.textContent).toContain('包括新加入的成员');
  const writes=vi.spyOn(IDBObjectStore.prototype,'put');await f.click('取消');expect(writes).not.toHaveBeenCalled();expect(f.host.textContent).toContain('已选 2 / 4 个分组');expect(await feeds()).toEqual([a,b,c,d]);expect(f.changed).not.toHaveBeenCalled();
});
it('captures only the chosen names and includes current new members while reporting disappeared groups',async()=>{
  const f=await view();await f.click('选择分组 News');await f.click('选择分组 Daily');await f.click('移除所选分组');await removeFeedGroups(['News']);await put('feeds','e',{...d,id:'e',groups:['Daily','New group']});await f.refresh();await f.click('确认移除所选分组');
  await f.wait(()=>expect(f.host.textContent).toContain('已移除 1 个分组，更新 3 个订阅源，跳过 1 个无成员分组'));expect(f.changed).toHaveBeenCalledWith(['a','b','e']);expect(await feeds()).toEqual([{...a,groups:['Keep']},{...b,groups:['Newsletter']},c,d,{...d,id:'e',groups:['New group']}]);expect(f.host.textContent).toContain('已选 0 / 3 个分组');
});
it('removes all memberships with an empty group list while keeping every source',async()=>{
  const f=await view();await f.click('全选分组');await f.click('移除所选分组');await f.click('确认移除所选分组');await f.wait(()=>expect(f.host.textContent).toContain('没有订阅分组'));
  expect(f.host.textContent).toContain('已移除 4 个分组，更新 3 个订阅源');expect(await feeds()).toEqual([{...a,groups:[]},{...b,groups:[]},{...c,groups:[]},d]);expect((f.element('全选分组') as HTMLButtonElement).disabled).toBe(true);
});
it('retains confirmation and selection after atomic failure and permits retry',async()=>{
  const f=await view();await f.click('选择分组 News');await f.click('选择分组 Daily');await f.click('移除所选分组');
  const original=IDBObjectStore.prototype.put;const spy=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,value:any,key?:IDBValidKey){if(this.name==='feeds'&&key==='b')throw Error('public group failure');return original.call(this,value,key!);});
  await f.click('确认移除所选分组');await f.wait(()=>expect(f.host.textContent).toContain('public group failure'));expect(await feeds()).toEqual([a,b,c,d]);expect(f.host.textContent).toContain('已选 2 / 4 个分组');expect(f.changed).not.toHaveBeenCalled();spy.mockRestore();await f.click('确认移除所选分组');await f.wait(()=>expect(f.host.textContent).toContain('已移除 2 个分组，更新 2 个订阅源'));
});
it('guards repeated confirmation and distinguishes a committed change from a failed refresh',async()=>{
  const f=await view(true);await f.click('全选分组');await f.click('移除所选分组');const button=f.element('确认移除所选分组');await act(async()=>{button.click();button.click();});await f.wait(()=>expect(f.host.textContent).toContain('操作已保存，列表刷新失败'));
  expect(f.changed).toHaveBeenCalledExactlyOnceWith(['a','b','c']);expect(f.element('确认移除所选分组')).toBeUndefined();expect(f.host.textContent).toContain('已选 0 / 4 个分组');expect((await feeds())[0].groups).toEqual([]);
});
