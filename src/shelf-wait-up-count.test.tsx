import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import App from './App';
import {newBook,type Book} from './model';
import * as storage from './storage';
import * as sources from './sources';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const source={bookSourceName:'示例来源',bookSourceUrl:'https://catalog.test'};
const sample=(id:string):Book=>({...newBook(id,'online',[{title:'甲'},{title:'乙'}]),id,groups:['sample'],
  sourceUrl:source.bookSourceUrl,url:source.bookSourceUrl+'/'+id,chapter:1});
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
const button=(text:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===text||b.getAttribute('aria-label')===text)!;
const click=async(label:string)=>act(async()=>button(label).click());
const count=()=>host.querySelector('.toolbar .shelf-update-count');
const update=async()=>{await click('更多选项');await click('更新目录');};
const settle=async()=>vi.waitFor(async()=>{
  await act(async()=>{await storage.settings();});
  expect(host.querySelector('.busy')).toBeNull();
});
beforeEach(async()=>{
  const db=await openDB('legado-reader');
  for(const name of Array.from(db.objectStoreNames))await db.clear(name);
  db.close();
  await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfSort:'name',showShelfStatus:true});
  await storage.put('settings','bookGroups',[{id:'sample',name:'示例组',show:true,onlyUpdateRead:true,order:0,enableRefresh:true}]);
  await storage.put('sources',source.bookSourceUrl,source);
  for(const book of [sample('matchA'),sample('matchB'),sample('other'),{...sample('matchC'),chapter:0},
    {...sample('matchD'),canUpdate:false},{...sample('matchE'),url:undefined},{...sample('matchF'),sourceUrl:'https://missing.test'},
    {...sample('matchG'),kind:'txt' as const},{...sample('matchH'),groups:[]}]){
    await storage.put('books',book.id,book);
  }
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
  await act(async()=>root.render(<App/>));
  await vi.waitFor(async()=>{await act(async()=>{await storage.settings();});expect(button('示例组')).toBeDefined();});
  await click('示例组');
  await act(async()=>{
    const field=host.querySelector<HTMLInputElement>('[aria-label="筛选书架"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,'match');
    field.dispatchEvent(new Event('input',{bubbles:true}));
  });
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();});

function pending<T>(){
  let resolve!:(value:T)=>void,reject!:(error:Error)=>void;
  const promise=new Promise<T>((ok,fail)=>{resolve=ok;reject=fail;});
  return {promise,resolve,reject};
}
const enable=async()=>{
  await click('更多选项');await click('书架布局');
  const toggle=host.querySelector<HTMLInputElement>('[aria-label="显示等待更新数量"]')!;
  expect(toggle.checked).toBe(false);
  await act(async()=>toggle.click());await click('确定');
};

it('counts only runnable books in the selected group and filter, including the active request',async()=>{
  const first=pending<Book>(),second=pending<Book>();
  const request=vi.spyOn(sources,'loadOnlineBook').mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  await enable();await update();
  expect(count()?.textContent).toBe('(2)');
  expect(count()?.getAttribute('aria-label')).toBe('目录更新还剩 2 本');
  expect(request.mock.calls.map(c=>c[0].name)).toEqual(['matchA']);
  expect(host.querySelector('.shelf-tabs .selected')?.textContent).toBe('示例组');
  await click('更多选项');expect(button('更新目录').disabled).toBe(true);await click('关闭菜单');
  await act(async()=>first.reject(Error('目录加载失败')));
  expect(count()?.textContent).toBe('(1)');
  expect(request.mock.calls.map(c=>c[0].name)).toEqual(['matchA','matchB']);
  await act(async()=>second.resolve(sample('matchB')));
  await settle();
  expect(count()).toBeNull();
  expect(host.querySelector('.toast')?.textContent).toContain('已更新 1 本；matchA');
  expect(host.querySelector('.shelf-tabs .selected')?.textContent).toBe('示例组');
});

