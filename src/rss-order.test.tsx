import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {newBook,type Feed} from './model';
import {RssBatchManager} from './RssBatchManager';
import {RssSourceManager} from './RssSourceManager';
import {sortFeeds,visibleFeeds} from './rss-management';
import {rssFeed} from './rule-subscription-import';
import {all,put,remove,saveFeedSettings,moveFeedSources,backup,restore,saveRssFavorite,recordRssRead} from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const a:Feed={id:'a',name:'Same title',url:'https://feeds.test/a',groups:['News','Keep'],legacy:{sourceUrl:'https://feeds.test/a',sourceName:'Rule title',extension:{opaque:3}}};
const b:Feed={id:'b',name:'Same title',url:'https://feeds.test/b',groups:['News','Newsletter'],enabled:false};
const c:Feed={id:'c',name:'Public C',url:'https://feeds.test/c',groups:['Newsletter']};
const d:Feed={id:'d',name:'Public D',url:'https://feeds.test/d'};
const feeds=()=>all<Feed>('feeds');
const ids=async()=>sortFeeds(await feeds()).map(f=>f.id);
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await feeds();const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();for(const f of [a,b,c,d])await put('feeds',f.id,f);});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();});

it('uses stable IDs for absent or tied orders and appends unconfigured sources after explicit orders',()=>{
  const rows=[d,{...c,order:2},b,{...a,order:2}];
  expect(sortFeeds(rows).map(f=>f.id)).toEqual(['a','c','b','d']);expect(rows[0]).toEqual(d);
  expect(sortFeeds([a,{...d,order:Number.MAX_SAFE_INTEGER}]).map(f=>f.id)).toEqual(['d','a']);
  expect(sortFeeds([d,c,b,a]).map(f=>f.id)).toEqual(['a','b','c','d']);
});
it('moves individual sources to both ends and changes only their order metadata',async()=>{
  expect(await moveFeedSources(['c'],'all','top')).toEqual({changedIds:['c'],unchanged:0,skipped:0});expect(await ids()).toEqual(['c','a','b','d']);
  expect(await moveFeedSources(['a'],'all','bottom')).toEqual({changedIds:['a'],unchanged:0,skipped:0});expect(await ids()).toEqual(['c','b','d','a']);
  expect(await feeds()).toEqual([{...a,order:3},{...b,order:1},{...c,order:0},{...d,order:2}]);
});
it('moves selected blocks in current display order regardless of click order, preserving the remaining block',async()=>{
  expect(await moveFeedSources(['d','b','d'],'all','top')).toEqual({changedIds:['b','d'],unchanged:0,skipped:0});expect(await ids()).toEqual(['b','d','a','c']);
  expect(await moveFeedSources(['d','b'],'all','bottom')).toEqual({changedIds:['b','d'],unchanged:0,skipped:0});expect(await ids()).toEqual(['a','c','b','d']);
});
it('does not write defaults or renumber when the requested move changes no positions',async()=>{
  const spy=vi.spyOn(IDBObjectStore.prototype,'put');
  expect(await moveFeedSources(['a'],'all','top')).toEqual({changedIds:[],unchanged:1,skipped:0});
  expect(await moveFeedSources(['d'],'all','bottom')).toEqual({changedIds:[],unchanged:1,skipped:0});
  await moveFeedSources(['d','b','a','c'],'all','top');await moveFeedSources([],'all','bottom');
  expect(spy).not.toHaveBeenCalled();expect(await feeds()).toEqual([a,b,c,d]);
  await moveFeedSources(['c'],'all','top');spy.mockClear();await moveFeedSources(['c'],'all','top');expect(spy).not.toHaveBeenCalled();
});
it('counts selected sources that were already at their final position as unchanged',async()=>{
  expect(await moveFeedSources(['a','c'],'all','top')).toEqual({changedIds:['c'],unchanged:1,skipped:0});expect(await ids()).toEqual(['a','c','b','d']);
});
it('applies the original exact scope at commit and orders the selection globally including disabled sources',async()=>{
  expect(await moveFeedSources(['a','b','c'],'group:News','bottom')).toEqual({changedIds:['a','b'],unchanged:0,skipped:1});expect(await ids()).toEqual(['c','d','a','b']);
  expect(visibleFeeds(await feeds()).map(f=>f.id)).toEqual(['c','d','a']);expect(visibleFeeds(await feeds(),'group:Newsletter').map(f=>f.id)).toEqual(['c']);
  await moveFeedSources(['b'],'disabled','top');expect(await ids()).toEqual(['b','c','d','a']);expect((await feeds())[1].enabled).toBe(false);
});
it('skips removed or out-of-scope records and preserves new sources and concurrent field updates',async()=>{
  await remove('feeds','a');await saveFeedSettings('b',{groups:['Elsewhere']});await put('feeds','e',{...d,id:'e',groups:['News']});
  expect(await moveFeedSources(['a','b'],'group:News','top')).toEqual({changedIds:[],unchanged:0,skipped:2});
  await Promise.all([saveFeedSettings('b',{name:'Latest',enabled:true}),moveFeedSources(['b'],'all','bottom')]);
  expect(await ids()).toEqual(['c','d','e','b']);expect((await feeds())[0]).toEqual({...b,name:'Latest',enabled:true,groups:['Elsewhere'],order:3});
  expect((await feeds())[3]).toEqual({...d,id:'e',groups:['News'],order:2});
});
it('serializes overlapping moves using the latest order rather than the original array',async()=>{
  await Promise.all([moveFeedSources(['d'],'all','top'),moveFeedSources(['b','d'],'all','bottom')]);
  expect(await ids()).toEqual(['a','c','d','b']);
});
it('rolls the entire ordering transaction back when the second write fails',async()=>{
  const original=IDBObjectStore.prototype.put;
  const spy=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,value:any,key?:IDBValidKey){
    if(this.name==='feeds'&&key==='a')throw new DOMException('public failure','DataCloneError');
    return original.call(this,value,key!);
  });
  await expect(moveFeedSources(['d'],'all','top')).rejects.toThrow('public failure');spy.mockRestore();expect(await feeds()).toEqual([a,b,c,d]);
});
it('keeps native ordering through rule updates and appends newly added sources',async()=>{
  await moveFeedSources(['d'],'all','top');const existing=(await feeds())[0];
  const updated=rssFeed({sourceUrl:a.url,sourceName:'Remote name',customOrder:999},existing);
  expect(updated.order).toBe(1);await put('feeds','0',{...c,id:'0'});
  expect(await ids()).toEqual(['d','a','b','c','0']);expect(rssFeed({sourceUrl:a.url,sourceName:'Another'},existing,true).order).toBe(1);
});
it('round-trips ordering through its own ZIP and preserves the entire remaining payload',async()=>{
  const snap={sourceUrl:a.url,sourceName:a.name,url:'https://article.test/one',title:'Public article',content:'Public saved body'};
  const book=newBook('Public book','txt',[{title:'Chapter',content:'Protected body'}]);await put('books',book.id,book);await saveRssFavorite(snap);await recordRssRead(snap);
  const before=JSON.parse(await backup());await moveFeedSources(['d','b'],'all','top');
  const saved=await readBackupArchive(await createBackupArchive(defaultContent));
  for(const key of Object.keys(before).filter(key=>!['created','feeds'].includes(key)))expect(saved[key],key).toEqual(before[key]);
  await moveFeedSources(['c'],'all','top');await restore(JSON.stringify(saved));expect(await ids()).toEqual(['b','d','a','c']);
  const after=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(saved).filter(key=>key!=='created'))expect(after[key],key).toEqual(saved[key]);
});
it('rejects invalid ordering before altering existing data during restore',async()=>{
  const good=JSON.parse(await backup());
  for(const order of [-1,0.5,'1',null,Number.MAX_SAFE_INTEGER+1]){
    await expect(restore(JSON.stringify({...good,feeds:[{...a,name:'Must not stick'},{...b,order}]}))).rejects.toThrow('备份订阅顺序损坏');expect(await feeds()).toEqual([a,b,c,d]);
  }
});

