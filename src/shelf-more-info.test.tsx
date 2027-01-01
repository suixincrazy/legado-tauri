import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import App from './App';
import {Bookshelf,BookshelfSettings} from './Bookshelf';
import {DEFAULT_SETTINGS,newBook,type Settings} from './model';
import * as storage from './storage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const book={...newBook('山行','online',[{title:'出发'},{title:'途中'},{title:'抵达'}],'作者甲'),
  id:'trip',offset:.25,latestChapterTime:Date.now()-60_000,hasNewChapters:true,intro:'山间游记',userTags:'风景'};
const full:Settings={...DEFAULT_SETTINGS,shelfShowTags:true,shelfShowIntro:true,shelfIntroBelow:true,
  shelfUpdateTime:true,shelfProgress:2,shelfShowBookType:true};
const basic={...full,shelfShowMoreInfo:false};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(()=>{
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{
  await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.useRealTimers();
});
const render=(prefs:Settings)=>act(async()=>{
  root.render(<Bookshelf books={[book]} prefs={prefs} open={vi.fn()} detail={vi.fn()} reorder={vi.fn()}/>);
});
const extras='time,.shelf-latest,.shelf-tags,.shelf-intro';

it('keeps the current chapter, progress and new badge without stale descriptions or a running clock',async()=>{
  vi.useFakeTimers({toFake:['Date','setInterval','clearInterval']});
  vi.spyOn(document,'hidden','get').mockReturnValue(false);
  await render(full);
  const card=host.querySelector('.book-open')!;
  const percent=card.querySelector('small')!.textContent;
  const bar=card.querySelector<HTMLElement>('.shelf-progress span')!.style.width;
  expect(card.querySelectorAll(extras)).toHaveLength(4);
  expect(vi.getTimerCount()).toBe(1);
  await render(basic);
  expect(card.querySelectorAll('.book-meta p')).toHaveLength(2);
  expect(card.querySelector('.shelf-byline')?.textContent).toBe('作者甲');
  expect(card.querySelector('.book-meta p:last-of-type span:not(.legado-icon)')?.textContent).toBe('出发');
  expect(card.querySelector('.book-meta small')?.textContent).toBe(percent);
  expect(card.querySelector<HTMLElement>('.shelf-progress span')?.style.width).toBe(bar);
  expect(card.querySelector('.shelf-book-type')).not.toBeNull();
  const badge=card.querySelector('h2 .shelf-unread')!;
  expect(badge.getAttribute('aria-label')).toBe('有新章节，未读 2 章');
  expect(card.getAttribute('aria-describedby')).toBe(badge.id);
  expect(card.querySelector(extras)).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
  await render({...basic,shelfUnread:false,shelfProgress:0});
  expect(card.hasAttribute('aria-describedby')).toBe(false);
  expect(card.querySelector('.shelf-progress,.book-meta small')).toBeNull();
  await render({...full,shelfShowLatestChapter:false,shelfShowTags:false});
  expect(card.querySelector('.shelf-latest,.shelf-tags')).toBeNull();
  expect(card.querySelector(':scope>.shelf-intro')?.textContent).toBe('山间游记');
  expect(card.querySelector('time')).not.toBeNull();
  expect(vi.getTimerCount()).toBe(1);
});

it('lets compact details take priority without changing the saved list or the other layouts',async()=>{
  for(const prefs of [basic,full]){
    await render({...prefs,shelfCompactDetails:true});
    expect(host.querySelector('.shelf-byline')?.textContent).toBe('作者甲•2章未读');
    expect(host.textContent).not.toContain('出发');
    expect(host.querySelector(extras)).toBeNull();
    await render(prefs);
    expect(host.textContent).toContain('出发');
    expect(host.querySelectorAll(extras)).toHaveLength(prefs.shelfShowMoreInfo?4:0);
  }
  for(const layout of ['compact','grid'] as const){
    await render({...full,layout});
    const before=host.innerHTML;
    await render({...basic,layout});
    expect(host.innerHTML).toBe(before);
  }
});

it('shows the switch for the active book list only and retains hidden choices',async()=>{
  const save=vi.fn(),option=(label:string)=>host.querySelector<HTMLInputElement>('[aria-label="'+label+'"]');
  const settings:Settings={...basic,layout:'grid',shelfGroupStyle:'folder',shelfCustomTagColors:true,
    shelfLandscapeLayout:{layout:'list',columns:3},
    shelfFolderLayouts:{portrait:{layout:'list',columns:2},landscape:{layout:'compact',columns:3}}};
  const panel=(prefs:Settings,orientation:'portrait'|'landscape')=>act(async()=>{
    root.render(<BookshelfSettings prefs={prefs} orientation={orientation} save={save} close={()=>{}}/>);
  });
  await panel(settings,'portrait');
  expect(option('显示更多信息')).toBeNull();
  await panel(settings,'landscape');
  const nested=['显示最新章节','显示标签','标签显示内容','管理标签颜色','显示书籍简介','简介行数','封面垂直居中'];
  nested.forEach(label=>expect(option(label)).toBeNull());
  expect(option('显示上次更新时间')?.checked).toBe(true);
  expect(option('显示更多信息')?.checked).toBe(false);
  await act(async()=>option('显示更多信息')!.click());
  expect(save).toHaveBeenCalledWith({...settings,shelfShowMoreInfo:true});
  await panel(save.mock.calls[0][0],'landscape');
  nested.forEach(label=>expect(option(label)).not.toBeNull());
  expect(option('简介显示在书卡下方')?.checked).toBe(true);
  expect(option('自定义标签颜色')?.checked).toBe(true);
});

it.each(['standard','horizontal'] as const)('keeps the %s folder preview and applies the switch inside the group',async shelfFolderLayout=>{
  const db=await openDB('legado-reader');
  for(const store of Array.from(db.objectStoreNames))await db.clear(store);
  db.close();
  await storage.put('settings','reader',{...basic,shelfFolderLayout,shelfGroupStyle:'folder',startPage:'books',welcomeShowTime:0});
  await storage.put('settings','bookGroups',[{id:'travel',name:'旅行',order:0,show:true,enableRefresh:true}]);
  await storage.put('books',book.id,{...book,groups:['travel']});
  await act(async()=>root.render(<App/>));
  const folder=()=>host.querySelector<HTMLButtonElement>('[aria-label="打开分组 旅行，1 本书"]');
  await vi.waitFor(async()=>{await act(async()=>{await storage.settings();});expect(folder()).not.toBeNull();});
  const preview=shelfFolderLayout==='standard'?'.group-cover':'.shelf-folder-book';
  expect(host.querySelector('.shelf-folders '+preview)).not.toBeNull();
  await act(async()=>folder()!.click());
  const card=host.querySelector('.book-open')!;
  expect(card.querySelector('.shelf-byline')?.textContent).toBe('作者甲');
  expect(card.textContent).toContain('出发');
  expect(card.querySelector(extras)).toBeNull();
  await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="返回书架文件夹"]')!.click());
  expect(folder()).not.toBeNull();
  expect(host.querySelector('.shelf-folders '+preview)).not.toBeNull();
});
