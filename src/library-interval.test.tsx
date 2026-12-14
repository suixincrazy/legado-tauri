import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {LibraryManager} from './LibraryManager';
import {DEFAULT_SETTINGS,newBook,type Book,type BookGroup} from './model';
import {all,saveBook,restoreData,put,preference,settings} from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const books=['z','b','h','d','a','f'].map(id=>({...newBook('同名','txt',[{title:'正文',content:id}]),id,author:(id==='h'?'其他':'可见')+id,added:1,lastRead:0,offset:0.4,note:id}));
let dispose:(()=>Promise<void>)|undefined;
afterEach(async()=>{await dispose?.();dispose=undefined;});

async function view(persist=false){
  const host=document.createElement('div');document.body.append(host);
  const root=createRoot(host);
  dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const save=vi.fn(async (book:Book)=>{if(persist)await saveBook(book);});
  const remove=vi.fn(async (_ids:string[])=>{});
  const detail=vi.fn(),savePrefs=vi.fn();
  const saveGroups=vi.fn(async (_next:BookGroup[],_removed?:string)=>{});
  const render=async(rows:Book[]=books,groups:BookGroup[]=[],prefs=DEFAULT_SETTINGS)=>act(async()=>root.render(<LibraryManager books={rows} groups={groups} saveGroups={saveGroups} prefs={prefs} detail={detail} savePrefs={savePrefs} save={save} remove={remove}/>));
  const button=(name:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===name)!;
  const click=async(name:string)=>act(async()=>button(name).click());
  const boxes=()=>[...host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
  const toggle=async(index:number)=>act(async()=>boxes()[index].click());
  const checked=()=>boxes().map(b=>b.checked);
  const filter=async(value:string)=>act(async()=>{
    const input=host.querySelector<HTMLInputElement>('[aria-label="搜索书架"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  });
  const choose=async(value:string,label='分组筛选')=>act(async()=>{
    const field=host.querySelector<HTMLSelectElement>('[aria-label="'+label+'"]')!;
    field.value=value;field.dispatchEvent(new Event('change',{bubbles:true}));
  });
  await render();
  return {host,save,remove,detail,savePrefs,saveGroups,render,button,click,toggle,checked,filter,choose};
}

it('keeps the filter and target on failed removal and clears both before a group id can be reused',async()=>{
  const f=await view();
  const group={id:'legado-group-1',name:'临时组',order:0,show:true,enableRefresh:true};
  const rows=books.map(book=>({...book,groups:[group.id]}));
  await f.render(rows,[group]);await f.choose(group.id);await f.toggle(0);await f.choose(group.id,'书籍分组');
  await f.click('分组管理');
  const field=(label:string)=>f.host.querySelector<HTMLSelectElement>('[aria-label="'+label+'"]')!;
  const removeGroup=()=>act(async()=>f.host.querySelector<HTMLButtonElement>('.book-group-row button:last-child')!.click());
  f.saveGroups.mockRejectedValueOnce(new Error('保存失败'));
  await removeGroup();
  expect(f.host.querySelector('[role=alert]')?.textContent).toContain('保存失败');
  expect(field('分组筛选').value).toBe(group.id);
  expect(field('书籍分组').value).toBe(group.id);
  await removeGroup();
  expect(f.saveGroups).toHaveBeenLastCalledWith([],group.id);
  await f.render(books,[{...group,name:'新组'}]);
  await act(async()=>f.host.querySelector<HTMLButtonElement>('[aria-label="关闭"]')!.click());
  expect(field('分组筛选').selectedOptions[0].textContent).toBe('分组已移除');
  expect(f.host.querySelector('.library-batch')).toBeNull();
  await f.choose('全部');
  expect(f.checked().filter(Boolean)).toHaveLength(1);
  expect(field('书籍分组').value).toBe('');
  expect(f.button('添加到分组').disabled).toBe(true);
  expect(f.remove).not.toHaveBeenCalled();
});

it('opens the exact filtered copy by id while the author and checkbox still select it',async()=>{
  const f=await view();
  await f.toggle(2);await f.filter('可见');
  const titles=()=>f.host.querySelectorAll<HTMLElement>('.library-title');
  await act(async()=>titles()[2].click());
  expect(f.detail.mock.calls).toEqual([['d']]);
  expect(f.checked()).toEqual([false,false,false,false,false]);
  await act(async()=>f.host.querySelectorAll('small')[2].click());
  expect(f.checked()).toEqual([false,false,true,false,false]);
  await f.click('点击书名打开详情');
  expect(f.savePrefs).toHaveBeenCalledWith({...DEFAULT_SETTINGS,shelfTitleOpensDetails:false});
  await f.render(books,[],f.savePrefs.mock.calls[0][0]);
  await act(async()=>titles()[2].click());
  expect(f.detail).toHaveBeenCalledTimes(1);
  expect(f.checked()).toEqual([false,false,false,false,false]);
  await f.filter('');
  expect(f.checked()).toEqual([false,false,true,false,false,false]);
  expect(f.save).not.toHaveBeenCalled();expect(f.remove).not.toHaveBeenCalled();
});

it('restores title behavior from a ZIP and keeps the preference for older or settings-free backups',async()=>{
  const disabled={...DEFAULT_SETTINGS,shelfTitleOpensDetails:false};
  await put('settings','reader',disabled);
  const zip=await readBackupArchive(await createBackupArchive(defaultContent));
  const withoutSettings=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  await put('settings','reader',DEFAULT_SETTINGS);
  await restoreData(withoutSettings);
  expect((await settings()).shelfTitleOpensDetails).toBe(true);
  await restoreData(zip);
  expect((await settings()).shelfTitleOpensDetails).toBe(false);
  const older={...zip.settings};
  delete older.shelfTitleOpensDetails;
  await restoreData({...zip,settings:older});
  expect((await settings()).shelfTitleOpensDetails).toBe(false);
  await expect(restoreData({...zip,settings:{...zip.settings,shelfTitleOpensDetails:'false'}})).rejects.toThrow('书架管理设置');
  expect((await settings()).shelfTitleOpensDetails).toBe(false);
  await put('settings','reader',DEFAULT_SETTINGS);
});

it('uses the current display order, not click order or title, and never writes while filling a range',async()=>{
  const f=await view();
  expect(f.button('选中所选区间').disabled).toBe(true);
  await f.toggle(4);expect(f.button('选中所选区间').disabled).toBe(true);
  await f.toggle(1);await f.toggle(3);await f.click('选中所选区间');await f.click('选中所选区间');
  expect(f.checked()).toEqual([false,true,true,true,true,false]);
  expect(f.save).not.toHaveBeenCalled();expect(f.remove).not.toHaveBeenCalled();
});

it('filters by group order and limits selection and batch changes to that group',async()=>{
  const f=await view();
  const groups:BookGroup[]=[
    {id:'g-a',name:'甲组',order:0,show:true,enableRefresh:true},
    {id:'g-b',name:'乙组',order:1,show:true,enableRefresh:true,bookSort:3}
  ];
  const grouped=books.map((book,index)=>({...book,order:-index,groups:[index%2===0?'g-a':'g-b']}));
  await f.render(grouped,groups);
  await f.choose('g-a');await f.toggle(0);await f.choose('g-b');
  expect(f.host.textContent).toContain('已选 0 / 3 本');
  expect([...f.host.querySelectorAll('.library-manage-row')].map(row=>row.querySelector('small')?.textContent?.split(' · ')[0])).toEqual(['可见f','可见d','可见b']);
  await f.toggle(0);await f.toggle(2);await f.click('选中所选区间');
  expect(f.checked()).toEqual([true,true,true]);
  await f.click('禁止更新');
  expect(f.save.mock.calls.map(([book])=>book.id)).toEqual(['f','d','b']);
  await f.click('删除');
  expect(f.host.querySelector('[role=dialog]')?.textContent).toContain('3 本书');
  await f.choose('g-a');
  expect(f.host.querySelector('[role=dialog]')).toBeNull();
  expect(f.remove).not.toHaveBeenCalled();
  expect(f.host.textContent).toContain('已选 1 / 3 本');
  expect([...f.host.querySelectorAll('.library-manage-row')].filter(row=>row.querySelector('input')!.checked).map(row=>row.querySelector('small')?.textContent?.split(' · ')[0])).toEqual(['可见z']);
});

it('combines smart, system, hidden and empty group scopes with search',async()=>{
  const f=await view();
  const groups:BookGroup[]=[
    {id:'legado-group--1',name:'全部书籍',order:0,show:true,enableRefresh:true},
    {id:'legado-group--2',name:'本地',order:1,show:false,enableRefresh:true},
    {id:'empty',name:'空组',order:2,show:false,enableRefresh:true}
  ];
  await f.render([{...books[0],kind:'online'}, {...books[1],finished:true},...books.slice(2)],groups,{...DEFAULT_SETTINGS,shelfSmartGroups:true,shelfHideEmptyGroups:true});
  await f.choose('已读');expect(f.host.textContent).toContain('已选 0 / 1 本');
  await f.filter('可见');await f.choose('legado-group--2');
  expect(f.host.textContent).toContain('已选 0 / 4 本');
  await f.click('全选');
  expect([...f.host.querySelectorAll<HTMLOptionElement>('[aria-label="书籍分组"] option')].map(o=>o.value)).toEqual(['','empty']);
  await f.choose('empty');expect(f.host.textContent).toContain('当前分组没有匹配的书籍');
  await f.filter('');expect(f.host.textContent).toContain('当前分组没有书籍');
});

it('does not broaden a selected scope if its group is removed',async()=>{
  const f=await view();
  const group:BookGroup={id:'temporary',name:'临时组',order:0,show:true,enableRefresh:true};
  await f.render(books.map((book,index)=>({...book,groups:index===0?['temporary']:[]})),[group]);
  const filter=f.host.querySelector<HTMLSelectElement>('[aria-label="分组筛选"]')!;
  await f.choose('temporary');
  await f.toggle(0);expect(f.host.textContent).toContain('已选 1 / 1 本');
  await f.render(books,[]);
  expect(filter.value).toBe('temporary');
  expect(f.host.textContent).toContain('分组已移除');
  expect(f.host.textContent).toContain('已选 0 / 0 本');
  expect(f.host.querySelectorAll('.library-manage-row')).toHaveLength(0);
  expect(f.button('删除')).toBeUndefined();
});

it('retains hidden checks without counting, changing or deleting them across search scopes',async()=>{
  const f=await view();
  await f.toggle(2);await f.filter('可见');
  expect(f.host.textContent).toContain('已选 0 / 5 本');
  expect(f.button('删除')).toBeUndefined();
  await f.toggle(1);await f.toggle(3);await f.click('选中所选区间');
  expect(f.checked()).toEqual([false,true,true,true,false]);
  await f.click('禁止更新');
  expect(f.save.mock.calls.map(([book])=>book.id)).toEqual(['b','d','a']);
  await f.click('删除');expect(f.host.querySelector('[role=dialog]')?.textContent).toContain('3 本书');
  await f.click('取消');expect(f.remove).not.toHaveBeenCalled();
  await f.click('删除');await f.click('确认删除');
  expect(f.remove).toHaveBeenCalledWith(['b','d','a']);
  await f.click('全选');await f.click('反选');await f.filter('');
  expect(f.checked()).toEqual([false,false,true,false,false,false]);
});

it('follows refreshed order and ignores an endpoint that disappears',async()=>{
  const f=await view();await f.toggle(0);await f.toggle(1);
  await f.render([books[1],books[4],books[0],books[2]]);await f.click('选中所选区间');
  expect(f.checked()).toEqual([true,true,true,false]);
  await f.render([books[3],books[0],books[2]]);
  expect(f.button('选中所选区间').disabled).toBe(true);
  await f.click('标为已读');expect(f.save.mock.calls.map(([book])=>book.id)).toEqual(['z']);
});

it('round-trips only the committed edits through the app ZIP, preserving progress and hidden books',async()=>{
  const group:BookGroup={id:'backup-group',name:'备份分组',order:0,show:true,enableRefresh:true};
  const grouped=books.map((book,index)=>({...book,groups:index<5?[group.id]:[]}));
  for(const book of grouped)await saveBook(book);
  await put('settings','bookGroups',[group]);
  const f=await view(true);
  await f.render(grouped,[group]);await f.toggle(5);await f.choose(group.id);
  await f.toggle(2);await f.filter('可见');await f.toggle(1);await f.toggle(3);await f.click('选中所选区间');
  await f.click('标为已读');await vi.waitFor(()=>expect(f.save).toHaveBeenCalledTimes(3));
  const archive=await readBackupArchive(await createBackupArchive(defaultContent));
  await put('settings','bookGroups',[]);
  for(const book of books)await saveBook({...book,note:'overwritten'});
  await restoreData(archive);
  const result=await all<Book>('books');
  for(const book of grouped)expect(result.find(b=>b.id===book.id)).toEqual({...book,finished:['a','b','d'].includes(book.id)});
  expect(await preference<BookGroup[]>('bookGroups',[])).toEqual([group]);
});