async function view(single=false,refreshFailure=false){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);let update!:(r:Feed[])=>void;const onChanged=vi.fn(),notify=vi.fn();
  function Host({initial}:{initial:Feed[]}){
    const [rows,setRows]=useState(initial);update=setRows;
    const changed=async(ids:string[])=>{onChanged(ids);if(refreshFailure)throw Error('read failed');setRows(await feeds());};
    return single?<RssSourceManager feeds={rows} changed={changed} close={()=>{}} notify={notify}/>:<RssBatchManager feeds={rows} changed={changed} close={()=>{}}/>;
  }
  await act(async()=>root.render(<Host initial={await feeds()}/>));dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const wait=async(test:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await feeds();});test();});
  const element=(name:string)=>[...host.querySelectorAll<HTMLElement>('button,input,select')].filter(n=>n.getAttribute('aria-label')===name||n.textContent===name).at(-1)!;
  const click=async(name:string)=>act(async()=>element(name).click());
  const scope=async(value:string)=>act(async()=>{const node=element('管理筛选范围') as HTMLSelectElement;node.value=value;node.dispatchEvent(new Event('change',{bubbles:true}));});
  const refresh=async()=>act(async()=>update(await feeds()));
  const choice=(f:Feed)=>'选择 '+f.name+' '+f.url;
  const list=()=>[...host.querySelectorAll('.rss-batch-list strong,.rss-managed-source strong')].map(n=>n.textContent);
  return {host,wait,element,click,scope,refresh,choice,onChanged,notify,list};
}
it('explains the global scope, cancels without writing, then moves the selected block in displayed order',async()=>{
  const f=await view();await f.click(f.choice(d));await f.click(f.choice(b));await f.click('置顶所选');
  expect(f.host.textContent).toContain('全部订阅源的最前');expect(f.host.textContent).toContain('筛选只限定选择范围');await f.click('取消');expect(await feeds()).toEqual([a,b,c,d]);expect(f.host.textContent).toContain('已选 2 / 4');
  await f.click('置顶所选');await f.click('确认置顶所选');await f.wait(()=>expect(f.host.textContent).toContain('已移动 2 项'));expect(await ids()).toEqual(['b','d','a','c']);expect(f.onChanged).toHaveBeenCalledWith(['b','d']);expect(f.host.textContent).toContain('已选 0 / 4');
});
it('captures the filtered selection and reports deletion or changed membership during confirmation',async()=>{
  const f=await view();await f.scope('group:News');await f.click('全选当前列表');await f.click('置底所选');
  await remove('feeds','a');await saveFeedSettings('b',{groups:['Elsewhere']});await put('feeds','e',{...d,id:'e',groups:['News']});await f.refresh();
  await f.click('确认置底所选');await f.wait(()=>expect(f.host.textContent).toContain('已移动 0 项，未变 0 项，跳过 2 项'));expect(await ids()).toEqual(['b','c','d','e']);expect((await feeds())[3]).not.toHaveProperty('order');
});
it('distinguishes same-title individual sources by URL and reports unchanged or saved-but-refresh-failed results',async()=>{
  const f=await view(true,true);await f.click('置顶订阅 '+a.name+' '+a.url);await f.wait(()=>expect(f.notify).toHaveBeenCalledWith('顺序未变'));
  await f.click('置顶订阅 '+b.name+' '+b.url);await f.wait(()=>expect(f.host.textContent).toContain('顺序已保存，列表刷新失败'));expect(f.notify).toHaveBeenCalledWith('已置顶订阅源');expect(await ids()).toEqual(['b','a','c','d']);
});
