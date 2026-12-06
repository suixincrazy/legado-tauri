import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {BookSearch} from './BookSearch';
import {searchSource} from './sources';
import {defaultSearchOptions} from './search-model';
import {newBook,type Book,type ReadingRecord,type Source} from './model';
import * as storage from './storage';
import fixture from '../scripts/fixtures/search-indicators.json';

vi.mock('./sources',()=>({searchSource:vi.fn()}));
vi.mock('./ui',()=>({Cover:()=>null}));
let host:HTMLElement,toolbar:HTMLElement,root:ReturnType<typeof createRoot>,books:Book[],records:ReadingRecord[];
const sources:Source[]=Object.keys(fixture.results).map(name=>({bookSourceUrl:'https://public.test/'+name,bookSourceName:name}));
const status=()=>Object.fromEntries([...host.querySelectorAll('.original-search-result')].map(row=>[row.querySelector('h3>span')?.textContent,row.querySelector('[role="img"]')?.getAttribute('aria-label')||null]));
async function render(){await act(async()=>root.render(<BookSearch sources={sources} books={books} records={records} prefill="Public" manage={()=>{}} choose={()=>{}} open={()=>{}} notify={()=>{}}/>));await vi.waitFor(async()=>{await act(async()=>{});expect(toolbar.querySelector('form')).not.toBeNull();});}
async function click(label:string){await act(async()=>{const button=[...document.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label);expect(button).toBeDefined();button!.click();});}
beforeEach(async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;host=document.createElement('div');toolbar=document.createElement('div');toolbar.id='search-toolbar';document.body.append(host,toolbar);root=createRoot(host);
 books=fixture.books.map(b=>({...newBook(b.name,'online',[],b.author),...b,url:b.url?'https://public.test'+b.url:undefined}));records=fixture.records.map(r=>({started:1,seconds:10,chapter:'',...r}));
 await storage.put('settings','searchOptions',defaultSearchOptions);await storage.put('settings','searchHistory',[]);
 vi.mocked(searchSource).mockImplementation(async source=>fixture.results[source.bookSourceName as keyof typeof fixture.results].map(row=>({...row,url:source.bookSourceUrl+'/'+row.id,sourceUrl:source.bookSourceUrl,sourceName:source.bookSourceName})));
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();toolbar.remove();vi.resetAllMocks();delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;});
it('shows separate accessible shelf/history indicators and persists only the history-marker preference',async()=>{
 await render();await click('开始搜索');expect(status()).toEqual({'Shelf Public':'已在书架','Alias Public':'已在书架','Blank Public':'已在书架','Read Public':'有阅读记录','Old Public':'有阅读记录','Edited Public':'有阅读记录','Different Public':null,'Unseen Public':null});
 const before=await storage.backupData();await click('搜索菜单');await act(async()=>{const input=[...host.querySelectorAll('label')].find(n=>n.textContent==='标记已读书籍')!.querySelector('input')!;input.click();});
 expect(Object.values(status()).filter(v=>v==='已在书架')).toHaveLength(3);expect(Object.values(status())).not.toContain('有阅读记录');
 const after=await storage.backupData();after.created=before.created;after.managerPreferences.searchOptions=before.managerPreferences.searchOptions;expect(after).toEqual(before);
 expect(await storage.preference('searchOptions',defaultSearchOptions)).toEqual({...defaultSearchOptions,markRead:false});
 await act(async()=>root.render(<span/>));await render();await click('开始搜索');expect(Object.values(status())).not.toContain('有阅读记录');
});
it('updates retained search results when books or records change without another request or writes',async()=>{
 await render();await click('开始搜索');const requests=vi.mocked(searchSource).mock.calls.length,before=await storage.backupData();
 books=books.filter(b=>b.id!=='shelf');await render();expect(status()['Shelf Public']).toBe('有阅读记录');
 records=records.filter(r=>r.id!=='shelf-record');await render();expect(status()['Shelf Public']).toBeNull();
 records=records.map(r=>r.id==='read-record'?{...r,display:{name:'Unseen Public',author:'Writer'}}:r);await render();expect(status()['Read Public']).toBeNull();expect(status()['Unseen Public']).toBe('有阅读记录');
 records=[];await render();expect(Object.values(status())).not.toContain('有阅读记录');expect(status()['Alias Public']).toBe('已在书架');
 expect(vi.mocked(searchSource).mock.calls).toHaveLength(requests);const after=await storage.backupData();after.created=before.created;expect(after).toEqual(before);
});
