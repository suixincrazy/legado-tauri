import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,expect,it,vi} from 'vitest';
import {MainNavigationBar,MainNavigationSettings,startupBook,useMainNavigation,type MainTab} from './MainNavigation';
import {DEFAULT_SETTINGS,newBook,type Settings} from './model';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
beforeEach(async()=>{const db=await openDB('legado-reader');for(const s of ['books','sources','records','feeds','settings','sourceState'])await db.clear(s);db.close();});
async function fixture(){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),save=vi.fn();let nav:ReturnType<typeof useMainNavigation>;
  function Host({prefs,ready}:{prefs:Settings;ready:boolean}){
    nav=useMainNavigation(prefs,ready);
    return <><MainNavigationBar tabs={nav.tabs} tab={nav.tab} labels={prefs.navigationLabels} icons={prefs.navigationIcons} onSelect={nav.setTab}/><MainNavigationSettings prefs={prefs} save={save}/></>;
  }
  const render=(prefs:Partial<Settings>={},ready=true)=>act(async()=>root.render(<Host prefs={{...DEFAULT_SETTINGS,...prefs}} ready={ready}/>));
  const active=()=>host.querySelector('nav [aria-current]')!.getAttribute('aria-label');
  const move=(name:MainTab)=>act(async()=>host.querySelector<HTMLButtonElement>('nav [aria-label="'+name+'"]')!.click());
  const done=async()=>{await act(async()=>root.unmount());host.remove();};
  return {host,save,render,active,move,done};
}
it.each([
  [true,true,['书架','发现','订阅','我的']],
  [true,false,['书架','发现','我的']],
  [false,true,['书架','订阅','我的']],
  [false,false,['书架','我的']],
] as const)('keeps Books and Me reachable with discover %s and subscriptions %s',async(showDiscovery,showRss,expected)=>{
  const f=await fixture();
  try{await f.render({showDiscovery,showRss});expect([...f.host.querySelectorAll('nav button')].map(b=>b.getAttribute('aria-label'))).toEqual(expected);await f.move('我的');expect(f.active()).toBe('我的');await f.move('书架');expect(f.active()).toBe('书架');}finally{await f.done();}
});
it('waits for loaded prefs and applies the start page only once',async()=>{
  const f=await fixture();
  try{await f.render({},false);expect(f.active()).toBe('书架');await f.render({startPage:'subscriptions'});expect(f.active()).toBe('订阅');await f.move('我的');await f.render({startPage:'discover'});expect(f.active()).toBe('我的');}finally{await f.done();}
});
it.each(['discover','subscriptions'] as const)('falls back from hidden start page %s without erasing the saved selection',async startPage=>{
  const prefs={showDiscovery:false,showRss:false,startPage},f=await fixture();
  try{await f.render(prefs);expect(f.active()).toBe('书架');expect(f.host.querySelector('select')!.value).toBe(startPage);await f.render({...prefs,showDiscovery:true,showRss:true});expect(f.active()).toBe('书架');expect(f.save).not.toHaveBeenCalled();}finally{await f.done();}
});
it.each([['发现','showDiscovery'],['订阅','showRss']] as const)('leaves a hidden current %s page and does not return when enabled again',async(tab,key)=>{
  const f=await fixture();
  try{await f.render();await f.move(tab);await f.render({[key]:false});expect(f.active()).toBe('书架');await f.render();expect(f.active()).toBe('书架');}finally{await f.done();}
});
it('uses the correct defaults for optional tabs and the independent Discovery scroll switch',async()=>{
  const f=await fixture(),prefs={...DEFAULT_SETTINGS,showDiscovery:undefined,showRss:undefined};
  try{
    await f.render(prefs);const switches=[...f.host.querySelectorAll<HTMLInputElement>('[role=switch]')];
    expect(switches.map(b=>b.checked)).toEqual([false,true,false,true]);
    await act(async()=>switches[0].click());
    expect(f.save).toHaveBeenLastCalledWith({...prefs,startRecentReading:true});
    await act(async()=>switches[2].click());
    expect(f.save).toHaveBeenLastCalledWith({...prefs,showDiscoveryFastScroller:true});
    await act(async()=>switches[1].click());expect(f.save).toHaveBeenLastCalledWith({...prefs,showDiscovery:false});
    const select=f.host.querySelector('select')!;await act(async()=>{select.value='profile';select.dispatchEvent(new Event('change',{bubbles:true}));});expect(f.save).toHaveBeenLastCalledWith({...prefs,startPage:'profile'});
  }finally{await f.done();}
});
const customOrder=['profile','subscriptions','books','discover'] as const;
it.each(['auto','selected'] as const)('moves the %s label with the active tab and falls back to Books when hidden',async navigationLabels=>{
  const f=await fixture(),prefs={navigationLabels,navigationOrder:customOrder,startPage:'discover' as const};
  const labels=()=>[...f.host.querySelectorAll('nav button')].map(b=>b.textContent);
  try{
    await f.render(prefs);expect(labels()).toEqual(['','','','发现']);
    await f.move('订阅');expect(labels()).toEqual(['','订阅','','']);
    await f.render({...prefs,showRss:false,showDiscovery:false});
    expect(f.active()).toBe('书架');expect(labels()).toEqual(['','书架']);
    await f.render(prefs);expect(labels()).toEqual(['','','书架','']);
  }finally{await f.done();}
});
it('starts with icons, labels visible destinations in order and keeps each accessible name',async()=>{
  const f=await fixture(),prefs={...DEFAULT_SETTINGS,navigationOrder:customOrder,showDiscovery:false};
  const buttons=()=>[...f.host.querySelectorAll('nav button')];
  try{
    await f.render(prefs);
    const select=f.host.querySelector<HTMLSelectElement>('[aria-label="导航栏标签显示方式"]')!;
    expect(select.value).toBe('unlabeled');
    expect(buttons().map(b=>b.textContent)).toEqual(['','','']);
    await act(async()=>{select.value='labeled';select.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(f.save).toHaveBeenLastCalledWith({...prefs,navigationLabels:'labeled'});
    await f.render(f.save.mock.lastCall![0]);
    await f.move('我的');
    expect(buttons().map(b=>b.textContent)).toEqual(['我的','订阅','书架']);
    for(const b of buttons()){
      expect(b.getAttribute('aria-label')).toBe(b.textContent);
      expect(b.querySelector('.nav-label')?.getAttribute('aria-hidden')).toBe('true');
    }
    await f.render(prefs);expect(f.active()).toBe('我的');
    expect(buttons().map(b=>b.textContent)).toEqual(['','','']);
  }finally{await f.done();}
});
it('keeps the active tab and the saved launch route when reordering or hiding pages',async()=>{
  const f=await fixture(),tabs=()=>[...f.host.querySelectorAll('nav button')].map(b=>b.getAttribute('aria-label'));
  const prefs={navigationOrder:customOrder,startPage:'discover' as const};
  try{
    await f.render(prefs);
    expect(tabs()).toEqual(['我的','订阅','书架','发现']);expect(f.active()).toBe('发现');
    await f.render({...prefs,showDiscovery:false,showRss:false});
    expect(tabs()).toEqual(['我的','书架']);expect(f.active()).toBe('书架');
    expect(f.host.querySelector('select')!.selectedOptions[0].textContent).toBe('发现（已隐藏）');
    await f.move('我的');
    await f.render(prefs);expect(f.active()).toBe('我的');
    await f.render({startPage:'discover'});expect(f.active()).toBe('我的');
    expect(tabs()).toEqual(['书架','发现','订阅','我的']);
  }finally{await f.done();}
});
it('moves a hidden route with the keyboard and resets only the order',async()=>{
  const f=await fixture(),prefs={...DEFAULT_SETTINGS,navigationOrder:customOrder,showRss:false,startPage:'subscriptions' as const};
  try{
    await f.render(prefs);
    const up=f.host.querySelector<HTMLButtonElement>('[aria-label="上移订阅"]')!;
    up.focus();
    await act(async()=>{up.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true}));});
    const moved=f.save.mock.lastCall![0];
    expect(moved).toEqual({...prefs,navigationOrder:['subscriptions','profile','books','discover']});
    await f.render(moved);
    expect(up.disabled).toBe(true);expect(document.activeElement?.getAttribute('aria-label')).toBe('下移订阅');
    expect(f.host.querySelector('[role=status]')?.textContent).toBe('订阅已移至第 1 位');
    await act(async()=>f.host.querySelector<HTMLButtonElement>('.navigation-order .preference-category button')!.click());
    expect(f.save).toHaveBeenLastCalledWith({...prefs,navigationOrder:DEFAULT_SETTINGS.navigationOrder});
  }finally{await f.done();}
});
const recent={...newBook('同名书','txt',[{title:'首章',content:'最近阅读'}]),id:'a',lastRead:20,added:2};
it('selects the last opened copy even at the start, ignoring pins and newer unread books',()=>{
  const older={...recent,id:'b',pinned:true,offset:.75,lastRead:10};
  const unread={...recent,id:'c',added:50,lastRead:0};
  expect(startupBook(Object.freeze([older,unread,recent]),[])).toBe(recent);
  expect(startupBook([recent,{...older,lastRead:20}],[])).toBe(recent);
  expect(startupBook([{...older,lastRead:20,added:1},recent],[])).toBe(recent);
  expect(startupBook([unread],[])).toBeUndefined();
  expect(startupBook([],[])).toBeUndefined();
});
it('never substitutes a different book or requests local files for a missing chapter',()=>{
  const missing={...recent,id:'missing',lastRead:30,chapters:[]};
  const source={bookSourceUrl:'https://startup.test',bookSourceName:'示例',ruleContent:{content:'p@text'}};
  const online={...missing,kind:'online' as const,sourceUrl:source.bookSourceUrl,chapters:[{title:'章',url:'/chapter'}]};
  expect(startupBook([recent,missing],[])).toBeUndefined();
  expect(startupBook([recent,online],[])).toBeUndefined();
  expect(startupBook([online],[{...source,enabled:false}])).toBeUndefined();
  expect(startupBook([online],[source])).toBe(online);
  const cached={...online,chapters:recent.chapters};
  expect(startupBook([cached],[])).toBe(cached);
});
it('restores Discovery scrolling separately from the shelf layout and keeps sources unchanged',async()=>{
  const key='https://discover.test/one',source={bookSourceUrl:key,bookSourceName:'Public',enabledExplore:true,exploreUrl:'示例::/example',exploreOrder:7};
  await storage.put('sources',key,source);
  await storage.put('settings','reader',{showDiscoveryFastScroller:true,shelfFastScroller:false,showDiscovery:false});
  const full=await readBackupArchive(await createBackupArchive());
  const excluded=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  const local={showDiscoveryFastScroller:false,shelfFastScroller:true,showDiscovery:true};
  await storage.put('settings','reader',local);
  await storage.restoreData(excluded);
  expect(await storage.settings()).toMatchObject(local);
  await storage.restoreData(full,['layout']);
  expect(await storage.settings()).toMatchObject({showDiscovery:false,showDiscoveryFastScroller:true,shelfFastScroller:true});
  await storage.put('settings','reader',local);
  await storage.restoreData(full,['reader']);
  expect(await storage.settings()).toMatchObject({showDiscovery:true,showDiscoveryFastScroller:false,shelfFastScroller:false});
  await storage.restoreData(full);
  expect(await storage.settings()).toMatchObject({showDiscovery:false,showDiscoveryFastScroller:true,shelfFastScroller:false});
  await storage.restoreData({...full,settings:{shelfFastScroller:true}});
  expect(await storage.settings()).toMatchObject({showDiscoveryFastScroller:false,shelfFastScroller:true});
  expect(await storage.all('sources')).toEqual([source]);
});

