import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {Feed} from './model';
import {newBook} from './model';
import {RssGroupManager} from './RssGroupManager';
import {all,put,remove,saveFeedSettings,changeFeedGroup,backup,restore,saveRssFavorite,recordRssRead} from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const a:Feed={id:'a',name:'Public A',url:'https://feeds.test/a',groups:['News','Keep','Daily'],legacy:{sourceUrl:'https://feeds.test/a',sourceName:'Rule title',sourceGroup:'Remote',extension:{opaque:3}}};
const b:Feed={id:'b',name:'Public B',url:'https://feeds.test/b',groups:['News','Newsletter'],enabled:false};
const c:Feed={id:'c',name:'Public C',url:'https://feeds.test/c',groups:['Newsletter']};
const d:Feed={id:'d',name:'Public D',url:'https://feeds.test/d'};
const feeds=()=>all<Feed>('feeds');
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await feeds();const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();for(const f of [a,b,c,d])await put('feeds',f.id,f);});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();});

it('renames all exact members including disabled sources and merges an existing group without duplicates',async()=>{
  expect(await changeFeedGroup('News',' Daily ')).toEqual({changedIds:['a','b'],unchanged:0});
  expect(await feeds()).toEqual([{...a,groups:['Keep','Daily']},{...b,groups:['Newsletter','Daily']},c,d]);
});
it('removes exact membership without deleting sources or writing defaults to unrelated sources',async()=>{
  expect(await changeFeedGroup('News',null)).toEqual({changedIds:['a','b'],unchanged:0});
  expect(await feeds()).toEqual([{...a,groups:['Keep','Daily']},{...b,groups:['Newsletter']},c,d]);
  await changeFeedGroup('Newsletter',null);expect((await feeds())[2]).toEqual({...c,groups:[]});expect((await feeds())[3]).toEqual(d);
});
it('treats reserved-looking labels as real groups and keeps case-sensitive names separate',async()=>{
  await saveFeedSettings('a',{groups:['未分组','全部','News','news']});await changeFeedGroup('未分组','全部');await changeFeedGroup('News','Renamed');
  expect((await feeds())[0].groups).toEqual(['全部','news','Renamed']);expect((await feeds())[3]).not.toHaveProperty('groups');
});
it('reports unchanged and missing groups without performing writes',async()=>{
  const spy=vi.spyOn(IDBObjectStore.prototype,'put');
  expect(await changeFeedGroup('News',' News ')).toEqual({changedIds:[],unchanged:2});
  expect(await changeFeedGroup('Gone',null)).toEqual({changedIds:[],unchanged:0});expect(spy).not.toHaveBeenCalled();expect(await feeds()).toEqual([a,b,c,d]);
});
it('rejects blank and multiline names before changing any source',async()=>{
  for(const [old,value] of [['News',' '],['News','A\nB'],['News','A\rB'],[' ','Valid'],['A\nB',null]] as const)await expect(changeFeedGroup(old,value)).rejects.toThrow('分组名称');
  expect(await feeds()).toEqual([a,b,c,d]);
});
it('serializes overlapping writes and uses current members without reviving deleted sources',async()=>{
  await remove('feeds','a');await put('feeds','e',{...d,id:'e',groups:['News']});
  await Promise.all([saveFeedSettings('b',{name:'Latest',enabled:true}),changeFeedGroup('News','Merged')]);
  expect(await feeds()).toEqual([{...b,name:'Latest',enabled:true,groups:['Newsletter','Merged']},c,d,{...d,id:'e',groups:['Merged']}]);
});
it('rolls back all group changes if a later write fails',async()=>{
  const original=IDBObjectStore.prototype.put;
  const spy=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,value:any,key?:IDBValidKey){
    if(this.name==='feeds'&&key==='b')throw new DOMException('public failure','DataCloneError');
    return original.call(this,value,key!);
  });
  await expect(changeFeedGroup('News','Atomic')).rejects.toThrow('public failure');spy.mockRestore();expect(await feeds()).toEqual([a,b,c,d]);
});
it('round-trips global groups in the own archive while preserving the full remaining payload',async()=>{
  const snap={sourceUrl:a.url,sourceName:a.name,url:'https://article.test/one',title:'Public article',content:'Public saved body'};
  const book=newBook('Public book','txt',[{title:'Chapter',content:'Protected body'}]);await put('books',book.id,book);await saveRssFavorite(snap);await recordRssRead(snap);
  const before=JSON.parse(await backup());await changeFeedGroup('News','Daily');await changeFeedGroup('Keep',null);
  const saved=await readBackupArchive(await createBackupArchive(defaultContent));
  for(const key of Object.keys(before).filter(key=>!['created','feeds'].includes(key)))expect(saved[key],key).toEqual(before[key]);
  await changeFeedGroup('Daily',null);await restore(JSON.stringify(saved));
  const after=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(saved).filter(key=>key!=='created'))expect(after[key],key).toEqual(saved[key]);
});

