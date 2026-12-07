import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {BookSearch} from './BookSearch';
import {SearchResultButton} from './SearchResultPreview';
import {Modal} from './ui';
import {loadOnlineBook,searchSource} from './sources';
import {newBook,type Book,type Source,type SearchResult} from './model';
import * as storage from './storage';
import fixture from '../scripts/fixtures/search-result-preview.json';

vi.mock('./sources',()=>({searchSource:vi.fn(),loadOnlineBook:vi.fn()}));
vi.mock('./ui',async()=>({...await vi.importActual<typeof import('./ui')>('./ui'),Cover:()=>null}));
const sources:Source[]=fixture.sources.map(s=>({bookSourceUrl:'https://example.com/'+s.id,bookSourceName:s.name,customOrder:s.order}));
const rows=(source:Source):SearchResult[]=>fixture.sources.find(s=>source.bookSourceUrl.endsWith('/'+s.id))!.rows.map(row=>({...row,url:'https://example.com'+row.url,sourceUrl:source.bookSourceUrl,sourceName:source.bookSourceName,intro:fixture.intro}));
const loaded=(result:SearchResult):Book=>({...newBook(result.name,'online',[{title:'Public chapter',url:result.url+'/chapter'}],result.author),url:result.url,sourceUrl:result.sourceUrl,intro:result.intro});
let host:HTMLElement,root:ReturnType<typeof createRoot>;const choose=vi.fn(),added=vi.fn();
const preview=()=>host.querySelector<HTMLElement>('.search-result-preview')!;
async function click(label:string,scope:ParentNode=host){await act(async()=>{const b=[...scope.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent===label||b.getAttribute('aria-label')===label);expect(b,'missing '+label).toBeDefined();b!.click();});}
async function mount(extra:Partial<Parameters<typeof BookSearch>[0]>={}){await act(async()=>root.render(<Modal title="搜索" close={()=>{}} toolbarId="search-toolbar"><BookSearch sources={sources} books={[]} prefill={fixture.query} manage={()=>{}} choose={choose} open={()=>{}} notify={()=>{}} onAdded={added} {...extra}/></Modal>));await vi.waitFor(async()=>{await act(async()=>{});expect(host.querySelector('form')).not.toBeNull();});await click('开始搜索');}
async function context(node=host.querySelector('.original-search-result')!){await act(async()=>node.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})));}
async function candidate(value:number){await act(async()=>{const select=preview().querySelector('select')!;select.value=String(value);select.dispatchEvent(new Event('change',{bubbles:true}));});}
async function snapshot(){const d=await storage.backupData();d.created='public';return d;}
beforeEach(async()=>{(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;for(const book of await storage.all<Book>('books'))await storage.remove('books',book.id);for(const key of ['searchLayout','searchHistory','searchOptions'])await storage.remove('settings',key);for(const source of sources){await storage.put('sources',source.bookSourceUrl,source);await storage.remove('sourceState',source.bookSourceUrl);}await storage.put('settings','searchOptions',fixture.options);await storage.put('settings','searchHistory',fixture.history);host=document.createElement('div');document.body.append(host);root=createRoot(host);choose.mockReset();added.mockReset();vi.mocked(searchSource).mockReset().mockImplementation(async source=>rows(source));vi.mocked(loadOnlineBook).mockReset().mockImplementation(async result=>loaded(result));});
afterEach(async()=>{vi.useRealTimers();await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;});

it('previews existing metadata as plain text without requests or writes, and selects the exact alternate candidate',async()=>{
 await mount();const before=await snapshot();await context();expect(preview().textContent).toContain('Second & final paragraph.');expect(preview().querySelector('img,script')).toBeNull();expect(preview().textContent).toContain('12万字');expect(preview().querySelectorAll('option')).toHaveLength(3);expect(loadOnlineBook).not.toHaveBeenCalled();await candidate(1);await click('书籍详情',preview());expect(choose.mock.calls[0][0].url).toBe('https://example.com/book/alpha-other');expect(await snapshot()).toEqual(before);expect(searchSource).toHaveBeenCalledTimes(2);
});
it('opens from source cards and the single-source panel and closes back without losing results',async()=>{
 await mount();await click('搜索菜单');await click('按书源分组');await context(host.querySelectorAll('.search-source-card')[1]);expect(preview().querySelector('select')).toBeNull();await click('书籍详情',preview());expect(choose.mock.calls[0][0].url).toContain('alpha-other');await click('查看书源结果 Alpha Public');const sheet=host.querySelector('.search-source-overlay')!;await context(sheet.querySelector('.original-search-result')!);await click('关闭预览',preview());expect(sheet.querySelectorAll('.original-search-result')).toHaveLength(2);expect(searchSource).toHaveBeenCalledTimes(3);
});
it('adds only the selected candidate, keeps same-title copies, prevents repeated addition and survives own restore',async()=>{
 const existing={...loaded(rows(sources[0])[0]),chapter:0,note:'Keep',lastRead:21};await storage.saveBook(existing);await mount({books:[existing]});await context();expect([...preview().querySelectorAll('button')].find(b=>b.textContent==='已在书架')?.disabled).toBe(true);await candidate(1);const before=await snapshot();await click('加入书架',preview());await vi.waitFor(()=>expect(added).toHaveBeenCalledTimes(1));const after=await snapshot(),fresh=after.books.find(b=>b.id!==existing.id)!;expect(fresh.url).toContain('alpha-other');expect(after.books.find(b=>b.id===existing.id)).toEqual(existing);expect(after.books).toHaveLength(2);after.books=before.books;expect(after).toEqual(before);await click('已在书架',preview());expect(loadOnlineBook).toHaveBeenCalledTimes(1);const saved=await snapshot();await storage.remove('books',fresh.id);await storage.restoreData(saved);expect(await snapshot()).toEqual(saved);
});
it('aborts a pending addition on close, discards late success and isolates script-state mutations',async()=>{
 let release!:(book:Book)=>void;vi.mocked(loadOnlineBook).mockImplementation((result,_source,execution)=>{execution!.session!.state!.changed={value:'temporary'};return new Promise(resolve=>{release=resolve;});});await mount();await context();const before=await snapshot();await click('加入书架',preview());await vi.waitFor(()=>expect(loadOnlineBook).toHaveBeenCalledTimes(1));const signal=vi.mocked(loadOnlineBook).mock.calls[0][2]!.signal!;await click('取消加入',preview());expect(signal.aborted).toBe(true);await act(async()=>release(loaded(rows(sources[0])[0])));expect(added).not.toHaveBeenCalled();expect(await snapshot()).toEqual(before);
});
it('keeps failure retryable with zero writes and rejects a source changed during loading',async()=>{
 vi.mocked(loadOnlineBook).mockRejectedValueOnce(Error('Public unavailable'));await mount();await context();const before=await snapshot();await click('加入书架',preview());await vi.waitFor(()=>expect(preview().textContent).toContain('Public unavailable'));expect(await snapshot()).toEqual(before);vi.mocked(loadOnlineBook).mockImplementationOnce(async result=>{await storage.put('sources',sources[0].bookSourceUrl,{...sources[0],bookSourceName:'Changed'});return loaded(result);});await click('加入书架',preview());await vi.waitFor(()=>expect(preview().textContent).toContain('书源已变化'));expect(await storage.all('books')).toEqual([]);expect(added).not.toHaveBeenCalled();
});
it('does not offer addition in a change-source picker and restores focus on keyboard dismissal',async()=>{
 await mount({canAdd:false});const row=host.querySelector<HTMLButtonElement>('.original-search-result')!;row.focus();await act(async()=>row.dispatchEvent(new KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true,cancelable:true})));expect(preview().textContent).not.toContain('加入书架');await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));expect(preview()).toBeNull();expect(document.activeElement).toBe(row);expect(choose).not.toHaveBeenCalled();
});
it('long press previews once and movement/cancellation suppress activation without blocking later keyboard clicks',async()=>{
 vi.useFakeTimers();const open=vi.fn(),peek=vi.fn();await act(async()=>root.render(<SearchResultButton className="public" choose={open} preview={peek}>Public</SearchResultButton>));const button=host.querySelector('button')!;
 const pointer=async(type:string,x=10,y=10,primary=true)=>act(async()=>{const event=new Event(type,{bubbles:true});Object.assign(event,{button:0,pointerId:1,clientX:x,clientY:y,isPrimary:primary});button.dispatchEvent(event);});
 await pointer('pointerdown');await act(async()=>vi.advanceTimersByTime(501));expect(peek).toHaveBeenCalledTimes(1);await pointer('pointerup');await act(async()=>button.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1})));expect(open).not.toHaveBeenCalled();
 await pointer('pointerdown');await pointer('pointermove',35,10);await act(async()=>vi.advanceTimersByTime(600));await pointer('pointerup',35,10);await act(async()=>button.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1})));expect(peek).toHaveBeenCalledTimes(1);expect(open).not.toHaveBeenCalled();
 await pointer('pointerdown');await pointer('pointercancel');await act(async()=>vi.advanceTimersByTime(600));expect(peek).toHaveBeenCalledTimes(1);await act(async()=>button.click());expect(open).toHaveBeenCalledTimes(1);
});
