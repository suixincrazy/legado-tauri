import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {newBook,type Feed} from './model';
import {RssBatchManager} from './RssBatchManager';
import {RssSourceManager} from './RssSourceManager';
import {feedExport,validateFeedDocument} from './rss-transfer';
import {all,put,remove,saveFeedSettings,selectedFeedSources,importFeedDocument,backup,restore,saveRssFavorite,recordRssRead} from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {pickFiles,saveFile} from './files';
import {shareFile} from './sharing';

vi.mock('./files',()=>({pickFiles:vi.fn(),saveFile:vi.fn()}));
vi.mock('./sharing',()=>({shareFile:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const a:Feed={id:'a',name:'Same title',url:'https://feeds.test/a',groups:['News'],order:5,legacy:{sourceUrl:'https://feeds.test/a',sourceName:'Rule title',extension:{opaque:3}}};
const b:Feed={id:'b',name:'Same title',url:'https://feeds.test/b',groups:['News'],enabled:false,order:1};
const c:Feed={id:'c',name:'Public C',url:'https://feeds.test/c'};
const feeds=()=>all<Feed>('feeds');
const doc=(rows:unknown[])=>({format:'legado-feeds',version:1,feeds:rows});
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await feeds();const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();for(const f of [a,b,c])await put('feeds',f.id,f);vi.mocked(saveFile).mockResolvedValue(true);vi.mocked(shareFile).mockResolvedValue(true);});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();vi.clearAllMocks();});

it('exports a versioned native document retaining optional and extension fields without old-field mapping',()=>{
  const extra={...a,extension:{nested:['public',2]}};const file=feedExport([b,extra]);
  expect(file.name).toBe('legado-subscriptions.json');expect(file.mime).toBe('application/json');
  expect(validateFeedDocument(JSON.parse(file.text))).toEqual([b,extra]);expect(JSON.parse(file.text).feeds[0]).not.toHaveProperty('sourceUrl');
  expect(()=>feedExport([])).toThrow('新版订阅源');
});
it('rejects unsupported documents, duplicates and corrupt fields before any import write',async()=>{
  const bad=[[],{...doc([a]),version:2},{...doc([a]),format:'other'},doc([]),doc([a,a]),doc([{...a,id:''}]),doc([{...a,name:' '}]),doc([{...a,url:4}]),doc([{...a,enabled:'false'}]),doc([{...a,order:-1}]),doc([{...a,order:.5}]),doc([{...a,groups:['News','News']}]),doc([{...a,groups:['A\nB']}]),doc([{...a,legacy:[]}])];
  const writes=vi.spyOn(IDBObjectStore.prototype,'put');for(const value of bad)await expect(importFeedDocument(value,true)).rejects.toThrow();expect(writes).not.toHaveBeenCalled();expect(await feeds()).toEqual([a,b,c]);
});
it('rereads the latest selected fields and exact scope in display order, excluding stale and new records',async()=>{
  await saveFeedSettings('a',{name:'Latest'});await saveFeedSettings('c',{groups:['News']});
  expect(await selectedFeedSources(['a','b','b','missing'],'group:News')).toEqual({feeds:[b,{...a,name:'Latest'}],skipped:1});
  await saveFeedSettings('b',{groups:['Newsletter']});await remove('feeds','a');expect(await selectedFeedSources(['a','b'],'group:News')).toEqual({feeds:[],skipped:2});
});
it('keeps current same-ID records by default and imports only absent identities',async()=>{
  await saveFeedSettings('a',{name:'Latest'});const d={...c,id:'d'};expect(await importFeedDocument(doc([a,d]))).toEqual({changedIds:['d'],added:1,replaced:0,skipped:1});
  expect(await feeds()).toEqual([{...a,name:'Latest'},b,c,d]);
});
it('explicit overwrite replaces the entire selected object including absent fields while leaving other sources intact',async()=>{
  await put('feeds','a',{...a,extra:'local-only'});const replacement={id:'a',name:'Incoming',url:a.url};
  expect(await importFeedDocument(doc([replacement]),true)).toEqual({changedIds:['a'],added:0,replaced:1,skipped:0});expect(await feeds()).toEqual([replacement,b,c]);
});
it('rolls an entire import back if a later record fails to save',async()=>{
  const original=IDBObjectStore.prototype.put;const spy=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,value:any,key?:IDBValidKey){if(this.name==='feeds'&&key==='d')throw new DOMException('public failure','DataCloneError');return original.call(this,value,key!);});
  await expect(importFeedDocument(doc([{...a,name:'Not committed'},{...c,id:'d'}]),true)).rejects.toThrow('public failure');spy.mockRestore();expect(await feeds()).toEqual([a,b,c]);
});
it('round-trips exported native records and their own ZIP while preserving all unrelated data',async()=>{
  const snap={sourceUrl:a.url,sourceName:a.name,url:'https://article.test/transfer',title:'Public article',content:'Protected body'};const book=newBook('Public book','txt',[{title:'One',content:'Public text'}]);await put('books',book.id,book);await saveRssFavorite(snap);await recordRssRead(snap);
  const before=JSON.parse(await backup()),file=feedExport([b,a]);await saveFeedSettings('a',{name:'Mutation'});await remove('feeds','b');await importFeedDocument(JSON.parse(file.text),true);
  const after=JSON.parse(await backup());for(const key of Object.keys(before).filter(k=>k!=='created'))expect(after[key],key).toEqual(before[key]);
  const saved=await readBackupArchive(await createBackupArchive(defaultContent));await remove('feeds','a');await restore(JSON.stringify(saved));const restored=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(saved).filter(k=>k!=='created'))expect(restored[key],key).toEqual(saved[key]);
});

