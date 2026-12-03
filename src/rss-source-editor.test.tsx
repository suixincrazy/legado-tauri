import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import type {Feed} from './model';
import * as storage from './storage';
import {rssSourceDraft} from './rss-source-editor';
import {RssSourceEditor} from './RssSourceEditor';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';
import {feedExport} from './rss-transfer';
import {loadRssPage} from './rss-rule-list';
import {fetchText} from './network';
vi.mock('./network',()=>({fetchText:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const a:Feed={id:'stable',url:'https://feeds.test/a',name:'Public A',order:7,groups:['Keep'],legacy:{sourceUrl:'https://feeds.test/a',sourceName:'Imported',extension:{public:42}}};
const snap={sourceUrl:a.url,sourceName:a.name,title:'Saved',url:'https://article.test/one',content:'Summary',body:'Offline body',pubDate:'2026-12-03'};
const rows=()=>storage.all<Feed>('feeds');
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await rows();const db=await openDB('legado-reader');for(const n of db.objectStoreNames)await db.clear(n);db.close();await storage.put('feeds',a.id,a);vi.mocked(fetchText).mockReset();});
afterEach(async()=>{await dispose?.();dispose=undefined;vi.restoreAllMocks();});
it('creates a standard source with canonical address and normalized groups',async()=>{
 const draft={...rssSourceDraft(),name:' New ',url:'HTTPS://FEEDS.TEST/new#part',groups:' News \nNews\nDaily'};
 const {feed,changedIds}=await storage.saveFeedSource(null,draft);expect(feed).toEqual({id:'https://feeds.test/new',url:'https://feeds.test/new',name:'New',enabled:true,groups:['News','Daily']});expect(changedIds).toEqual([feed.id]);expect(fetchText).not.toHaveBeenCalled();
});
it('does not add defaults or issue writes for unchanged imported feeds',async()=>{
 const spy=vi.spyOn(IDBObjectStore.prototype,'put');expect((await storage.saveFeedSource(a,rssSourceDraft(a))).changedIds).toEqual([]);expect(spy).not.toHaveBeenCalled();expect(await rows()).toEqual([a]);
});
it.each(['',' ','ftp://feeds.test/a','/relative','https://user:pass@feeds.test/a','https://feeds.test/{{page}}'])('rejects invalid new source address %s without writing',async url=>{
 await expect(storage.saveFeedSource(null,{...rssSourceDraft(),name:'New',url})).rejects.toThrow();expect(await rows()).toEqual([a]);
});
it('validates name and field lengths before writing',async()=>{
 for(const name of ['',' ', 'x'.repeat(513)])await expect(storage.saveFeedSource(a,{...rssSourceDraft(a),name})).rejects.toThrow('名称');
 const draft=rssSourceDraft(a);draft.rules.ruleContent='x'.repeat(65537);await expect(storage.saveFeedSource(a,draft)).rejects.toThrow('64 Ki');expect(await rows()).toEqual([a]);
});
it('requires explicit confirmation for changing the source address',async()=>{
 await storage.saveRssFavorite(snap);await storage.recordRssRead(snap);const before=JSON.parse(await storage.backup());const draft={...rssSourceDraft(a),url:'https://feeds.test/moved',name:'Moved'};
 await expect(storage.saveFeedSource(a,draft)).rejects.toThrow('确认');await storage.saveFeedSource(a,draft,true);const after=JSON.parse(await storage.backup());
 expect(after.feeds).toEqual([{...a,url:draft.url,name:'Moved',legacy:{...a.legacy,sourceUrl:draft.url}}]);
 for(const key of Object.keys(before).filter(k=>!['feeds','created'].includes(k)))expect(after[key],key).toEqual(before[key]);
 expect(after.rssFavorites[0]).toMatchObject({sourceUrl:a.url,body:'Offline body'});
});
it('rejects duplicate addresses and id collisions without overwriting any source',async()=>{
 await expect(storage.saveFeedSource(null,{...rssSourceDraft(),name:'Duplicate',url:'https://FEEDS.test/a#copy'})).rejects.toThrow('已存在');
 await storage.put('feeds','https://feeds.test/id',{id:'https://feeds.test/id',url:'https://feeds.test/else',name:'Opaque'});
 await expect(storage.saveFeedSource(null,{...rssSourceDraft(),name:'Collision',url:'https://feeds.test/id'})).rejects.toThrow('已存在');
 await expect(storage.saveFeedSource(a,{...rssSourceDraft(a),url:'https://feeds.test/else'},true)).rejects.toThrow('已存在');expect(await rows()).toHaveLength(2);
});
it('merges latest unedited fields and rejects competing edits to the same field',async()=>{
 const draft={...rssSourceDraft(a),name:'Renamed'};await storage.saveFeedSettings(a.id,{enabled:false,groups:['Latest']});await storage.saveFeedSource(a,draft);const updated=(await rows())[0];expect(updated).toMatchObject({enabled:false,groups:['Latest'],name:'Renamed',order:7,legacy:a.legacy});
 await expect(storage.saveFeedSource(a,{...rssSourceDraft(a),name:'Stale'})).rejects.toThrow('其他位置修改');expect(await rows()).toEqual([updated]);
});
it('preserves unknown and unsupported imported values and changes only edited rule fields',async()=>{
 const feed={...a,legacy:{...a.legacy!,loginUrl:'https://login.test',ruleContent:'main@text',ruleImage:{opaque:true},header:{odd:2}}};await storage.put('feeds',a.id,feed);
 await storage.saveFeedSource(feed,{...rssSourceDraft(feed),name:'Metadata'});let saved=(await rows())[0];expect(saved.legacy).toEqual(feed.legacy);
 const draft=rssSourceDraft(saved);draft.rules.ruleContent='';await storage.saveFeedSource(saved,draft);saved=(await rows())[0];expect(saved.legacy).toEqual({...feed.legacy,ruleContent:undefined});expect(Object.hasOwn(saved.legacy!,'ruleContent')).toBe(false);
});
it('does not revive deleted records or overwrite concurrent rule updates',async()=>{
 await storage.remove('feeds',a.id);await expect(storage.saveFeedSource(a,{...rssSourceDraft(a),name:'Gone'})).rejects.toThrow('移除');expect(await rows()).toEqual([]);
 await storage.put('feeds',a.id,{...a,legacy:{...a.legacy,ruleContent:'Latest'}});const draft=rssSourceDraft(a);draft.rules.ruleContent='Stale';await expect(storage.saveFeedSource(a,draft)).rejects.toThrow('其他位置修改');
});
it.each([{ruleArticles:'article'},{ruleTitle:'h2@text'},{nextContentUrl:'a@href'},{header:'{bad'},{header:'[]'},{header:'{"X":2}'},{header:'{"X":"a\\nb"}'},{header:'@js:'},{searchUrl:'ftp://bad.test'},{sortUrl:'News::ftp://bad.test'},{sortUrl:'@js:'},{sortUrl:'<js>missing'}])('rejects incomplete or malformed changed rules %#',async patch=>{
 const draft=rssSourceDraft(a);Object.assign(draft.rules,patch);await expect(storage.saveFeedSource(a,draft)).rejects.toThrow();expect(await rows()).toEqual([a]);expect(fetchText).not.toHaveBeenCalled();
});
it('saves full rules without executing scripts and clears fields explicitly',async()=>{
 const draft=rssSourceDraft(a);Object.assign(draft.rules,{ruleArticles:'article',ruleTitle:'h2@text',ruleLink:'a@href',ruleContent:'main@text',nextContentUrl:'a.next@href',sortUrl:'News::/list',searchUrl:'/search?q={{key}}',header:'@js:throw Error("must not run")'});
 await storage.saveFeedSource(a,draft);expect(fetchText).not.toHaveBeenCalled();const saved=(await rows())[0];expect(saved.legacy).toEqual({...a.legacy,...Object.fromEntries(Object.entries(draft.rules).filter(([,v])=>v))});
 const clear=rssSourceDraft(saved);clear.rules.nextContentUrl='';clear.rules.ruleContent='';await storage.saveFeedSource(saved,clear);expect((await rows())[0].legacy).not.toHaveProperty('nextContentUrl');
});
it('serializes concurrent creates and rolls back failed writes',async()=>{
 const draft={...rssSourceDraft(),name:'New',url:'https://feeds.test/new'};const results=await Promise.allSettled([storage.saveFeedSource(null,draft),storage.saveFeedSource(null,draft)]);expect(results.map(v=>v.status).sort()).toEqual(['fulfilled','rejected']);
 const before=await rows(),original=IDBObjectStore.prototype.put;vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,value:any,key?:IDBValidKey){if(this.name==='feeds')throw new DOMException('public write failure','DataCloneError');return original.call(this,value,key!);});
 await expect(storage.saveFeedSource(a,{...rssSourceDraft(a),name:'Broken'})).rejects.toThrow('public write failure');expect(await rows()).toEqual(before);
});
it('exports and restores complete edited sources and uses the saved request rules',async()=>{
 const draft=rssSourceDraft(a);Object.assign(draft.rules,{sortUrl:'News::/list',header:'{"X-Public":"yes"}',ruleArticles:'article',ruleTitle:'h2@text',ruleLink:'a@href'});await storage.saveFeedSource(a,draft);await storage.saveRssFavorite(snap);await storage.recordRssRead(snap);
 const saved=await readBackupArchive(await createBackupArchive(defaultContent)),file=JSON.parse(feedExport(await rows()).text!);await storage.remove('feeds',a.id);await storage.importFeedDocument(file);expect(await rows()).toEqual(saved.feeds);
 await storage.restore(JSON.stringify(saved));const restored=await readBackupArchive(await createBackupArchive(defaultContent));for(const key of Object.keys(saved).filter(k=>k!=='created'))expect(restored[key],key).toEqual(saved[key]);
 vi.mocked(fetchText).mockResolvedValue({url:'https://feeds.test/list',body:'<article><h2>New article</h2><a href="/body">Read</a></article>',status:200});const result=await loadRssPage((await rows())[0],null,undefined,'/list');expect(result.articles[0].title).toBe('New article');expect(vi.mocked(fetchText).mock.calls[0][0].headers).toEqual({'x-public':'yes'});
});
async function view(feed:Feed|null=a,refreshFailure=false){
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host),close=vi.fn(),notify=vi.fn(),changed=vi.fn(async()=>{if(refreshFailure)throw Error('public refresh');});
 await act(async()=>root.render(<RssSourceEditor feed={feed} close={close} changed={changed} notify={notify}/>));dispose=async()=>{await act(async()=>root.unmount());host.remove();};
 const button=(label:string)=>[...host.querySelectorAll<HTMLButtonElement>('button')].filter(n=>n.textContent===label||n.getAttribute('aria-label')===label).at(-1)!;
 const click=async(label:string)=>act(async()=>button(label).click());
 const fill=async(label:string,value:string)=>act(async()=>{const n=host.querySelector('[aria-label="'+label+'"]') as HTMLInputElement;Object.getOwnPropertyDescriptor(Object.getPrototypeOf(n),'value')!.set!.call(n,value);n.dispatchEvent(new Event('input',{bubbles:true}));});
 const wait=async(fn:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await rows();});fn();});
 return {host,close,notify,changed,click,fill,wait};
}
it('switches sections with retained draft and saves accessible rule fields',async()=>{
 const f=await view();await f.fill('订阅名称','Edited');await f.click('列表');await f.fill('文章列表规则','article');await f.fill('文章标题规则','h2@text');await f.fill('文章链接规则','a@href');await f.click('请求');await f.fill('请求头','{"X":"yes"}');await f.click('基本');expect((f.host.querySelector('[aria-label=订阅名称]') as HTMLInputElement).value).toBe('Edited');await f.click('保存');await f.wait(()=>expect(f.close).toHaveBeenCalledOnce());expect(f.changed).toHaveBeenCalledWith([a.id]);expect((await rows())[0].legacy?.ruleArticles).toBe('article');
});
it('cancels directly and confirms unsaved back navigation without writing',async()=>{
 const f=await view();await f.fill('订阅名称','Discard');await f.click('关闭');expect(f.host.textContent).toContain('放弃订阅编辑');await f.click('继续编辑');expect(f.close).not.toHaveBeenCalled();await f.click('取消');expect(f.close).toHaveBeenCalledOnce();expect(await rows()).toEqual([a]);
});
it('prompts for address changes and preserves the draft when returning',async()=>{
 const f=await view();await f.fill('订阅源地址','https://feeds.test/moved');await f.click('保存');expect(await rows()).toEqual([a]);expect(f.host.textContent).toContain('已有文章收藏');await f.click('返回编辑');expect(f.close).not.toHaveBeenCalled();await f.click('保存');await f.click('确认更改并保存');await f.wait(()=>expect(f.close).toHaveBeenCalledOnce());expect((await rows())[0]).toMatchObject({id:a.id,url:'https://feeds.test/moved'});expect(f.close).toHaveBeenCalledOnce();
});
it('shows validation errors without closing or losing input',async()=>{
 const f=await view(null);await f.click('保存');expect(f.host.querySelector('[role=alert]')?.textContent).toContain('名称');await f.fill('订阅名称','New');await f.fill('订阅源地址',a.url);await f.click('保存');await f.wait(()=>expect(f.host.querySelector('[role=alert]')?.textContent).toContain('已存在'));expect(f.close).not.toHaveBeenCalled();
});
it('reports committed writes separately from a failed list refresh',async()=>{
 const f=await view(a,true);await f.fill('订阅名称','Saved');await f.click('保存');await f.wait(()=>expect(f.close).toHaveBeenCalledOnce());expect((await rows())[0].name).toBe('Saved');expect(f.notify).toHaveBeenCalledWith(expect.stringContaining('已保存，列表刷新失败'));expect(f.close).toHaveBeenCalledOnce();
});