it('keeps own navigation prefs and all library data through full and settings-excluded backups',async()=>{
  const book={...newBook('Public','txt',[{title:'Chapter',content:'Retained body'}]),id:'public',bookmarks:[{chapter:0,offset:.2,title:'Mark',created:1}]};
  const source={bookSourceUrl:'https://navigation.test',bookSourceName:'Public source'},feed={id:'public-feed',name:'Public feed',url:'https://navigation.test/rss'};
  await storage.put('books',book.id,book);await storage.put('sources',source.bookSourceUrl,source);await storage.put('feeds',feed.id,feed);
  const prefs={...DEFAULT_SETTINGS,showDiscovery:false,showRss:false,startPage:'discover' as const,startRecentReading:true,navigationOrder:customOrder,navigationLabels:'labeled' as const};await storage.put('settings','reader',prefs);
  const archive=await createBackupArchive(),full=await readBackupArchive(archive),excluded=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  await storage.put('settings','reader',DEFAULT_SETTINGS);await storage.restore(JSON.stringify(full));expect(await storage.settings()).toEqual(prefs);
  const current={...prefs,showDiscovery:true,startPage:'profile' as const,startRecentReading:false,navigationLabels:'auto' as const,shelfShowRecentReading:true,navigationOrder:DEFAULT_SETTINGS.navigationOrder};
  await storage.put('settings','reader',current);
  await storage.restoreData(full,['layout']);
  expect(await storage.settings()).toMatchObject({startRecentReading:true,shelfShowRecentReading:true,startPage:'discover',navigationOrder:customOrder,navigationLabels:'labeled'});
  await storage.put('settings','reader',current);
  await storage.restoreData(full,['reader']);
  expect(await storage.settings()).toMatchObject({startRecentReading:false,shelfShowRecentReading:false,startPage:'profile',navigationOrder:DEFAULT_SETTINGS.navigationOrder,navigationLabels:'auto'});
  await storage.restoreData({...full,settings:{startPage:'books'}});
  expect(await storage.settings()).toMatchObject({startRecentReading:false,navigationLabels:'unlabeled',navigationOrder:['books','discover','subscriptions','profile']});
  const local={...current,navigationOrder:['discover','profile','subscriptions','books'] as const};
  await storage.put('settings','reader',local);await storage.restore(JSON.stringify(excluded));expect(await storage.settings()).toEqual(local);
  expect(await storage.all('books')).toEqual([book]);expect(await storage.all('sources')).toEqual([source]);expect(await storage.all('feeds')).toEqual([feed]);
  const f=await fixture();try{await f.render(await storage.settings());expect(f.active()).toBe('我的');}finally{await f.done();}
});
it('restores bottom navigation visibility and floating style with the theme without changing the library',async()=>{
  const book=newBook('Sample','txt',[{title:'One',content:'Original'}]);
  await storage.put('books',book.id,book);
  const prefs={showBottomNavigation:false,floatingBottomBar:true,navigationOrder:customOrder,navigationLabels:'selected',showRss:false};
  await storage.put('settings','reader',prefs);
  const full=await readBackupArchive(await createBackupArchive());
  const excluded=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  await storage.put('settings','reader',DEFAULT_SETTINGS);
  await storage.restoreData(excluded);
  expect(await storage.settings()).toMatchObject({showBottomNavigation:true,floatingBottomBar:false});
  await storage.restoreData(full,['theme']);
  expect(await storage.settings()).toMatchObject({...prefs,showBottomNavigation:true,floatingBottomBar:false});
  await storage.put('settings','reader',DEFAULT_SETTINGS);
  await storage.restoreData(full,['reader','layout']);
  expect(await storage.settings()).toMatchObject({showBottomNavigation:false,floatingBottomBar:true,navigationOrder:DEFAULT_SETTINGS.navigationOrder});
  await storage.restoreData(full);
  expect(await storage.settings()).toMatchObject(prefs);
  await storage.restoreData({...full,settings:{showRss:true}});
  expect(await storage.settings()).toMatchObject({showBottomNavigation:true,floatingBottomBar:false});
  expect(await storage.all('books')).toEqual([book]);
});
it('stores page transitions with the theme and defaults older backups without changing library data',async()=>{
  const book=newBook('Sample','txt',[{title:'One',content:'Original'}]);
  await storage.put('books',book.id,book);
  await storage.put('settings','reader',{navigationAnimation:'miuix',fontSize:26});
  const full=await readBackupArchive(await createBackupArchive());
  const excluded=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  await storage.put('settings','reader',{navigationAnimation:'scale',fontSize:19});
  await storage.restoreData(excluded);
  expect(await storage.settings()).toMatchObject({navigationAnimation:'scale',fontSize:19});
  await storage.restoreData(full,['theme']);
  expect(await storage.settings()).toMatchObject({navigationAnimation:'scale',fontSize:26});
  await storage.put('settings','reader',{navigationAnimation:'scale',fontSize:19});
  await storage.restoreData(full,['reader','layout']);
  expect(await storage.settings()).toMatchObject({navigationAnimation:'miuix',fontSize:19});
  await storage.restoreData({...full,settings:{fontSize:22}});
  expect(await storage.settings()).toMatchObject({navigationAnimation:'default',fontSize:22});
  expect(await storage.all('books')).toEqual([book]);
});
it('rejects damaged navigation prefs before writing library or settings',async()=>{
  const before=JSON.parse(await storage.backup());
  for(const invalid of [{startRecentReading:'true'},{startRecentReading:null},{showDiscovery:'false'},{showDiscoveryFastScroller:'true'},{showDiscoveryFastScroller:null},{showRss:0},{startPage:'missing'},
    {showBottomNavigation:'false'},{showBottomNavigation:null},{showBottomNavigation:0},
    {floatingBottomBar:'true'},{floatingBottomBar:null},{floatingBottomBar:1},
    {navigationAnimation:'unknown'},{navigationAnimation:null},{navigationAnimation:1},{navigationAnimation:['miuix']},
    {navigationLabels:'missing'},{navigationLabels:false},{navigationLabels:null},{navigationLabels:['selected']},
    {navigationOrder:'books,discover,subscriptions,profile'},{navigationOrder:null},{navigationOrder:['profile','books']},
    {navigationOrder:['books','books','subscriptions','profile']},{navigationOrder:['books','discover','unknown','profile']}]){
    await expect(storage.restore(JSON.stringify({...before,settings:{...before.settings,...invalid},feeds:[{id:'new',url:'https://navigation.test/new'}]}))).rejects.toThrow('主界面设置');
    const after=JSON.parse(await storage.backup());delete after.created;const expected={...before};delete expected.created;expect(after).toEqual(expected);
  }
});
