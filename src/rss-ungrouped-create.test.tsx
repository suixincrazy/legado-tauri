import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {newBook,type Feed} from './model';
import {RssGroupManager} from './RssGroupManager';
import {all,put,remove,saveFeedSettings,addUngroupedFeedGroup,restore,saveRssFavorite,recordRssRead} from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const a:Feed={id:'a',name:'Same title',url:'https://feeds.test/a',groups:['News','Keep'],order:3};
const b:Feed={id:'b',name:'Same title',url:'https://feeds.test/b',enabled:false,order:1,legacy:{sourceUrl:'https://feeds.test/b',sourceGroup:'Opaque'}};
const c:Feed={id:'c',name:'Public C',url:'https://feeds.test/c',groups:[],order:2};
const d:Feed={id:'d',name:'Public D',url:'https://feeds.test/d',groups:['news'],order:0};
const feeds=()=>all<Feed>('feeds');
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await feeds();const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();for(const f of [a,b,c,d])await put('feeds',f.id,f);});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();});

it('assigns missing and empty group lists including disabled sources, preserving all other fields',async()=>{
  const writes=vi.spyOn(IDBObjectStore.prototype,'put');
  expect(await addUngroupedFeedGroup(' New group ')).toEqual({changedIds:['b','c']});
  expect(writes.mock.calls.map(call=>call[1])).toEqual(['b','c']);expect(await feeds()).toEqual([a,{...b,groups:['New group']},{...c,groups:['New group']},d]);
});
it('joins an existing exact group and permits reserved-looking labels without changing other memberships',async()=>{
  for(const group of ['News','news','全部','未分组']){
    await put('feeds','b',b);await put('feeds','c',c);await addUngroupedFeedGroup(group);
    expect(await feeds()).toEqual([a,{...b,groups:[group]},{...c,groups:[group]},d]);
  }
});
it('rejects blank or multiline input and performs no writes when no ungrouped members remain',async()=>{
  const writes=vi.spyOn(IDBObjectStore.prototype,'put');
  for(const value of [' ','A\nB','A\rB','\nNews'])await expect(addUngroupedFeedGroup(value)).rejects.toThrow('分组名称');
  expect(writes).not.toHaveBeenCalled();expect(await feeds()).toEqual([a,b,c,d]);
  await addUngroupedFeedGroup('News');writes.mockClear();expect(await addUngroupedFeedGroup('No members')).toEqual({changedIds:[]});expect(writes).not.toHaveBeenCalled();
  expect((await feeds()).flatMap(f=>f.groups||[])).not.toContain('No members');
});
it('rereads membership and current fields, serializes writes and never revives a deleted source',async()=>{
  await saveFeedSettings('b',{groups:['Elsewhere']});await remove('feeds','c');await put('feeds','e',{...c,id:'e'});
  await Promise.all([saveFeedSettings('e',{name:'Latest',enabled:false}),addUngroupedFeedGroup('Added')]);
  expect(await feeds()).toEqual([a,{...b,groups:['Elsewhere']},d,{...c,id:'e',name:'Latest',enabled:false,groups:['Added']}]);
});
it('rolls back earlier assignments when a later write fails',async()=>{
  const original=IDBObjectStore.prototype.put;const spy=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,value:any,key?:IDBValidKey){if(this.name==='feeds'&&key==='c')throw Error('public assignment failure');return original.call(this,value,key!);});
  await expect(addUngroupedFeedGroup('Atomic')).rejects.toThrow('public assignment failure');spy.mockRestore();expect(await feeds()).toEqual([a,b,c,d]);
});
it('preserves the remaining archive and restores absent versus empty memberships from its own ZIP',async()=>{
  const article={sourceUrl:b.url,sourceName:b.name,url:'https://article.test/group-add',title:'Public article',content:'Public saved body'};
  const book=newBook('Public book','txt',[{title:'First',content:'Public text'}]);await put('books',book.id,book);await saveRssFavorite(article);await recordRssRead(article);
  const before=await readBackupArchive(await createBackupArchive(defaultContent));await addUngroupedFeedGroup('New');const after=await readBackupArchive(await createBackupArchive(defaultContent));
  for(const key of Object.keys(before).filter(k=>k!=='created'&&k!=='feeds'))expect(after[key],key).toEqual(before[key]);expect(after.feeds).toEqual([a,{...b,groups:['New']},{...c,groups:['New']},d]);
  await restore(JSON.stringify(before));const restored=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(before).filter(k=>k!=='created'))expect(restored[key],key).toEqual(before[key]);
});