async function view(refreshFailure=false){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);let update!:(r:Feed[])=>void;const onChanged=vi.fn();
  function Host({initial}:{initial:Feed[]}){
    const [rows,setRows]=useState(initial);update=setRows;
    return <RssGroupManager feeds={rows} changed={async ids=>{onChanged(ids);if(refreshFailure)throw Error('read failed');setRows(await feeds());}} close={()=>{}}/>;
  }
  await act(async()=>root.render(<Host initial={await feeds()}/>));
  dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const wait=async(test:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await feeds();});test();});
  const element=(name:string)=>[...host.querySelectorAll<HTMLElement>('button,input')].filter(n=>n.getAttribute('aria-label')===name||n.textContent===name).at(-1)!;
  const click=async(name:string)=>act(async()=>element(name).click());
  const field=async(value:string)=>act(async()=>{
    const node=element('新订阅分组名称') as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));
  });
  const refresh=async()=>act(async()=>update(await feeds()));
  return {host,wait,element,click,field,refresh,onChanged};
}
it('shows disabled members and a merge explanation, cancels, then confirms the whole group',async()=>{
  const f=await view();await f.click('重命名分组 News');expect(f.host.textContent).toContain('其中 1 个已停用');
  await f.field(' Daily ');expect(f.host.querySelector('[role="note"]')?.textContent).toContain('合并到该组');await f.click('取消');expect(await feeds()).toEqual([a,b,c,d]);
  await f.click('重命名分组 News');await f.field('Daily');await f.click('确认重命名');await f.wait(()=>expect(f.host.textContent).toContain('已更新 2 项'));
  expect(f.onChanged).toHaveBeenCalledWith(['a','b']);expect(f.element('重命名分组 News')).toBeUndefined();
});
it('requires explicit removal, preserves sources, and shows an empty group list after the last group',async()=>{
  for(const f of [b,c,d])await remove('feeds',f.id);await saveFeedSettings('a',{groups:['News']});const f=await view();
  await f.click('移除分组 News');expect(f.host.textContent).toContain('保留订阅源');await f.click('取消');expect((await feeds())[0].groups).toEqual(['News']);
  await f.click('移除分组 News');await f.click('确认移除分组');await f.wait(()=>expect(f.host.textContent).toContain('没有订阅分组'));expect(await feeds()).toEqual([{...a,groups:[]}]);
});
it('disables empty rename input and explains a group removed while its dialog was open',async()=>{
  const f=await view();await f.click('重命名分组 News');await f.field(' ');expect((f.element('确认重命名') as HTMLButtonElement).disabled).toBe(true);
  await changeFeedGroup('News',null);await f.refresh();await f.field('New');await f.click('确认重命名');
  await f.wait(()=>expect(f.host.textContent).toContain('该分组已无订阅源'));expect((await feeds())[0].groups).toEqual(['Keep','Daily']);
});
it('applies to members added after opening the confirmation and reads their current fields',async()=>{
  const f=await view();await f.click('重命名分组 News');await f.field('Merged');
  await remove('feeds','a');await saveFeedSettings('b',{name:'Latest'});await put('feeds','e',{...d,id:'e',groups:['News']});await f.refresh();
  await f.click('确认重命名');await f.wait(()=>expect(f.host.textContent).toContain('已更新 2 项'));
  expect(await feeds()).toEqual([{...b,name:'Latest',groups:['Newsletter','Merged']},c,d,{...d,id:'e',groups:['Merged']}]);
});
it('distinguishes a committed group action from a failed parent refresh without repeating it',async()=>{
  const f=await view(true);await f.click('移除分组 News');await f.click('确认移除分组');
  await f.wait(()=>expect(f.host.textContent).toContain('操作已保存，列表刷新失败'));expect(f.element('确认移除分组')).toBeUndefined();expect((await feeds())[0].groups).toEqual(['Keep','Daily']);
});