it('limits the sorted group before skipping local, missing, disabled and unread books without backfilling',async()=>{
  const one=pending<Book>();
  const request=vi.spyOn(sources,'loadOnlineBook').mockResolvedValue(sample('matchA'));
  await enable();
  const limit=async(n:number)=>{
    await click('更多选项');await click('书架布局');
    const slider=host.querySelector<HTMLInputElement>('[aria-label="书架更新数量限制"]')!;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(slider,String(n));
      slider.dispatchEvent(new Event('input',{bubbles:true}));
    });
    expect(slider.getAttribute('aria-valuetext')).toBe(n?n+' 本':'无限制');
    await click('确定');
  };
  await click('更多选项');await click('书架布局');
  await act(async()=>{
    const direction=host.querySelector<HTMLSelectElement>('[aria-label="排序方向"]')!;
    direction.value='desc';direction.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await click('确定');
  await limit(5);await update();await settle();
  expect(request).not.toHaveBeenCalled();
  expect(count()).toBeNull();
  expect(host.querySelector('.toast')?.textContent).toBe('已更新 0 本');
  await limit(6);
  request.mockReturnValueOnce(one.promise);
  await update();
  expect(count()?.textContent).toBe('(1)');
  expect(request.mock.calls.map(c=>c[0].name)).toEqual(['matchB']);
  await act(async()=>one.reject(Error('目录加载失败')));await settle();
  expect(request).toHaveBeenCalledTimes(1);
  expect(count()).toBeNull();
  await limit(0);await update();await settle();
  expect(request.mock.calls.map(c=>c[0].name)).toEqual(['matchB','matchB','matchA']);
});

it('distinguishes new chapters from older unread chapters and keeps the marker after a failed recheck',async()=>{
  const updated={...sample('matchA'),chapters:[...sample('matchA').chapters,{title:'丙'}]};
  const request=vi.spyOn(sources,'loadOnlineBook').mockResolvedValueOnce(updated).mockResolvedValueOnce(sample('matchB'));
  const unread=(id:string)=>host.querySelector('[data-book-id="'+id+'"] .shelf-unread');
  const toggle=async(name:string)=>{
    await click('更多选项');await click('书架布局');
    await act(async()=>host.querySelector<HTMLInputElement>('[aria-label="'+name+'"]')!.click());await click('确定');
  };
  const label='显示新章节更新标志';
  await toggle(label);await update();await settle();
  expect(unread('matchA')?.textContent).toBe('1');
  expect(unread('matchA')?.querySelector('svg')).toBeNull();
  await toggle(label);
  expect(unread('matchA')?.getAttribute('aria-label')).toBe('有新章节，未读 1 章');
  expect(button('阅读 matchA').getAttribute('aria-describedby')).toBe(unread('matchA')?.id);
  expect(unread('matchC')?.textContent).toBe('1');
  expect(unread('matchC')?.querySelector('svg')).toBeNull();
  expect(unread('matchB')).toBeNull();
  await toggle('显示未读角标');
  expect(host.querySelector('.shelf-unread')).toBeNull();
  request.mockRejectedValue(Error('目录加载失败'));
  await update();await settle();await toggle('显示未读角标');
  expect(unread('matchA')?.querySelector('svg')).toBeTruthy();
  expect((await storage.get<Book>('books','matchA'))?.hasNewChapters).toBe(true);
});

it('hides a pending update by default and clears the count after a rejected save',async()=>{
  const request=vi.spyOn(sources,'loadOnlineBook').mockResolvedValue(sample('matchA'));
  const db=vi.spyOn(storage,'saveShelfCatalog').mockRejectedValue(Error('保存失败'));
  const initial=pending<Book>();
  request.mockReturnValueOnce(initial.promise);
  await update();expect(count()).toBeNull();
  expect(host.querySelector('.busy')?.textContent).toBe('正在更新目录');
  await act(async()=>initial.resolve(sample('matchA')));await settle();
  expect(request).toHaveBeenCalledTimes(2);
  expect(count()).toBeNull();
  await enable();
  const failed=pending<boolean>();
  db.mockResolvedValueOnce(false).mockReturnValueOnce(failed.promise);
  await update();
  expect(count()?.textContent).toBe('(1)');
  await act(async()=>failed.reject(Error('保存失败')));
  await settle();
  expect(count()).toBeNull();
  expect(host.querySelector('.toast')?.textContent).toContain('已更新 0 本；matchB');
});