async function view(refreshFailure=false){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);let update!:(rows:Feed[])=>void;const changed=vi.fn();
  function Host({initial}:{initial:Feed[]}){const [rows,setRows]=useState(initial);update=setRows;return <RssGroupManager feeds={rows} changed={async ids=>{changed(ids);if(refreshFailure)throw Error('read failed');setRows(await feeds());}} close={()=>{}}/>;}
  await act(async()=>root.render(<Host initial={await feeds()}/>));dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const element=(name:string)=>[...host.querySelectorAll<HTMLElement>('button,input')].filter(n=>n.getAttribute('aria-label')===name||n.textContent===name).at(-1)!;
  const click=async(name:string)=>act(async()=>element(name).click());const refresh=async()=>act(async()=>update(await feeds()));
  const field=async(value:string)=>act(async()=>{const node=element('新订阅分组名称');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));});
  const wait=async(check:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await feeds();});check();});return {host,element,click,refresh,field,wait,changed};
}
it('shows all ungrouped and disabled counts, requires a name and cancels without writes or lost selection',async()=>{
  const f=await view();await f.click('选择分组 News');await f.click('添加分组');expect(f.host.textContent).toContain('当前有 2 个未分组订阅源，其中 1 个已停用');expect(f.host.textContent).toContain('包括新加入的未分组源');expect((f.element('确认添加分组') as HTMLButtonElement).disabled).toBe(true);
  await f.field(' ');expect((f.element('确认添加分组') as HTMLButtonElement).disabled).toBe(true);await f.field('Added');const writes=vi.spyOn(IDBObjectStore.prototype,'put');await f.click('取消');expect(writes).not.toHaveBeenCalled();expect(await feeds()).toEqual([a,b,c,d]);expect(f.changed).not.toHaveBeenCalled();expect(f.host.textContent).toContain('已选 1 / 3 个分组');
});
it('explains an existing destination and adds members without automatically selecting a new group',async()=>{
  const f=await view();await f.click('选择分组 Keep');await f.click('添加分组');await f.field(' News ');expect(f.host.querySelector('[role="note"]')?.textContent).toContain('已有成员保持不变');await f.click('确认添加分组');await f.wait(()=>expect(f.host.textContent).toContain('已将 2 个未分组订阅源添加到「News」'));
  expect(f.changed).toHaveBeenCalledExactlyOnceWith(['b','c']);expect(await feeds()).toEqual([a,{...b,groups:['News']},{...c,groups:['News']},d]);expect(f.host.textContent).toContain('已选 1 / 3 个分组');
});
it('includes new ungrouped members at confirmation and leaves concurrently grouped sources untouched',async()=>{
  const f=await view();await f.click('添加分组');await f.field('Added');await saveFeedSettings('b',{groups:['Elsewhere']});await put('feeds','e',{...c,id:'e',name:'New member',enabled:false});await f.refresh();await f.click('确认添加分组');
  await f.wait(()=>expect(f.host.textContent).toContain('已将 2 个未分组订阅源添加到「Added」'));expect(f.changed).toHaveBeenCalledWith(['c','e']);expect(await feeds()).toEqual([a,{...b,groups:['Elsewhere']},{...c,groups:['Added']},d,{...c,id:'e',name:'New member',enabled:false,groups:['Added']}]);expect((f.element('选择分组 Added') as HTMLInputElement).checked).toBe(false);
});
it('reports a no-op if all ungrouped sources acquire groups while the dialog is open',async()=>{
  const f=await view();await f.click('添加分组');await f.field('Empty');await addUngroupedFeedGroup('Elsewhere');await f.refresh();expect(f.host.textContent).toContain('当前有 0 个未分组订阅源');const writes=vi.spyOn(IDBObjectStore.prototype,'put');await f.click('确认添加分组');
  await f.wait(()=>expect(f.host.textContent).toContain('当前没有未分组订阅源，无需修改'));expect(writes).not.toHaveBeenCalled();expect(f.element('选择分组 Empty')).toBeUndefined();
});
it('can add the first group when every source is ungrouped',async()=>{
  await remove('feeds','a');await remove('feeds','d');const f=await view();expect(f.host.textContent).toContain('没有订阅分组');await f.click('添加分组');await f.field('First');await f.click('确认添加分组');await f.wait(()=>expect(f.host.textContent).toContain('已选 0 / 1 个分组'));expect((f.element('选择分组 First') as HTMLInputElement).checked).toBe(false);
});
it('keeps the entered name on failure and permits an atomic retry',async()=>{
  const f=await view();await f.click('添加分组');await f.field('Retry');const original=IDBObjectStore.prototype.put;const spy=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,value:any,key?:IDBValidKey){if(this.name==='feeds'&&key==='c')throw Error('public assignment failure');return original.call(this,value,key!);});
  await f.click('确认添加分组');await f.wait(()=>expect(f.host.textContent).toContain('public assignment failure'));expect(await feeds()).toEqual([a,b,c,d]);expect((f.element('新订阅分组名称') as HTMLInputElement).value).toBe('Retry');expect(f.changed).not.toHaveBeenCalled();spy.mockRestore();await f.click('确认添加分组');await f.wait(()=>expect(f.host.textContent).toContain('已将 2 个未分组订阅源添加到「Retry」'));
});
it('guards repeated confirmation and reports a committed assignment even if list refresh fails',async()=>{
  const f=await view(true);await f.click('添加分组');await f.field('Once');const button=f.element('确认添加分组');await act(async()=>{button.click();button.click();});await f.wait(()=>expect(f.host.textContent).toContain('操作已保存，列表刷新失败'));expect(f.changed).toHaveBeenCalledExactlyOnceWith(['b','c']);expect(f.element('确认添加分组')).toBeUndefined();expect(await feeds()).toEqual([a,{...b,groups:['Once']},{...c,groups:['Once']},d]);
});
