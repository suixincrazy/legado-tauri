import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import App from './App';
import {newBook} from './model';
import * as storage from './storage';
import * as sources from './sources';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const source={bookSourceName:'示例目录',bookSourceUrl:'https://catalog.test'};
const book=(id:string,name:string,group:string)=>({...newBook(name,'online',[{title:'第一章'},{title:'第二章'}]),
  chapter:1,id,groups:[group],sourceUrl:source.bookSourceUrl,url:source.bookSourceUrl+'/'+id});
const hidden=book('hidden','山间','travel');
const groups=[
  {id:'legado-group--1',name:'所有书',show:false},
  {id:'poems',name:'诗集',show:true},
  {id:'travel',name:'游记',show:false,onlyUpdateRead:true},
  {id:'legado-group--100',name:'保留组',show:false},
  {id:'empty',name:'空分组',show:true},
  {id:'fiction',name:'小说',show:true},
].map((g,order)=>({...g,order,enableRefresh:true}));
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
const trigger=()=>host.querySelector<HTMLButtonElement>('[aria-label="更多分组"]')!;
const menuItems=()=>Array.from(host.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]'));
const tab=()=>host.querySelector('.shelf-tabs [aria-selected=true]')?.textContent;
const cards=()=>Array.from(host.querySelectorAll<HTMLElement>('.bookshelf [data-book-id]'),n=>n.dataset.bookId).sort();
const field=()=>host.querySelector<HTMLInputElement>('.shelf-filter-bar input')!;
const click=(el:HTMLElement)=>act(async()=>el.click());
const choose=async(name:string)=>{
  await click(trigger());
  await click(menuItems().find(item=>item.textContent===name)!);
};
const key=(key:string)=>act(async()=>{
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
});
const back=()=>act(async()=>{expect(window.dispatchEvent(new Event('legado-back',{cancelable:true}))).toBe(false);});
beforeEach(async()=>{
  const db=await openDB('legado-reader');
  for(const store of Array.from(db.objectStoreNames))await db.clear(store);
  db.close();
  await storage.put('settings','bookGroups',groups);
  await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'tabs',shelfHideEmptyGroups:true,
    shelfShowGroupMenu:true,shelfSearchFirst:false});
  await storage.put('sources',source.bookSourceUrl,source);
  for(const row of [book('poem','山行','poems'),book('novel','归途','fiction'),hidden,
    {...book('unread','山水','travel'),chapter:0},book('other','远方','travel')]){
    await storage.put('books',row.id,row);
  }
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
  await act(async()=>root.render(<App/>));
  await vi.waitFor(async()=>{await act(async()=>{await storage.settings();});expect(tab()).toBe('诗集');});
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();});

it('keeps extra groups out of the tabs, preserves a filter and returns to the last visible tab',async()=>{
  await click(trigger());
  expect(menuItems().map(item=>item.textContent)).toEqual(['诗集','小说']);
  expect(document.activeElement).toBe(menuItems()[0]);
  await key('ArrowUp');expect(document.activeElement).toBe(menuItems()[1]);
  await click(menuItems()[1]);
  expect(tab()).toBe('小说');expect(cards()).toEqual(['novel']);
  await click(host.querySelector('.shelf-search-button')!);
  await click(trigger());
  expect(menuItems().map(item=>item.textContent)).toEqual(['诗集','小说','所有书','游记']);
  await key('End');expect(document.activeElement).toBe(menuItems()[3]);
  await click(menuItems()[3]);
  expect(tab()).toBe('小说');expect(cards()).toEqual(['hidden','other','unread']);
  await click(trigger());await back();
  expect(document.activeElement).toBe(trigger());
  expect(host.querySelector('#shelf-filter-group')?.textContent).toBe('游记');
  await choose('所有书');expect(cards()).toHaveLength(5);
  await back();expect(field()).toBeNull();expect(tab()).toBe('小说');expect(cards()).toEqual(['novel']);
  expect(await storage.get('settings','bookGroups')).toEqual(groups);
});

it('applies the temporary group and its own update rules until a visible tab is chosen',async()=>{
  const load=vi.spyOn(sources,'loadOnlineBook').mockResolvedValue({...hidden,chapters:[...hidden.chapters,{title:'第三章'}]});
  await click(host.querySelector('.shelf-search-button')!);
  await act(async()=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field(),'山');
    field().dispatchEvent(new Event('input',{bubbles:true}));
  });
  await choose('游记');expect(cards()).toEqual(['hidden','unread']);
  await click(host.querySelector('[aria-label="更多选项"]')!);
  await click(Array.from(host.querySelectorAll<HTMLButtonElement>('.overflow-menu button')).find(b=>b.textContent==='更新目录')!);
  await vi.waitFor(async()=>{
    await act(async()=>{await storage.settings();});
    expect(host.querySelector('.toast')?.textContent).toBe('已更新 1 本');
  });
  expect(load.mock.calls.map(([result])=>result.url)).toEqual([hidden.url]);
  await click(trigger());await key('Escape');
  expect(field().value).toBe('山');expect(document.activeElement).toBe(trigger());
  await click(host.querySelector('.shelf-tabs [aria-selected=true]')!);
  expect(host.querySelector('#shelf-filter-group')).toBeNull();
  expect(field().value).toBe('山');expect(cards()).toEqual(['poem']);
});
