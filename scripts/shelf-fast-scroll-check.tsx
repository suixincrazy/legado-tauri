import {createRef} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {Bookshelf,BookshelfSettings} from '../src/Bookshelf';
import {ShelfFastScroller} from '../src/ShelfFastScroller';
import {DEFAULT_SETTINGS,newBook} from '../src/model';
import base from '../src/styles.css?raw';
import classic from '../src/legado.css?raw';
import railCss from '../src/shelf-fast-scroller.css?raw';

export async function checkShelfFastScroll(){
  const host=document.createElement('div'),style=document.createElement('style');
  style.textContent=base+classic+railCss;
  document.head.append(style);document.body.append(host);
  const root=createRoot(host),main=createRef<HTMLElement>();
  let prefs={...DEFAULT_SETTINGS},settings=true;
  const books=Array.from({length:20},(_,i)=>({...newBook('书架 '+i,'txt',[{title:'第 1 章'}]),id:String(i)}));
  const render=(length=books.length)=>root.render(<>
    <div className="shelf-scroll-frame" style={{height:300}}>
      <main id="main-content" className="main-content" ref={main}>
        <Bookshelf books={books.slice(0,length)} prefs={prefs} open={()=>{}} detail={()=>{}} reorder={()=>{}}/>
      </main>
      {prefs.shelfFastScroller&&<ShelfFastScroller container={main}/>}
    </div>
    {settings&&<BookshelfSettings prefs={prefs} save={next=>{prefs=next;render();}} close={()=>{settings=false;render();}}/>}
  </>);
  const rail=()=>host.querySelector<HTMLElement>('[role=scrollbar]');
  const check=(test:boolean,reason:string)=>{if(!test)throw Error('Fast scroll: '+reason);};
  const wait=async(test:()=>boolean,reason:string)=>{
    for(let i=0;i<80;i++){if(test())return;await new Promise(resolve=>setTimeout(resolve,25));}
    const node=main.current!;
    check(false,reason+' (scrollTop='+node.scrollTop+', height='+node.clientHeight+
      ', content='+node.scrollHeight+', percent='+rail()?.getAttribute('aria-valuenow')+')');
  };
  try{
    flushSync(()=>render());
    const field=host.querySelector<HTMLInputElement>('[aria-label="显示快速滚动条"]')!;
    check(!field.checked&&!rail()&&field.closest('label')!.offsetHeight>=44,'default and touch target');
    flushSync(()=>field.click());
    flushSync(()=>window.dispatchEvent(new Event('legado-back',{cancelable:true})));
    const node=main.current!;
    check(!settings&&prefs.shelfFastScroller&&rail()!.offsetWidth>=44,'enabled');
    const key=(key:string)=>rail()!.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
    key('End');
    await wait(()=>rail()?.getAttribute('aria-valuenow')==='100','last position');
    check(node.scrollTop>0&&node.scrollTop+node.clientHeight>=node.scrollHeight-1,'bottom');
    key('Home');
    await wait(()=>rail()?.getAttribute('aria-valuenow')==='0'&&node.scrollTop===0,'first position');
    node.scrollTop=(node.scrollHeight-node.clientHeight)/2;
    await wait(()=>rail()?.getAttribute('aria-valuenow')==='50','follow scroll');
    flushSync(()=>render(1));
    await wait(()=>!rail(),'one result');
    await wait(()=>node.clientHeight>0&&node.scrollHeight<=node.clientHeight,'short list fits');
    await wait(()=>node.scrollTop===0,'short list at top');
    flushSync(()=>render());
    await wait(()=>!!rail()&&node.scrollHeight>node.clientHeight,'restored scrollbar');
    await wait(()=>node.scrollTop===0&&rail()?.getAttribute('aria-valuenow')==='0','restored position');
    return {scenario:'shelf-fast-scroll',passed:true};
  }finally{flushSync(()=>root.unmount());host.remove();style.remove();}
}
