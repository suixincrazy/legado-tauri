import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {LibraryManager} from '../src/LibraryManager';
import {newBook,type Book} from '../src/model';
import {Modal} from '../src/ui';
import {all,remove,saveBook} from '../src/storage';
import baseCss from '../src/styles.css?raw';
import classicCss from '../src/legado.css?raw';

export async function checkLibraryInterval(){
  const host=document.createElement('div'),style=document.createElement('style');
  style.textContent=baseCss+'\n'+classicCss;
  document.head.append(style);document.body.append(host);
  const root=createRoot(host);
  const books=['z','b','h','d','a','f'].map(key=>({...newBook('同名','txt',[{title:'正文',content:key}],(key==='h'?'其他':'可见')+key),offset:0.4}));
  const saved:string[]=[];
  const ensure=(ok:boolean,message:string)=>{if(!ok)throw Error('Library interval '+message);};
  const checkboxes=()=>[...host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
  const checked=()=>checkboxes().map(b=>Number(b.checked)).join('');
  const click=(node:HTMLElement)=>flushSync(()=>node.click());
  const button=(name:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===name)!;
  const filter=(value:string)=>flushSync(()=>{
    const input=host.querySelector<HTMLInputElement>('[aria-label="搜索书架"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  });
  const save=async(book:Book)=>{await saveBook(book);saved.push(book.id);};
  const render=()=>flushSync(()=>root.render(<Modal title="书架管理" close={()=>{}}><LibraryManager books={books} groups={[]} save={save} remove={async()=>{throw Error('Unexpected deletion');}}/></Modal>));
  try{
    for(const book of books)await saveBook(book);
    render();
    const fill=button('选中所选区间');
    ensure(fill.disabled,'empty selection');
    click(checkboxes()[2]);filter('可见');
    ensure(checked()==='00000'&&fill.disabled,'hidden selection');
    click(checkboxes()[3]);ensure(fill.disabled,'one endpoint');
    click(checkboxes()[1]);click(fill);
    ensure(checked()==='01110'&&saved.length===0,'visible endpoints');
    const body=host.querySelector<HTMLElement>('.modal-body')!;
    ensure(body.scrollWidth<=body.clientWidth+1&&fill.offsetWidth>=44&&fill.offsetHeight>=44,'layout');
    click(button('删除'));
    ensure(host.querySelector('.center-dialog p')?.textContent?.includes('3 本书')===true,'delete count');
    click(button('取消'));
    click(button('标为已读'));
    const end=Date.now()+5000;
    while(saved.length!==3&&Date.now()<end)await new Promise(resolve=>setTimeout(resolve,10));
    ensure(saved.join() === [books[1],books[3],books[4]].map(b=>b.id).join(),'batch scope');
    filter('');ensure(checked()==='011110','restored checks');
    const stored=await all<Book>('books');
    books.forEach((book,index)=>{
      const row=stored.find(item=>item.id===book.id);
      ensure(row?.offset===book.offset&&row.finished===[1,3,4].includes(index),'stored state '+index);
    });
    return {scenario:'library-interval',passed:true};
  }finally{
    flushSync(()=>root.unmount());host.remove();style.remove();
    for(const book of books)await remove('books',book.id);
  }
}
