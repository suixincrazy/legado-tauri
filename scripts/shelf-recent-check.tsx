import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {BookshelfSettings,ShelfHeader} from '../src/Bookshelf';
import {DEFAULT_SETTINGS,newBook} from '../src/model';
import baseCss from '../src/styles.css?raw';
import classicCss from '../src/legado.css?raw';

export async function checkShelfRecent(){
  const host=document.createElement('div'),style=document.createElement('style');
  style.textContent=baseCss+'\n'+classicCss;document.head.append(style);document.body.append(host);
  const root=createRoot(host),actions:string[]=[];
  const first={...newBook('同名书','txt',[{title:'甲章'}]),id:'first',pinned:true,lastRead:50};
  const second={...first,id:'second',pinned:false,lastRead:2,chapter:1,chapters:[{title:'一'},{title:'乙章'},{title:'三'}]};
  let prefs={...DEFAULT_SETTINGS},books=[first,second],editing=true;
  const render=()=>root.render(<>
    <ShelfHeader books={books} prefs={prefs} filter="" setFilter={()=>{}} open={book=>actions.push('read:'+book.id)} detail={book=>actions.push('detail:'+book.id)}/>
    {editing&&<BookshelfSettings prefs={prefs} save={next=>{prefs=next;render();}} close={()=>{editing=false;render();}}/>}
  </>);
  const node=(q:string)=>host.querySelector<HTMLElement>(q)!;
  const check=(ok:boolean,what:string)=>{if(!ok)throw Error('Shelf recent: '+what);};
  const toggle=(name:string)=>flushSync(()=>node('[aria-label="'+name+'"]').click());
  const row=()=>node('.shelf-recent');
  const pointer=(type:string,clientY=10)=>row().dispatchEvent(new PointerEvent(type,{bubbles:true,isPrimary:true,pointerId:1,clientY}));
  const mouse=(type:string)=>row().dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,detail:1}));
  try{
    flushSync(render);
    check(!node('.shelf-header'),'defaults');
    for(const label of ['最近阅读','书架统计']){
      const field=node('[aria-label="'+label+'"]').closest('label')!;
      check(field.offsetHeight>=44&&field.offsetWidth>=44,'layout touch target');
    }
    toggle('最近阅读');
    check(!node('.shelf-tools')&&row().getAttribute('aria-label')==='继续阅读 同名书，乙章，50%','exact position');
    toggle('书架统计');toggle('最近阅读');
    check(!row()&&node('.shelf-tools span').textContent==='共 2 本 · 在读 1 本','stats only');
    toggle('最近阅读');
    flushSync(()=>window.dispatchEvent(new Event('legado-back',{cancelable:true})));
    check(!editing&&row().offsetHeight>=48&&!!node('.shelf-tools'),'back and both');
    pointer('pointerdown');pointer('pointerup',90);mouse('click');
    pointer('pointerdown');await new Promise(resolve=>setTimeout(resolve,550));mouse('contextmenu');pointer('pointerup');mouse('click');
    pointer('pointerdown');pointer('pointerup');mouse('click');
    check(actions.join('|')==='detail:second|read:second','slide, hold and tap');
    books=[first];flushSync(render);row().click();
    check(actions.at(-1)==='read:first'&&row().textContent?.includes('甲章0%')===true,'removal');
    books=[];flushSync(render);
    check(!row()&&node('.shelf-tools span').textContent==='共 0 本 · 在读 0 本','empty');
    return {scenario:'shelf-recent',passed:true};
  }finally{flushSync(()=>root.unmount());host.remove();style.remove();}
}