async function view(importing=false,refreshFailure=false){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);const changed=vi.fn(),closed=vi.fn();let update!:(rows:Feed[])=>void;
  function Host({initial}:{initial:Feed[]}){const [rows,setRows]=useState(initial);update=setRows;const refresh=async(ids:string[])=>{changed(ids);if(refreshFailure)throw Error('refresh failed');setRows(await feeds());};return importing?<RssSourceManager feeds={rows} changed={refresh} close={closed} notify={()=>{}}/>:<RssBatchManager feeds={rows} changed={refresh} close={closed}/>;}
  await act(async()=>root.render(<Host initial={await feeds()}/>));dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const element=(name:string)=>[...host.querySelectorAll<HTMLElement>('button,input,select')].filter(n=>n.getAttribute('aria-label')===name||n.textContent===name).at(-1)!;
  const click=async(name:string)=>act(async()=>element(name).click());const wait=async(check:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await feeds();});check();});
  const scope=async(value:string)=>act(async()=>{const node=element('管理筛选范围') as HTMLSelectElement;node.value=value;node.dispatchEvent(new Event('change',{bubbles:true}));});
  const refresh=async()=>act(async()=>update(await feeds()));const choice=(f:Feed)=>'选择 '+f.name+' '+f.url;
  if(importing)await click('导入订阅源');return {host,element,click,wait,scope,refresh,choice,changed,closed};
}
function file(value:unknown){vi.mocked(pickFiles).mockResolvedValueOnce([{name:'public.json',bytes:new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value))}]);}
it('exports only the current selected scope with fresh metadata and preserves selection and stored data',async()=>{
  const f=await view();expect((f.element('导出所选') as HTMLButtonElement).disabled).toBe(true);await f.scope('group:News');await f.click(f.choice(a));await f.click(f.choice(b));await saveFeedSettings('a',{name:'Latest'});
  const before=JSON.parse(await backup());await f.click('导出所选');await f.wait(()=>expect(saveFile).toHaveBeenCalledOnce());const out=JSON.parse(vi.mocked(saveFile).mock.calls[0][1]);expect(out.feeds).toEqual([b,{...a,name:'Latest'}]);expect(f.host.textContent).toContain('已导出：2 项');expect(f.host.textContent).toContain('已选 2 / 2');const after=JSON.parse(await backup());delete before.created;delete after.created;expect(after).toEqual(before);expect(f.changed).not.toHaveBeenCalled();
});
it('reports skipped stale items and does not call a picker when all selected records are gone',async()=>{
  const f=await view();await f.click(f.choice(a));await f.click(f.choice(b));await remove('feeds','a');await f.click('导出所选');await f.wait(()=>expect(f.host.textContent).toContain('1 项，跳过 1 项'));
  await remove('feeds','b');await f.click('导出所选');await f.wait(()=>expect(f.host.textContent).toContain('已移除或移出当前范围'));expect(saveFile).toHaveBeenCalledTimes(1);
});
it('preserves selection after export or share cancellation and after a file failure',async()=>{
  const f=await view();await f.click(f.choice(b));vi.mocked(saveFile).mockResolvedValueOnce(false);await f.click('导出所选');await f.wait(()=>expect(f.host.textContent).toContain('已取消导出'));
  vi.mocked(shareFile).mockResolvedValueOnce(false);await f.click('分享选中源');await f.wait(()=>expect(f.host.textContent).toContain('已取消分享'));expect(JSON.parse(vi.mocked(shareFile).mock.calls[0][0].text).feeds).toEqual([b]);
  vi.mocked(saveFile).mockRejectedValueOnce(Error('Disk full'));await f.click('导出所选');await f.wait(()=>expect(f.host.textContent).toContain('Disk full'));expect(f.host.textContent).toContain('已选 1 / 3');expect(await feeds()).toEqual([a,b,c]);
});
it('guards repeated share submissions and closing while the system operation is pending',async()=>{
  const f=await view();await f.click(f.choice(a));let finish!:(v:boolean)=>void;vi.mocked(shareFile).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));await f.click('分享选中源');
  await f.wait(()=>expect(shareFile).toHaveBeenCalledOnce());expect((f.element('导出所选') as HTMLButtonElement).disabled).toBe(true);await f.click('分享选中源');await f.click('关闭');expect(f.closed).not.toHaveBeenCalled();await act(async()=>finish(true));await f.wait(()=>expect(f.host.textContent).toContain('已打开分享面板：1 项'));expect(shareFile).toHaveBeenCalledOnce();
});
it('opens import from management, previews same-title sources and cancels without writing',async()=>{
  const f=await view(true);file(doc([a,b]));await f.click('选择新版订阅源文件');await f.wait(()=>expect(f.element('确认导入 2 项')).toBeDefined());expect(f.host.textContent).toContain('目前有 2 项标识已存在');expect((f.element('覆盖已有订阅源') as HTMLInputElement).checked).toBe(false);
  await f.click('取消导入');expect(f.element('确认导入 2 项')).toBeUndefined();expect(await feeds()).toEqual([a,b,c]);
});
it('keeps files cancelled at the picker and rejects malformed or unsupported data without a stale preview',async()=>{
  const f=await view(true);vi.mocked(pickFiles).mockResolvedValueOnce([]);await f.click('选择新版订阅源文件');expect(f.host.querySelector('[role=alert]')).toBeNull();
  file(doc([a]));await f.click('选择新版订阅源文件');await f.wait(()=>expect(f.element('确认导入 1 项')).toBeDefined());file('{broken');await f.click('选择新版订阅源文件');await f.wait(()=>expect(f.host.querySelector('[role=alert]')).not.toBeNull());expect(f.element('确认导入 1 项')).toBeUndefined();
  file([a]);await f.click('选择新版订阅源文件');await f.wait(()=>expect(f.host.textContent).toContain('请选择新版订阅源文件'));expect(await feeds()).toEqual([a,b,c]);
});
it('checks current duplicates at confirmation, preserving concurrent local edits by default',async()=>{
  const f=await view(true),d={...c,id:'d'};file(doc([a,d]));await f.click('选择新版订阅源文件');await f.wait(()=>expect(f.element('确认导入 2 项')).toBeDefined());await saveFeedSettings('a',{name:'Latest'});await put('feeds','d',{...d,name:'Added after preview'});
  await f.click('确认导入 2 项');await f.wait(()=>expect(f.host.textContent).toContain('新增 0 项，覆盖 0 项，跳过 2 项'));expect(await feeds()).toEqual([{...a,name:'Latest'},b,c,{...d,name:'Added after preview'}]);
});
it('warns before explicit overwrite and handles saved data with a failed parent refresh',async()=>{
  const f=await view(true,true),incoming={...a,name:'Imported'};file(doc([incoming]));await f.click('选择新版订阅源文件');await f.wait(()=>expect(f.element('确认导入 1 项')).toBeDefined());await f.click('覆盖已有订阅源');expect(f.host.querySelector('[role=note]')?.textContent).toContain('完整替换');
  await f.click('确认导入 1 项');await f.wait(()=>expect(f.host.textContent).toContain('导入已保存，列表刷新失败'));expect(f.host.textContent).toContain('覆盖 1 项');expect((await feeds())[0]).toEqual(incoming);expect(f.element('确认导入 1 项')).toBeUndefined();
});
