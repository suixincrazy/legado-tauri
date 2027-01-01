import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,newBook,type BookGroup} from './model';
import {shelfGroupBooks,shelfGroupIds} from './bookshelf-model';
import {ShelfFolders} from './ShelfFolders';
import {CoverNetworkContext} from './cover-network';
import {CoverSettingsContext} from './ui';
import {defaultCover} from './theme-model';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const group=(id:string,order=0):BookGroup=>({id,name:id,order,show:true,enableRefresh:true});
const groups=[{...group('Library',1),bookSort:2},group('Empty',2),{...group('Hidden'),show:false}];
const cover='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const books=['Zulu','Alpha','Delta','Beta','Gamma'].map((name,i)=>({...newBook(name,'txt',[{title:'Public',content:'Keep'}],'Author '+i),id:name,groups:['Library'],lastRead:i,added:i,order:5-i,cover}));
const prefs={...DEFAULT_SETTINGS,shelfSmartGroups:false,shelfGroupStyle:'folder' as const};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(()=>{host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();});
const render=async(overrides:Partial<Parameters<typeof ShelfFolders>[0]>={})=>act(async()=>root.render(<ShelfFolders books={books} groups={groups} prefs={prefs} filter="" open={()=>{}} {...overrides}/>));
const folder=(id:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('[data-shelf-group]')).find(button=>button.dataset.shelfGroup===id)!;

it('orders visible custom folders independently and preserves hidden-group settings',()=>{
  const before=structuredClone(groups);
  expect(shelfGroupIds(groups,prefs)).toEqual(['全部','Library','Empty']);
  expect(groups).toEqual(before);
  expect(shelfGroupIds([...groups,{...group('legado-group--1'),show:false},group('legado-group--100')],prefs)).toEqual(['Library','Empty']);
  expect(shelfGroupIds([{...group('legado-group--1'),show:false}],prefs)).toEqual(['全部']);
});
it('uses the same pinned and group-specific order for previews and the opened group without mutations',()=>{
  const input=books.map(book=>({...book,pinned:book.id==='Zulu'})),before=structuredClone(input);
  expect(shelfGroupBooks(input,'Library',groups,prefs).map(book=>book.id)).toEqual(['Zulu','Alpha','Beta','Delta','Gamma']);
  expect(input).toEqual(before);
  expect(shelfGroupBooks(input,'Library',[{...groups[0],bookSort:-1}],{...prefs,shelfSort:'manual'}).map(book=>book.id)).toEqual(['Zulu','Gamma','Beta','Delta','Alpha']);
});
it('filters by title or author and leaves the source library intact',()=>{
  expect(shelfGroupBooks(books,'Library',groups,prefs,'aLpHa').map(book=>book.id)).toEqual(['Alpha']);
  expect(shelfGroupBooks(books,'Library',groups,prefs,'AUTHOR 3').map(book=>book.id)).toEqual(['Beta']);
  expect(shelfGroupBooks(books,'Empty',groups,prefs)).toEqual([]);
  expect(shelfGroupBooks(books,'Library',groups,prefs,'missing')).toEqual([]);
});
it('uses reading-status membership for smart folders',()=>{
  const states=[{...books[0],lastRead:0,chapter:0,offset:0},{...books[1],lastRead:5,finished:false},{...books[2],finished:true}];
  expect(shelfGroupIds(groups,{...prefs,shelfSmartGroups:true}).slice(1,4)).toEqual(['未读','在读','已读']);
  expect(shelfGroupBooks(states,'未读',groups,prefs).map(book=>book.id)).toEqual(['Zulu']);
  expect(shelfGroupBooks(states,'在读',groups,prefs).map(book=>book.id)).toEqual(['Alpha']);
  expect(shelfGroupBooks(states,'已读',groups,prefs).map(book=>book.id)).toEqual(['Delta']);
});
it('shows exactly the first four previews but counts all books',async()=>{
  await render();const card=folder('Library');
  expect(card.querySelectorAll('.group-cover-composite>.cover')).toHaveLength(4);
  expect(card.getAttribute('aria-label')).toBe('打开分组 Library，5 本书');
  expect(card.querySelector('.shelf-folder-count')!.textContent).toBe('5 本书');
  expect(host.querySelector('[data-shelf-group="Hidden"]')).toBeNull();
});
it.each([1,2,3])('keeps %i available previews and identifies an empty folder',async count=>{
  await render({books:books.slice(0,count)});
  expect(folder('Library').querySelectorAll('.group-cover-composite>.cover')).toHaveLength(count);
  expect(folder('Empty').querySelector('.group-cover-composite')).toBeNull();
  expect(folder('Empty').textContent).toContain('0 本书');expect(folder('Empty').textContent).toContain('空分组');
});
it.each(['standard','horizontal'] as const)('hides %s counts in both the caption and the accessible name without changing previews',async layout=>{
  const hidden={...prefs,shelfFolderLayout:layout,shelfShowGroupBookCount:false,shelfFolderCoverCount:2};
  const open=vi.fn(),read=vi.fn();
  await render({prefs:hidden,open,read});
  expect(folder('Library').getAttribute('aria-label')).toBe('打开分组 Library');
  expect(folder('Empty').getAttribute('aria-label')).toBe('打开分组 Empty');
  expect(host.textContent).not.toContain('本书');
  expect(host.textContent).toContain('空分组');
  expect(host.querySelectorAll('.cover')).toHaveLength(layout==='horizontal'?2:4);
  await act(async()=>folder('Library').click());
  expect(open).toHaveBeenCalledWith('Library');
  if(layout==='horizontal'){
    await act(async()=>host.querySelector<HTMLButtonElement>('[data-folder-book="Alpha"]')!.click());
    expect(read).toHaveBeenCalledWith(books[1],'Library');
  }
  await render({prefs:hidden,filter:'absent'});
  expect(host.textContent).toContain('无匹配书籍');
  expect(host.textContent).not.toContain('本书');
  await render({prefs:{...hidden,shelfShowGroupBookCount:true},filter:'Alpha'});
  expect(folder('Library').getAttribute('aria-label')).toBe('打开分组 Library，1 本书');
  expect(folder('Library').textContent).toContain('1 本书');
});

