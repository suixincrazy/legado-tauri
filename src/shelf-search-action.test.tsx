import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import App from './App';
import {newBook,type Book} from './model';
import * as storage from './storage';
import * as sources from './sources';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const source={bookSourceName:'示例来源',bookSourceUrl:'https://catalog.test'};
const sample=(id:string,name:string):Book=>({...newBook(name,'online',[{title:'甲'},{title:'乙'}]),
  id,groups:['sample'],chapter:1,sourceUrl:source.bookSourceUrl,url:source.bookSourceUrl+'/'+id});
const match=sample('match','青山');
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
const action=()=>host.querySelector<HTMLButtonElement>('.shelf-search-button')!;
const toggle=()=>act(async()=>action().click());
const field=()=>host.querySelector<HTMLInputElement>('input[aria-label="筛选书架"]')!;
const visible=()=>Array.from(host.querySelectorAll<HTMLElement>('.bookshelf [data-book-id]'),el=>el.dataset.bookId).sort();
const fill=(value:string)=>act(async()=>{
  const input=field();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
  input.dispatchEvent(new Event('input',{bubbles:true}));
});
const key=(key:string,options:KeyboardEventInit={})=>act(async()=>{
  field().dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...options}));
});
beforeEach(async()=>{
  const db=await openDB('legado-reader');
  for(const name of Array.from(db.objectStoreNames))await db.clear(name);
  db.close();
  await storage.put('settings','bookGroups',[{id:'sample',name:'示例组',order:0,show:true,enableRefresh:true,onlyUpdateRead:true}]);
  await storage.put('sources',source.bookSourceUrl,source);
  for(const book of [match,sample('other','流水'),{...sample('blocked','青山停更'),canUpdate:false},
    {...sample('unread','青山未读'),chapter:0},{...sample('outside','组外青山'),groups:[]}]){
    await storage.put('books',book.id,book);
  }
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();});

async function openGroup(showShelfStatus=false){
  await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',showShelfStatus,shelfSearchFirst:false});
  await act(async()=>root.render(<App/>));
  const group=()=>host.querySelector<HTMLButtonElement>('[data-shelf-group="sample"]');
  await vi.waitFor(async()=>{await act(async()=>{await storage.settings();});expect(group()).not.toBeNull();});
  await act(async()=>group()!.click());
}

it('updates only eligible books in the open group matching the temporary filter',async()=>{
  const load=vi.spyOn(sources,'loadOnlineBook').mockResolvedValue({...match,chapters:[...match.chapters,{title:'丙'}]});
  await openGroup();await toggle();await fill('青山');
  expect(visible()).toEqual(['blocked','match','unread']);
  await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="更多选项"]')!.click());
  await act(async()=>Array.from(host.querySelectorAll<HTMLButtonElement>('.overflow-menu button')).find(b=>b.textContent==='更新目录')!.click());
  await vi.waitFor(async()=>{
    await act(async()=>{await storage.settings();});
    expect(host.querySelector('.toast')?.textContent).toBe('已更新 1 本');
  });
  expect(load.mock.calls.map(([result])=>result.url)).toEqual([match.url]);
  expect((await storage.get<Book>('books','match'))?.chapters).toHaveLength(3);
  expect(field().value).toBe('青山');
});

it('shares a single filter with shelf statistics and handles Escape before folder navigation',async()=>{
  await openGroup(true);await fill('流水');await toggle();
  expect(host.querySelectorAll('input[aria-label="筛选书架"]')).toHaveLength(1);
  expect(field().closest('.shelf-filter-bar')).not.toBeNull();
  expect(document.activeElement).toBe(field());
  expect(field().value).toBe('流水');
  expect(visible()).toEqual(['other']);
  await fill('青山');await key('Escape');
  expect(host.querySelector('.shelf-filter-bar')).toBeNull();
  expect(host.querySelector('.shelf-folder-back')?.textContent).toBe('示例组');
  expect(host.querySelectorAll('input[aria-label="筛选书架"]')).toHaveLength(1);
  expect(field().value).toBe('');
  expect(visible()).toEqual(['blocked','match','other','unread']);
  expect(document.activeElement).toBe(action());
});

it('ignores blank and composing Enter, then prefills a trimmed query without starting a search',async()=>{
  const search=vi.spyOn(sources,'searchSource').mockResolvedValue([]);
  await openGroup();await toggle();
  await fill('  ');await key('Enter');
  expect(host.querySelector('.book-search-page')).toBeNull();
  await fill('  青山  ');await key('Enter',{isComposing:true});
  expect(host.querySelector('.book-search-page')).toBeNull();
  await key('Enter',{keyCode:229});
  expect(host.querySelector('.book-search-page')).toBeNull();
  await key('Enter');
  await vi.waitFor(async()=>{
    await act(async()=>{await storage.settings();});
    expect(host.querySelector<HTMLInputElement>('#search-toolbar input')?.value).toBe('青山');
  });
  expect(search).not.toHaveBeenCalled();
  expect(await storage.preference('searchHistory',[])).toEqual([]);
});
