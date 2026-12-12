import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {LibraryManager} from './LibraryManager';
import {newBook,type Book} from './model';
import {all,saveBook,restoreData} from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const books=['z','b','h','d','a','f'].map(id=>({...newBook('同名','txt',[{title:'正文',content:id}]),id,author:(id==='h'?'其他':'可见')+id,offset:0.4,note:id}));
let dispose:()=>Promise<void>;
afterEach(async()=>{await dispose();});

async function view(persist=false){
  const host=document.createElement('div');document.body.append(host);
  const root=createRoot(host);
  dispose=async()=>{await act(async()=>root.unmount());host.remove();};
  const save=vi.fn(async (book:Book)=>{if(persist)await saveBook(book);});
  const remove=vi.fn(async (_ids:string[])=>{});
  const render=async(rows:Book[])=>act(async()=>root.render(<LibraryManager books={rows} groups={[]} save={save} remove={remove}/>));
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
  await render(books);
  return {host,save,remove,render,button,click,toggle,checked,filter};
}

it('uses the current display order, not click order or title, and never writes while filling a range',async()=>{
  const f=await view();
  expect(f.button('选中所选区间').disabled).toBe(true);
  await f.toggle(4);expect(f.button('选中所选区间').disabled).toBe(true);
  await f.toggle(1);await f.toggle(3);await f.click('选中所选区间');await f.click('选中所选区间');
  expect(f.checked()).toEqual([false,true,true,true,true,false]);
  expect(f.save).not.toHaveBeenCalled();expect(f.remove).not.toHaveBeenCalled();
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
  for(const book of books)await saveBook(book);
  const f=await view(true);
  await f.toggle(2);await f.filter('可见');await f.toggle(1);await f.toggle(3);await f.click('选中所选区间');
  await f.click('标为已读');await vi.waitFor(()=>expect(f.save).toHaveBeenCalledTimes(3));
  const archive=await readBackupArchive(await createBackupArchive(defaultContent));
  for(const book of books)await saveBook({...book,note:'overwritten'});
  await restoreData(archive);
  const result=await all<Book>('books');
  for(const book of books)expect(result.find(b=>b.id===book.id)).toEqual({...book,finished:['a','b','d'].includes(book.id)});
});
