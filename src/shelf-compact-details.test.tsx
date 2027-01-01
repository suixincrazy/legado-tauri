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
  id:'trip',groups:['travel'],offset:.25,latestChapterTime:Date.now()-60_000,hasNewChapters:true,
  intro:'山间游记',userTags:'风景'};
const full:Settings={...DEFAULT_SETTINGS,shelfShowTags:true,shelfShowIntro:true,shelfIntroBelow:true,
  shelfUpdateTime:true,shelfListCoverWidth:96,shelfProgress:2,shelfShowBookType:true};
const brief={...full,shelfCompactDetails:true};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(()=>{
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{
  await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.useRealTimers();
});
const render=(prefs:Settings,books=[book])=>act(async()=>{
  root.render(<Bookshelf books={books} prefs={prefs} open={vi.fn()} detail={vi.fn()} reorder={vi.fn()}/>);
});
const descriptions=(card:Element)=>card.getAttribute('aria-describedby')!.split(' ').map(id=>{
  const el=document.getElementById(id)!;
  expect(card.contains(el)).toBe(true);
  return el.getAttribute('aria-label')||el.textContent;
});

it('hides chapter rows and optional metadata together, stops the clock and restores the original details',async()=>{
  vi.useFakeTimers({toFake:['Date','setInterval','clearInterval']});
  vi.spyOn(document,'hidden','get').mockReturnValue(false);
  await render(full);
  const card=host.querySelector('.book-open')!;
  const expanded=()=>{
    expect(card.textContent).toContain('出发');
    expect(card.querySelector('.shelf-latest')?.textContent).toBe('抵达');
    expect(card.querySelector(':scope>.shelf-intro')?.textContent).toBe('山间游记');
    expect(card.querySelector('.shelf-tags')?.textContent).toContain('风景');
    expect(card.querySelector('time')).not.toBeNull();
    expect(descriptions(card)).toContain('有新章节，未读 2 章');
    expect(vi.getTimerCount()).toBe(1);
  };
  expanded();
  const bar=card.querySelector<HTMLElement>('.shelf-progress span')!.style.width;
  await render(brief);
  expect(card.querySelectorAll('.book-meta p')).toHaveLength(1);
  expect(card.querySelector('.shelf-author')?.textContent).toBe('作者甲•2章未读');
  expect(card.textContent).not.toContain('出发');
  expect(card.querySelector('time,.shelf-tags,.shelf-latest,.shelf-intro,.book-meta small')).toBeNull();
  expect(descriptions(card)).toEqual(['作者甲•2章未读','有新章节']);
  expect(card.querySelector('h2 .shelf-unread[data-new]')?.textContent).toBe('2');
  expect(card.querySelector('.shelf-book-type')).not.toBeNull();
  expect(card.querySelector<HTMLElement>('.shelf-progress span')?.style.width).toBe(bar);
  expect(vi.getTimerCount()).toBe(0);
  await render(full);expanded();
});

it('counts unread chapters even with badges off and shows zero for finished books and the last chapter',async()=>{
  await render({...brief,shelfUnread:false},[book,{...book,id:'done',finished:true},{...book,id:'last',chapter:2}]);
  const cards=Array.from(host.querySelectorAll('.book-open'));
  expect(cards.map(c=>c.querySelector('.shelf-unread-summary')?.textContent)).toEqual(['2章未读','0章未读','0章未读']);
  expect(host.querySelector('.shelf-unread')).toBeNull();
  expect(cards.map(c=>descriptions(c))).toEqual([['作者甲•2章未读'],['作者甲•0章未读'],['作者甲•0章未读']]);
});

it('uses the active book layout, independently of a folder list and the other orientation',async()=>{
  const save=vi.fn(),toggle=()=>host.querySelector<HTMLInputElement>('[aria-label="精简详情"]');
  const settings:Settings={...full,layout:'grid',shelfGroupStyle:'folder',shelfLandscapeLayout:{layout:'list',columns:3},
    shelfFolderLayouts:{portrait:{layout:'list',columns:2},landscape:{layout:'compact',columns:3}}};
  for(const orientation of ['portrait','landscape'] as const){
    await act(async()=>root.render(<BookshelfSettings prefs={settings} orientation={orientation} save={save} close={()=>{}}/>));
    if(orientation==='portrait')expect(toggle()).toBeNull();
    else{
      expect(toggle()?.checked).toBe(false);
      await act(async()=>toggle()!.click());
      expect(save).toHaveBeenCalledWith({...settings,shelfCompactDetails:true});
    }
  }
  await render({...brief,layout:'compact'});
  expect(host.querySelector('.shelf-author')?.textContent).toContain('出发');
  expect(host.querySelector('.shelf-latest')?.textContent).toBe('抵达');
  expect(host.querySelector('time')).not.toBeNull();
  await render({...brief,layout:'grid'});
  expect(host.querySelector('.shelf-author')).toBeNull();
  expect(host.querySelector('.shelf-cover .shelf-unread')?.textContent).toBe('2');
});

it.each(['standard','horizontal'] as const)('preserves %s folder previews and shows the summary inside the folder',async shelfFolderLayout=>{
  const db=await openDB('legado-reader');
  for(const store of Array.from(db.objectStoreNames))await db.clear(store);
  db.close();
  await storage.put('settings','reader',{...brief,shelfFolderLayout,shelfGroupStyle:'folder',startPage:'books',welcomeShowTime:0});
  await storage.put('settings','bookGroups',[{id:'travel',name:'旅行',order:0,show:true,enableRefresh:true}]);
  await storage.put('books',book.id,book);
  await act(async()=>root.render(<App/>));
  const group=()=>host.querySelector<HTMLButtonElement>('[aria-label="打开分组 旅行，1 本书"]');
  await vi.waitFor(async()=>{await act(async()=>{await storage.settings();});expect(group()).not.toBeNull();});
  const preview=shelfFolderLayout==='standard'?'.group-cover':'.shelf-folder-book';
  expect(host.querySelector('.shelf-folders '+preview)).not.toBeNull();
  await act(async()=>group()!.click());
  expect(host.querySelector('.shelf-folders')).toBeNull();
  expect(host.querySelector('.shelf-author')?.textContent).toBe('作者甲•2章未读');
  expect(host.querySelector('time,.shelf-intro,.shelf-latest,.shelf-tags')).toBeNull();
  await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="返回书架文件夹"]')!.click());
  expect(group()).not.toBeNull();
  expect(host.querySelector('.shelf-folders '+preview)).not.toBeNull();
});
