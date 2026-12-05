import 'fake-indexeddb/auto';
import {act,createElement} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {SourceManager} from './SourceManager';
import * as storage from './storage';
import {strFromU8,unzipSync} from 'fflate';
import {createBackupArchive} from './backup-archive';

const mocks=vi.hoisted(()=>({fetch:vi.fn()}));
vi.mock('./network',async original=>({...await original<any>(),fetchText:mocks.fetch}));
const url='https://subscriptions.example.test/shared';
const book={id:10,name:'Book subscription',url,type:0,customOrder:4,update:1700000000000,autoUpdate:true,future:{kept:true}};
const other={id:20,name:'RSS subscription',url,type:1,customOrder:5,update:1700000000001};
let host:HTMLDivElement,root:Root,toolbar:HTMLDivElement;
const refresh=vi.fn(async()=>{}),notify=vi.fn();
const flush=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,15));});
const button=(label:string)=>[...document.querySelectorAll<HTMLButtonElement>('button')].find(node=>node.getAttribute('aria-label')===label||node.textContent?.trim()===label)!;
const click=async(node:HTMLElement)=>{expect(node).toBeTruthy();await act(async()=>node.click());await flush();};
const row=(name:string)=>[...host.querySelectorAll<HTMLElement>('.subscription-row')].find(node=>node.textContent?.includes(name))!;
const field=(label:string)=>host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
const snapshot=async()=>({...await storage.backupData(),created:''});
async function fill(label:string,value:string) {
  await act(async()=>{const node=field(label);Object.getOwnPropertyDescriptor(node.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value')!.set!.call(node,value);node.dispatchEvent(new Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}));});
}
async function mount(entries:unknown[]) {
  await storage.put('settings','sourceSubscriptions',entries);
  await act(async()=>root.render(createElement(SourceManager,{sources:[],books:[],refresh,notify,login:()=>{},search:()=>{}})));await flush();
  await click(button('书源管理菜单'));await click(button('书源订阅'));
}
beforeEach(async()=>{
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;vi.clearAllMocks();mocks.fetch.mockReset();
  await storage.remove('settings','legacyBackupFiles');await storage.remove('settings','legacyMigration');await storage.remove('settings','sourceSubscriptionsVersion');
  toolbar=document.createElement('div');toolbar.id='source-toolbar';document.body.append(toolbar);
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();toolbar.remove();delete(globalThis as any).IS_REACT_ACT_ENVIRONMENT;});

it('opens an independent list with upstream names and dates while guarding unknown and scripted subscriptions',async()=>{
  const scripted={...book,id:30,name:'Scripted book subscription',url:url+'/script',js:'result'};
  const future={...other,id:40,name:'Future subscription',type:19};
  await mount([other,scripted,book,future]);
  expect(row(book.name)).toBeTruthy();expect(row(other.name)).toBeTruthy();expect(host.textContent).not.toMatch(/Invalid Date|undefined/);
  expect(row(future.name).textContent).toContain('暂不支持更新');expect(row(scripted.name).textContent).toContain('暂不支持更新');
  expect(host.querySelector('[aria-label="书源链接"]')).toBeNull();expect(button('新增规则订阅')).toBeTruthy();
  expect([...host.querySelectorAll('.subscription-row')].map(node=>node.querySelector('strong')?.textContent)).toEqual([book.name,scripted.name,other.name,future.name]);
  expect(mocks.fetch).not.toHaveBeenCalled();
});
it('searches names and addresses, selects visible rows, and keeps search and selection out of storage',async()=>{
 const third={...book,id:30,name:'Hidden',url:'https://hidden.test'};await mount([book,other,third]);const before=await snapshot();
 await click(field('选择订阅 Hidden'));await fill('搜索规则订阅','BOOK');
 expect(host.querySelectorAll('.subscription-row')).toHaveLength(1);expect(button('删除所选').disabled).toBe(true);
 await click(field('全选可见订阅'));expect(field('选择订阅 '+book.name).checked).toBe(true);
 await click(button('清空订阅搜索'));expect(field('选择订阅 Hidden').checked).toBe(false);
 await fill('搜索规则订阅','SUBSCRIPTIONS.EXAMPLE.TEST');expect(host.querySelectorAll('.subscription-row')).toHaveLength(2);
 await click(button('反选订阅'));expect(field('选择订阅 '+book.name).checked).toBe(false);expect(field('选择订阅 '+other.name).checked).toBe(true);
 await fill('搜索规则订阅','no matches');expect(host.textContent).toContain('没有匹配的规则订阅');expect(button('删除所选').disabled).toBe(true);
 expect(await snapshot()).toEqual(before);expect(mocks.fetch).not.toHaveBeenCalled();
});
it('cancels selected deletion by button and Escape, then deletes only selected visible entries',async()=>{
 await mount([book,other]);await click(field('全选可见订阅'));await fill('搜索规则订阅','Book');const before=await snapshot();
 await click(button('删除所选'));expect(host.textContent).toContain('选中的 1 条订阅');await click(button('取消'));expect(await snapshot()).toEqual(before);
 await click(button('删除所选'));await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));await flush();
 expect(host.querySelector('[aria-label="删除规则订阅"]')).toBeNull();expect(field('选择订阅 '+book.name).checked).toBe(true);expect(await snapshot()).toEqual(before);
 await click(button('删除所选'));await click(button('确认删除订阅'));expect(await storage.sourceSubscriptions()).toEqual([other]);expect(host.textContent).toContain('已删除 1 条订阅');
 await click(button('清空订阅搜索'));expect(row(other.name)).toBeTruthy();
});
it('rereads confirmation targets, reports actual counts and keeps concurrent modifications',async()=>{
 await mount([book,other]);await click(field('全选可见订阅'));await click(button('删除所选'));
 const changed={...book,name:'Renamed concurrently'},added={...book,id:40,name:'Added concurrently'};await storage.saveSourceSubscriptions([changed,other,added]);
 await click(button('确认删除订阅'));expect(await storage.sourceSubscriptions()).toEqual([changed,added]);expect(host.textContent).toContain('已删除 1 条订阅，1 条已变化或不存在，已跳过');expect(row(added.name)).toBeTruthy();
});
it('requires confirmation for single deletion and clears transient selection before leaving the page',async()=>{
 const page=document.createElement('div');page.setAttribute('role','dialog');document.body.append(page);page.append(toolbar,host);
 try{
  await mount([book,other]);await click(button('订阅操作 '+book.name));await click(button('删除'));await click(button('取消'));expect(await storage.sourceSubscriptions()).toEqual([book,other]);
  await click(field('选择订阅 '+book.name));await fill('搜索规则订阅','Book');
  const back=()=>act(async()=>{page.dispatchEvent(new CustomEvent('legado-page-back',{cancelable:true}));});
  await back();expect(field('选择订阅 '+book.name).checked).toBe(false);expect(field('搜索规则订阅').value).toBe('Book');
  await back();expect(field('搜索规则订阅').value).toBe('');await back();expect(host.querySelector('.rule-subscriptions')).toBeNull();
 }finally{document.body.append(toolbar,host);page.remove();}
});
it.each(['deleted','changed'])('does not resurrect a %s book subscription from an open import preview',async change=>{
 await mount([book,other]);mocks.fetch.mockResolvedValue({url,status:200,body:JSON.stringify({bookSourceName:'Pending source',bookSourceUrl:'https://public.test/pending'})});
 await click(button('检查更新 '+book.name));await storage.saveSourceSubscriptions(change==='deleted'?[other]:[{...book,url:'https://changed.test'},other]);const before=await snapshot();
 await click(button('导入选中 1 项'));expect(host.textContent).toContain(change==='deleted'?'不存在':'变化');expect(await snapshot()).toEqual(before);
});
it('updates one selected subscription without losing its upstream fields, order or same-URL sibling',async()=>{
  const second={...book,id:11,name:'Second book subscription',customOrder:9};
  await mount([book,other,second]);
  mocks.fetch.mockResolvedValue({url,status:200,body:JSON.stringify([{bookSourceName:'Public source',bookSourceUrl:'https://source.example.test'}])});
  await click(button(`检查更新 ${second.name}`));
  await click(button('导入选中 1 项'));
  const saved=await storage.preference<any[]>('sourceSubscriptions',[]);
  expect(saved).toHaveLength(3);expect(saved[0]).toEqual(book);expect(saved[1]).toEqual(other);
  expect(saved[2]).toMatchObject({...second,update:expect.any(Number),count:1});expect(saved[2].update).toBeGreaterThan(second.update);expect(saved[2].updated).toBe(saved[2].update);
  await click(button(`订阅操作 ${book.name}`));await click(button('删除'));await click(button('确认删除订阅'));
  expect((await storage.preference<any[]>('sourceSubscriptions',[])).map(item=>item.id)).toEqual([20,11]);
});

it('rejects blank and duplicate addresses, cancels without writes and appends a complete new subscription',async()=>{
  await mount([book,other]);await click(button('新增规则订阅'));await click(button('保存'));
  expect(host.textContent).toContain('订阅地址不能为空');expect(await storage.sourceSubscriptions()).toEqual([book,other]);
  await fill('订阅地址',url);await click(button('保存'));expect(host.textContent).toContain('此订阅地址已存在');
  await fill('订阅名称','New subscription');await fill('订阅地址','https://subscriptions.example.test/new');
  await click(field('自动更新'));expect(field('更新间隔（小时）').value).toBe('24');await click(field('静默更新'));
  await click(button('取消'));expect(await storage.sourceSubscriptions()).toEqual([book,other]);
  await click(button('新增规则订阅'));await fill('订阅名称','New subscription');await fill('订阅地址','https://subscriptions.example.test/new');await fill('订阅类型','2');
  await click(field('自动更新'));await fill('更新间隔（小时）','12');await click(field('静默更新'));await click(button('保存'));
  const saved=await storage.sourceSubscriptions();expect(saved).toHaveLength(3);expect(saved[2]).toMatchObject({id:expect.any(Number),name:'New subscription',type:2,customOrder:6,autoUpdate:true,updateInterval:12,silentUpdate:true});
  expect(mocks.fetch).not.toHaveBeenCalled();
});
it('edits shared-URL and unknown-type entries without changing their identities or hidden metadata',async()=>{
  const unknown={...other,id:'9223372036854775807',type:19,js:'result',future:{kept:true},autoUpdate:true,updateInterval:6,silentUpdate:true};
  await mount([book,unknown]);await click(button(`编辑 ${unknown.name}`));expect(field('订阅类型').value).toBe('19');
  await fill('订阅名称','Renamed future');await click(button('保存'));
  expect(await storage.sourceSubscriptions()).toEqual([book,{...unknown,name:'Renamed future'}]);
  await click(button('编辑 Renamed future'));await click(field('自动更新'));
  expect(field('更新间隔（小时）').value).toBe('0');expect(field('静默更新').disabled).toBe(true);expect(field('静默更新').checked).toBe(false);await click(button('保存'));
  const files=unzipSync(await createBackupArchive());expect(strFromU8(files['sourceSub.json'])).toContain('"id":9223372036854775807');
  expect(JSON.parse(strFromU8(files['sourceSub.json']))[1]).toMatchObject({type:19,js:'result',future:{kept:true},autoUpdate:false,updateInterval:0,silentUpdate:false});
});
it('persists keyboard ordering and explicit renumbering without changing subscription metadata',async()=>{
  const third={...book,id:30,name:'Third',customOrder:10};await mount([book,other,third]);
  await act(async()=>button(`检查更新 ${book.name}`).dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',altKey:true,bubbles:true})));await flush();
  expect([...host.querySelectorAll('.subscription-row strong')].map(node=>node.textContent)).toEqual([other.name,book.name,third.name]);
  expect(await storage.sourceSubscriptions()).toEqual([{...book,customOrder:5},{...other,customOrder:4},third]);
  await click(button('规则订阅菜单'));await click(button('重新编号'));expect((await storage.sourceSubscriptions()).map(row=>row.customOrder)).toEqual([2,1,3]);
});
it('imports only selected RSS rule sources after confirmation and preserves sibling subscriptions and raw fields',async()=>{
  const feed={sourceUrl:'https://rss.example.test/one',sourceName:'RSS one',ruleArticles:'@js:result',future:{keep:true}},second={sourceUrl:'https://rss.example.test/two',sourceName:'RSS two'};
  await mount([book,other]);mocks.fetch.mockResolvedValue({url,status:200,body:JSON.stringify([feed,second])});
  const before=await storage.all('feeds');await click(button(`检查更新 ${other.name}`));expect(await storage.all('feeds')).toEqual(before);
  expect(host.textContent).toContain('文章列表规则需要有效的标题和链接规则');await click(button('取消导入'));expect(await storage.all('feeds')).toEqual(before);expect(await storage.sourceSubscriptions()).toEqual([book,other]);
  await click(button(`检查更新 ${other.name}`));await click(field('选择 RSS two'));await click(button('导入选中 1 项'));
  const feeds=await storage.all<any>('feeds');expect(feeds.find(row=>row.id===feed.sourceUrl)).toEqual({id:feed.sourceUrl,url:feed.sourceUrl,name:feed.sourceName,legacy:feed});expect(feeds.some(row=>row.id===url||row.id===second.sourceUrl)).toBe(false);
  const subscriptions=await storage.sourceSubscriptions();expect(subscriptions[0]).toEqual(book);expect(subscriptions[1]).toMatchObject({...other,count:1,updated:expect.any(Number),update:expect.any(Number)});
  const files=unzipSync(await createBackupArchive());expect(JSON.parse(strFromU8(files['rssSources.json']))).toContainEqual(feed);
  expect(mocks.fetch).toHaveBeenCalledTimes(2);
});
it('compares RSS source timestamps and keeps existing name, group, enabled state and order',async()=>{
  const sourceUrl='https://rss.example.test/existing',old={sourceUrl,sourceName:'Local RSS',lastUpdateTime:100,sourceGroup:'Local',enabled:false,customOrder:8};
  await storage.put('feeds',sourceUrl,{id:sourceUrl,url:sourceUrl,name:old.sourceName,legacy:old});await mount([other]);
  mocks.fetch.mockResolvedValue({url,status:200,body:JSON.stringify([{sourceUrl,sourceName:'Remote RSS',lastUpdateTime:99,sourceGroup:'Remote',enabled:true,customOrder:0}])});
  await click(button(`检查更新 ${other.name}`));expect(field('选择 Remote RSS').checked).toBe(false);await click(button('取消导入'));
  mocks.fetch.mockResolvedValue({url,status:200,body:JSON.stringify([{sourceUrl,sourceName:'Remote RSS',lastUpdateTime:101,sourceGroup:'Remote',enabled:true,customOrder:0}])});
  await click(button(`检查更新 ${other.name}`));expect(field('选择 Remote RSS').checked).toBe(true);await click(button('导入选中 1 项'));
  expect((await storage.all<any>('feeds')).find(row=>row.id===sourceUrl)).toEqual({id:sourceUrl,url:sourceUrl,name:'Local RSS',legacy:{...old,lastUpdateTime:101}});
});
it('previews replacement rules by ID, leaves existing entries unchecked and imports only selected rules',async()=>{
  const subscription={...other,id:30,type:2,name:'Replacement subscription'},old={id:701,name:'Existing replacement',pattern:'old',replacement:'kept',isRegex:false,extra:'retained'},fresh={id:702,name:'New replacement',pattern:'a',replacement:'b',isRegex:false,previewText:'a sample',future:{keep:true}};
  await storage.put('settings','replaceRules',[old]);await mount([book,subscription]);mocks.fetch.mockResolvedValue({url,status:200,body:JSON.stringify([{...old,replacement:'remote'},fresh])});
  await click(button(`检查更新 ${subscription.name}`));expect(field(`选择 ${old.name}`).checked).toBe(false);expect(field(`选择 ${fresh.name}`).checked).toBe(true);
  expect(await storage.preference('replaceRules',[])).toEqual([old]);await click(button('导入选中 1 项'));
  const rules=await storage.preference<any[]>('replaceRules',[]);expect(rules[0]).toEqual(old);expect(rules[1]).toMatchObject(fresh);expect(await storage.sourceSubscriptions()).toEqual([book,expect.objectContaining({...subscription,count:1,update:expect.any(Number),updated:expect.any(Number)})]);
});
it('does not write rules or subscription dates on HTTP failure, wrong content or late results after cancel',async()=>{
  await mount([other]);const before=await storage.all('feeds');
  mocks.fetch.mockResolvedValue({url,status:503,body:'[]'});await click(button(`检查更新 ${other.name}`));expect(host.textContent).toContain('HTTP 503');await click(button('取消导入'));
  mocks.fetch.mockResolvedValue({url,status:200,body:JSON.stringify([{bookSourceUrl:'https://source.example.test',bookSourceName:'Wrong type'}])});await click(button(`检查更新 ${other.name}`));expect(host.textContent).toContain('sourceUrl');await click(button('取消导入'));
  let resolve!:(value:unknown)=>void;mocks.fetch.mockReturnValue(new Promise(done=>{resolve=done;}));await click(button(`检查更新 ${other.name}`));await click(button('取消导入'));
  await act(async()=>resolve({url,status:200,body:'[{"sourceUrl":"https://rss.example.test/late"}]'}));await flush();
  expect(host.querySelector('[aria-label="导入订阅源"]')).toBeNull();expect(await storage.all('feeds')).toEqual(before);expect(await storage.sourceSubscriptions()).toEqual([other]);
});
it('returns from the subscription page and ignores a late book-source response',async()=>{
  const page=document.createElement('div');page.setAttribute('role','dialog');document.body.append(page);page.append(toolbar,host);
  try{
    await mount([book]);let resolve!:(value:unknown)=>void;mocks.fetch.mockReturnValue(new Promise(done=>{resolve=done;}));await click(button(`检查更新 ${book.name}`));
    await act(async()=>page.dispatchEvent(new CustomEvent('legado-page-back',{cancelable:true})));await flush();
    expect(host.querySelector('.rule-subscriptions')).toBeNull();
    await act(async()=>resolve({url,status:200,body:JSON.stringify([{bookSourceName:'Late source',bookSourceUrl:'https://late.example.test'}])}));await flush();
    expect(host.querySelector('.source-import-preview')).toBeNull();expect(await storage.sourceSubscriptions()).toEqual([book]);
  }finally{document.body.append(toolbar,host);page.remove();}
});

it.each([
  ['书源',{bookSourceName:'Detected book',bookSourceUrl:'https://auto.test/book'},'Detected book'],
  ['订阅源',{sourceName:'Detected RSS',sourceUrl:'https://auto.test/rss'},'Detected RSS'],
  ['替换规则',{id:99001,name:'Detected replacement',pattern:'a',replacement:'b',isRegex:false},'Detected replacement'],
] as const)('previews automatically detected %s without writing until confirmed',async(label,item,name)=>{
  const auto={...book,id:'9223372036854775807',name:'Auto subscription',type:3};await mount([auto,other]);
  mocks.fetch.mockResolvedValue({url,status:200,body:JSON.stringify(item)});
  const before=await storage.backupData();await click(button('检查更新 Auto subscription'));
  expect(host.textContent).toContain('自动识别为'+label);expect(field('选择 '+name).checked).toBe(true);
  const preview=await storage.backupData();expect({...preview,created:''}).toEqual({...before,created:''});
  await click(button('取消导入'));expect(await storage.sourceSubscriptions()).toEqual([auto,other]);
  await click(button('检查更新 Auto subscription'));await click(button('导入选中 1 项'));
  expect((await storage.sourceSubscriptions())[0]).toMatchObject({...auto,type:3,count:1,update:expect.any(Number),updated:expect.any(Number)});expect((await storage.sourceSubscriptions())[1]).toEqual(other);
});
it('aborts AUTO fetch on stop, retries and ignores the stopped late response',async()=>{
  const auto={...book,type:3};await mount([auto]);let resolve!:(value:unknown)=>void;
  mocks.fetch.mockReturnValueOnce(new Promise(done=>{resolve=done;}));await click(button(`检查更新 ${book.name}`));
  const signal=mocks.fetch.mock.calls[0][1] as AbortSignal;expect(signal.aborted).toBe(false);
  await click(button('停止获取规则'));expect(signal.aborted).toBe(true);expect(host.textContent).toContain('规则获取已停止');
  mocks.fetch.mockResolvedValue({url,status:200,body:JSON.stringify({sourceUrl:'https://auto.test/retry',sourceName:'Retry RSS'})});
  await click(button('重新获取'));expect(host.textContent).toContain('自动识别为订阅源');
  await act(async()=>resolve({url,status:200,body:JSON.stringify({bookSourceUrl:'https://auto.test/late',bookSourceName:'Late book'})}));await flush();
  expect(host.textContent).not.toContain('Late book');await click(button('取消导入'));expect(await storage.sourceSubscriptions()).toEqual([auto]);
});
it('aborts AUTO download when its dialog closes and keeps malformed results out of storage',async()=>{
  const auto={...book,type:3};await mount([auto]);const before=await storage.backupData();
  mocks.fetch.mockReturnValue(new Promise(()=>{}));await click(button(`检查更新 ${book.name}`));const signal=mocks.fetch.mock.calls[0][1] as AbortSignal;await click(button('取消导入'));expect(signal.aborted).toBe(true);
  mocks.fetch.mockResolvedValue({url,status:200,body:JSON.stringify([{bookSourceUrl:'x',bookSourceName:'X'},{sourceUrl:'y'}])});
  await click(button(`检查更新 ${book.name}`));expect(host.textContent).toContain('混合类型');expect(button('导入选中 0 项').disabled).toBe(true);
  const after=await storage.backupData();expect({...after,created:''}).toEqual({...before,created:''});
});

it('previews AUTO dictionaries, selects only new names, and preserves settings until confirmation',async()=>{
  const auto={...book,type:3},old={name:'Existing dictionary',urlRule:'https://public.test/old',showRule:'',enabled:false,sortNumber:90,extra:{kept:true}},fresh={...old,name:'New dictionary',enabled:true,sortNumber:0};
  await storage.put('settings','dictRules',[old]);await mount([auto]);
  mocks.fetch.mockResolvedValue({url,status:200,body:JSON.stringify([{...old,urlRule:'https://public.test/new',enabled:true,sortNumber:1},fresh])});
  await click(button(`检查更新 ${book.name}`));expect(host.textContent).toContain('自动识别为词典规则');
  expect(field('选择 Existing dictionary').checked).toBe(false);expect(field('选择 New dictionary').checked).toBe(true);
  expect(await storage.preference('dictRules',[])).toEqual([old]);await click(button('取消导入'));expect(await storage.sourceSubscriptions()).toEqual([auto]);
  await click(button(`检查更新 ${book.name}`));await click(button('全选'));await click(button('导入选中 2 项'));
  expect(await storage.preference('dictRules',[])).toEqual([fresh,{...old,urlRule:'https://public.test/new'}]);
  expect((await storage.sourceSubscriptions())[0]).toMatchObject({...auto,count:2,update:expect.any(Number),updated:expect.any(Number)});
});
it('keeps dictionary skip and empty-selection choices from recording a false import',async()=>{
  const auto={...book,type:3},rule={name:'Existing dictionary',urlRule:'https://public.test/old',showRule:'',enabled:false,sortNumber:90};
  await storage.put('settings','dictRules',[rule]);await mount([auto]);mocks.fetch.mockResolvedValue({url,status:200,body:JSON.stringify(rule)});
  await click(button(`检查更新 ${book.name}`));expect(button('导入选中 0 项').disabled).toBe(true);
  await click(button('全选'));const overwrite=[...host.querySelectorAll('label')].find(el=>el.textContent==='覆盖同名规则')!.querySelector('input')!;await click(overwrite);
  await click(button('导入选中 1 项'));expect(host.textContent).toContain('没有可导入');expect(await storage.sourceSubscriptions()).toEqual([auto]);expect(await storage.preference('dictRules',[])).toEqual([rule]);
});

it('preselects new and changed AUTO themes while leaving identical themes unchecked and inactive',async()=>{
 const auto={...book,type:3},theme={themeName:'Changed theme',isNightTheme:false,primaryColor:'#795548',accentColor:'#E53935',backgroundColor:'#F5F5F5',bottomBackground:'#EEEEEE'},same={...theme,themeName:'Same theme'},fresh={...theme,themeName:'New theme',isNightTheme:true};
 await storage.put('settings','themeConfigs',[theme,same]);await mount([auto]);const settings=await storage.settings();
 mocks.fetch.mockResolvedValue({url,status:200,body:JSON.stringify([{...theme,primaryColor:'#123456'},same,fresh])});
 await click(button(`检查更新 ${book.name}`));expect(host.textContent).toContain('自动识别为主题');expect(host.textContent).toContain('当前主题保持不变');
 expect(field('选择 Changed theme').checked).toBe(true);expect(field('选择 Same theme').checked).toBe(false);expect(field('选择 New theme').checked).toBe(true);
 expect(await storage.preference('themeConfigs',[])).toEqual([theme,same]);await click(button('取消导入'));expect(await storage.sourceSubscriptions()).toEqual([auto]);
 await click(button(`检查更新 ${book.name}`));await click(button('导入选中 2 项'));
 expect(await storage.preference('themeConfigs',[])).toEqual([{...theme,primaryColor:'#123456'},same,fresh]);expect(await storage.settings()).toEqual(settings);
 expect((await storage.sourceSubscriptions())[0]).toMatchObject({...auto,count:2,update:expect.any(Number),updated:expect.any(Number)});
});
it('can skip existing AUTO themes while importing only new selections',async()=>{
 const auto={...book,type:3},theme={themeName:'Old theme',isNightTheme:false,primaryColor:'#795548',accentColor:'#E53935',backgroundColor:'#F5F5F5',bottomBackground:'#EEEEEE'},fresh={...theme,themeName:'New theme'};
 await storage.put('settings','themeConfigs',[theme]);await mount([auto]);mocks.fetch.mockResolvedValue({url,status:200,body:JSON.stringify([{...theme,primaryColor:'#123456'},fresh])});
 await click(button(`检查更新 ${book.name}`));const overwrite=[...host.querySelectorAll('label')].find(el=>el.textContent==='覆盖同名主题')!.querySelector('input')!;await click(overwrite);await click(button('导入选中 2 项'));
 expect(await storage.preference('themeConfigs',[])).toEqual([theme,fresh]);expect((await storage.sourceSubscriptions())[0].count).toBe(1);
});

it('compares the first same-name theme that confirmation will update',async()=>{
 const auto={...book,type:3},theme={themeName:'Duplicate theme',isNightTheme:false,primaryColor:'#795548',accentColor:'#E53935',backgroundColor:'#F5F5F5',bottomBackground:'#EEEEEE'},changed={...theme,primaryColor:'#123456'};
 await storage.put('settings','themeConfigs',[theme,changed]);await mount([auto]);mocks.fetch.mockResolvedValue({url,status:200,body:JSON.stringify(changed)});
 await click(button(`检查更新 ${book.name}`));expect(field('选择 Duplicate theme').checked).toBe(true);await click(button('导入选中 1 项'));
 expect(await storage.preference('themeConfigs',[])).toEqual([changed,changed]);expect((await storage.sourceSubscriptions())[0].count).toBe(1);
});

it('merges disjoint concurrent edits, rejects same-field and deleted conflicts, and refreshes list state',async()=>{
  const first={...book,id:'9223372036854775806',name:'Alpha',autoUpdate:false,updateInterval:0,silentUpdate:false};
  const added={...other,id:50,name:'Concurrent added',url:'https://subscriptions.example.test/added',customOrder:9};
  await mount([first,other]);
  await click(button('编辑 Alpha'));
  await storage.saveSourceSubscriptions([{...first,autoUpdate:true,updateInterval:12,silentUpdate:true},other,added]);
  await fill('订阅名称','Alpha renamed');await click(button('保存'));
  expect(host.textContent).toContain('已保存规则订阅');
  expect(await storage.sourceSubscriptions()).toEqual([{...first,name:'Alpha renamed',autoUpdate:true,updateInterval:12,silentUpdate:true},other,added]);
  await click(button('编辑 Alpha renamed'));
  await storage.saveSourceSubscriptions([{...first,name:'External rename',autoUpdate:true,updateInterval:12,silentUpdate:true},other,added]);
  await fill('订阅名称','Conflicting rename');await click(button('保存'));
  expect(host.textContent).toContain('此订阅已在其他位置修改，请重新打开编辑');
  expect(host.querySelector('[aria-label="编辑规则订阅"]')).not.toBeNull();
  expect((await storage.sourceSubscriptions())[0].name).toBe('External rename');
  await click(button('取消'));
  expect(row('External rename')).toBeTruthy();
  await click(button('编辑 External rename'));
  await storage.saveSourceSubscriptions([other,added]);
  await fill('订阅名称','Deleted rename');await click(button('保存'));
  expect(host.textContent).toContain('此订阅已不存在');
  expect(await storage.sourceSubscriptions()).toEqual([other,added]);
  await click(button('取消'));expect(row('External rename')).toBeUndefined();
});

it('validates interval inputs without native blocking, retains unknown type when toggling, and treats no-op edit as zero-write',async()=>{
  const unknown={...other,id:'9223372036854775807',name:'Future type',type:19,autoUpdate:true,updateInterval:6,silentUpdate:false};
  await mount([book,unknown]);
  const before=await snapshot();
  await click(button('编辑 Future type'));
  await fill('订阅类型','0');await fill('订阅类型','19');
  expect(field('订阅类型').value).toBe('19');
  await click(button('保存'));
  expect(host.textContent).toContain('订阅内容未变');
  expect(await snapshot()).toEqual(before);
  await click(button('编辑 Future type'));
  await fill('更新间隔（小时）','');await click(button('保存'));
  expect(host.textContent).toContain('更新间隔必须是有效的非负整数');
  await fill('更新间隔（小时）','1.5');await click(button('保存'));
  expect(host.textContent).toContain('更新间隔必须是有效的非负整数');
  await fill('更新间隔（小时）','9999999999');await click(button('保存'));
  expect(host.textContent).toContain('更新间隔必须是有效的非负整数');
  expect(await snapshot()).toEqual(before);
  await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));await flush();
  expect(host.querySelector('[aria-label="编辑规则订阅"]')).toBeNull();
  expect(await snapshot()).toEqual(before);
});