it('hides counts for smart folders without hiding the matching folders or adding empty ones',async()=>{
  const settings={...prefs,shelfSmartGroups:true,shelfHideEmptyGroups:true,shelfShowGroupBookCount:false};
  await render({prefs:settings,books:[{...books[0],lastRead:0,chapter:0,offset:0}]});
  expect(folder('未读').getAttribute('aria-label')).toBe('打开分组 未读');
  expect(folder('Library').getAttribute('aria-label')).toBe('打开分组 Library');
  expect(host.querySelectorAll('[data-shelf-group]')).toHaveLength(2);
  expect(host.textContent).not.toContain('本书');
});

it('gives a valid custom cover priority while leaving its count current',async()=>{
  await render({groups:[{...groups[0],cover}]});
  expect(folder('Library').querySelector('.group-cover-composite')).toBeNull();
  expect(folder('Library').querySelector<HTMLImageElement>('.group-cover>img')!.src).toBe(cover);
  expect(folder('Library').textContent).toContain('5 本书');
});
it('recovers a broken custom cover to the current books and restores a changed valid image',async()=>{
  await render({groups:[{...groups[0],cover}]});
  await act(async()=>folder('Library').querySelector('img')!.dispatchEvent(new Event('error')));
  expect(folder('Library').querySelectorAll('.group-cover-composite>.cover')).toHaveLength(4);
  expect(folder('Library').querySelector('[role=img]')!.getAttribute('aria-label')).toContain('无法显示');
  await render({groups:[{...groups[0],cover:cover+'new'}]});expect(folder('Library').querySelector('.group-cover>img')).not.toBeNull();
});
it('does not load remote custom group images',async()=>{
  await render({groups:[{...groups[0],cover:'https://fixture.test/group.png'}]});
  expect(folder('Library').querySelector('.group-cover>img')).toBeNull();
  expect(folder('Library').querySelectorAll('.group-cover-composite>.cover')).toHaveLength(4);
});
it('updates filtered counts and previews and distinguishes no matches from an empty group',async()=>{
  await render({filter:'ALPHA'});expect(folder('Library').textContent).toContain('1 本书');expect(folder('Library').querySelectorAll('.cover')).toHaveLength(1);
  await render({filter:'absent'});expect(folder('Library').textContent).toContain('0 本书');expect(folder('Library').textContent).toContain('无匹配书籍');
});
it('opens the exact group ID even when names collide with a smart group',async()=>{
  const open=vi.fn();await render({groups:[{...group('custom'),name:'未读'}],prefs:{...prefs,shelfSmartGroups:true},open});
  await act(async()=>folder('custom').click());expect(open).toHaveBeenLastCalledWith('custom');
  await act(async()=>folder('未读').click());expect(open).toHaveBeenLastCalledWith('未读');
});
it('reflects membership and cover changes immediately without caching an old composition',async()=>{
  await render();await render({books:books.filter(book=>book.id==='Zulu'),groups:[{...groups[0],cover:''}]});
  expect(folder('Library').textContent).toContain('1 本书');expect(folder('Library').querySelectorAll('.cover')).toHaveLength(1);
  await render({books:[]});expect(folder('Library').querySelector('.group-cover-composite')).toBeNull();
});
it('honors the configured default book cover for miniature previews',async()=>{
  await act(async()=>root.render(<CoverNetworkContext.Provider value={{onlyWifi:true,connection:{online:false,wifi:false}}}><CoverSettingsContext.Provider value={{...defaultCover,useDefault:true,night:false}}><ShelfFolders books={[{...books[0],cover:'https://fixture.test/book.png'}]} groups={groups} prefs={prefs} filter="" open={()=>{}}/></CoverSettingsContext.Provider></CoverNetworkContext.Provider>));
  expect(folder('Library').querySelector('img')).toBeNull();expect(folder('Library').querySelector('.cover-lettering')).not.toBeNull();
});