it('rejects stale reorder and renumber conflicts, gates renumber on selection, and restores keyboard focus on quoted keys',async()=>{
  const quoted={id:undefined as unknown as number,name:'Quoted "sub"',url:'https://subscriptions.example.test/a"b\\c',type:0,customOrder:1};
  delete (quoted as any).id;
  const second={...other,id:20,name:'Second row',customOrder:2},third={...book,id:30,name:'Third row',customOrder:3};
  await mount([quoted,second,third]);
  const titleButton=button('检查更新 Quoted "sub"');
  await act(async()=>{titleButton.focus();titleButton.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',altKey:true,bubbles:true}));});await flush();
  expect([...host.querySelectorAll('.subscription-row strong')].map(node=>node.textContent)).toEqual(['Second row','Quoted "sub"','Third row']);
  expect(document.activeElement?.getAttribute('aria-label')).toBe('检查更新 Quoted "sub"');
  await click(field('选择订阅 Second row'));
  await click(button('规则订阅菜单'));
  expect(button('重新编号').disabled).toBe(true);
  await click(button('关闭订阅菜单'));
  await click(field('选择订阅 Second row'));
  await storage.saveSourceSubscriptions([{...third,customOrder:0},{...second,customOrder:5},{...quoted,customOrder:9}]);
  await click(button('规则订阅菜单'));await click(button('重新编号'));
  expect(host.textContent).toContain('排序已变化，请重试');
  expect([...host.querySelectorAll('.subscription-row strong')].map(node=>node.textContent)).toEqual(['Third row','Second row','Quoted "sub"']);
  await click(button('规则订阅菜单'));await click(button('重新编号'));
  expect(host.textContent).toContain('已重新编号 3 条订阅');
  await click(button('规则订阅菜单'));await click(button('重新编号'));
  expect(host.textContent).toContain('订阅编号已是连续顺序');
});

it('aborts in-flight type-0 fetch on back without leaking keepSubscription, busy state or errors into SourceManager',async()=>{
  const page=document.createElement('div');page.setAttribute('role','dialog');document.body.append(page);page.append(toolbar,host);
  try{
    await mount([book]);
    let rejectFetch!:(reason:unknown)=>void;
    mocks.fetch.mockReturnValueOnce(new Promise((_resolve,reject)=>{rejectFetch=reject;}));
    await click(button(`检查更新 ${book.name}`));
    const signal=mocks.fetch.mock.calls[0][1] as AbortSignal;
    expect(signal.aborted).toBe(false);
    await act(async()=>{page.dispatchEvent(new CustomEvent('legado-page-back',{cancelable:true}));});await flush();
    expect(signal.aborted).toBe(true);
    expect(host.querySelector('.rule-subscriptions')).toBeNull();
    expect(host.querySelector('.source-progress')).toBeNull();
    await act(async()=>rejectFetch(new Error('network exploded')));await flush();
    expect(host.textContent).not.toContain('network exploded');
    await click(button('书源管理菜单'));await click(button('网络导入'));
    const checkbox=[...host.querySelectorAll('label')].find(el=>el.textContent==='保存为书源订阅')!.querySelector('input')!;
    expect(checkbox.checked).toBe(false);
    await fill('书源链接','https://subscriptions.example.test/one-off');
    mocks.fetch.mockResolvedValueOnce({url:'https://subscriptions.example.test/one-off',status:200,body:JSON.stringify([{bookSourceName:'One Off',bookSourceUrl:'https://one-off.example.test'}])});
    await click(button('获取'));
    await click(button('导入选中 1 项'));
    expect(await storage.sourceSubscriptions()).toEqual([book]);
  }finally{document.body.append(toolbar,host);page.remove();}
});

it('preserves legacy disabled-autoUpdate interval on no-op edit and clears banners on next action',async()=>{
  const legacy={id:41,name:'Legacy Auto',url:'https://subscriptions.example.test/legacy',type:0,customOrder:1,autoUpdate:false,updateInterval:24,silentUpdate:false};
  await mount([legacy]);
  const before=await snapshot();
  await click(button('编辑 Legacy Auto'));
  await click(button('保存'));
  expect(host.textContent).toContain('订阅内容未变');
  expect(await snapshot()).toEqual(before);
  mocks.fetch.mockRejectedValueOnce(new Error('boom failure'));
  await click(button('检查更新 Legacy Auto'));
  expect(host.textContent).toContain('boom failure');
  await fill('搜索规则订阅','Legacy');
  expect(host.textContent).not.toContain('boom failure');
});

it('disables keyboard reorder when duplicate subscription keys are present',async()=>{
  const dup1={id:99,name:'Dup 1',url:'https://subscriptions.example.test/dup1',type:0,customOrder:1};
  const dup2={id:99,name:'Dup 2',url:'https://subscriptions.example.test/dup2',type:0,customOrder:2};
  await mount([dup1,dup2]);
  const first=button('检查更新 Dup 1');
  await act(async()=>{first.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',altKey:true,bubbles:true}));});await flush();
  expect([...host.querySelectorAll('.subscription-row strong')].map(node=>node.textContent)).toEqual(['Dup 1','Dup 2']);
});

it('disables preview cancel and selection controls while book-source import is submitting',async()=>{
  await mount([book]);
  mocks.fetch.mockResolvedValueOnce({url,status:200,body:JSON.stringify([{bookSourceName:'Slow source',bookSourceUrl:'https://slow.example.test'}])});
  await click(button(`检查更新 ${book.name}`));
  let release!:(value:any)=>void;
  const spy=vi.spyOn(storage,'importSubscribedRules').mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  try{
    await act(async()=>button('导入选中 1 项').click());
    expect(button('取消导入').disabled).toBe(true);
    expect(button('全选').disabled).toBe(true);
    expect(button('全不选').disabled).toBe(true);
    await act(async()=>release([{...book,count:1,update:Date.now(),updated:Date.now()}]));await flush();
    expect(host.querySelector('.source-import-preview')).toBeNull();
  }finally{spy.mockRestore();}
});

