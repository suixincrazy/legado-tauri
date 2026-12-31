import {useLayoutEffect,useRef,type PointerEvent as ReactPointerEvent} from 'react';
import type {Book} from './model';

export function useShelfReorder(books:Book[],manual:boolean,reorder:(from:string,to:string)=>void) {
  const active=useRef<(()=>void)|null>(null);
  // A pending drop belongs to this visible order and its pinned partition only.
  const order=manual?JSON.stringify(books.map(book=>[book.id,!!book.pinned])):'';
  useLayoutEffect(()=>()=>active.current?.(),[order]);

  function start(event:ReactPointerEvent<HTMLDivElement>) {
    const handle=(event.target as Element).closest<HTMLButtonElement>('.shelf-reorder');
    if(!manual||!handle||!event.isPrimary||event.button!==0||active.current)return;
    const shelf=event.currentTarget,main=shelf.closest('main');
    if(!main)return;
    const grip=handle,container=main,source=grip.closest<HTMLElement>('[data-book-id]')!;
    const {pointerId,clientX:startX,clientY:startY}=event;
    const width=window.innerWidth,height=window.innerHeight;
    event.preventDefault();
    grip.setPointerCapture(pointerId);
    let x=startX,y=startY,moved=false,frame=0,last=0;
    let target:HTMLElement|null=null;

    function highlight(next:HTMLElement|null) {
      if(next===target)return;
      target?.removeAttribute('data-drop-target');
      target=next;
      target?.setAttribute('data-drop-target','');
    }
    function point(elapsed=0) {
      const area=container.getBoundingClientRect(),list=shelf.getBoundingClientRect();
      // The floating navigation bar reserves the bottom padding, inside the scroller.
      const bottom=area.bottom-(parseFloat(getComputedStyle(container).paddingBottom)||0);
      const top=area.top;
      if(x<list.left||x>=list.right||y<top||y>=bottom||y<list.top||y>=list.bottom){
        highlight(null);
        return 0;
      }
      const card=document.elementFromPoint(x,y)?.closest<HTMLElement>('[data-book-id]');
      highlight(card&&card!==source&&card.parentElement===shelf&&card.dataset.pinned===source.dataset.pinned?card:null);
      const band=Math.min(56,(bottom-top)/4);
      const speed=(depth:number)=>Math.max(1,elapsed*(0.10+0.65*depth/band));
      // Folder previews share the scroller; keep the first book in reach.
      if(y<top+band&&list.top<top-0.5)return Math.max(list.top-top,-speed(top+band-y));
      if(y>bottom-band&&list.bottom>bottom+0.5)return speed(y-bottom+band);
      return 0;
    }
    function tick(time:number) {
      frame=0;
      const delta=point(last?Math.min(40,time-last):16);
      if(!delta)return;
      last=time;
      const before=container.scrollTop;
      container.scrollTop=before+delta;
      if(container.scrollTop!==before&&point())frame=requestAnimationFrame(tick);
    }
    function move(e:PointerEvent) {
      if(e.pointerId!==pointerId)return;
      x=e.clientX;y=e.clientY;
      if(!moved&&Math.hypot(x-startX,y-startY)<8)return;
      moved=true;
      if(point()&&!frame){last=0;frame=requestAnimationFrame(tick);}
    }
    function finish(e:PointerEvent) {
      if(e.pointerId!==pointerId)return;
      if(e.type==='pointerup')move(e);
      const id=e.type==='pointerup'?target?.dataset.bookId:null;
      cancel();
      if(id)reorder(source.dataset.bookId!,id);
    }
    function escape(e:KeyboardEvent) {
      if(e.key!=='Escape')return;
      e.preventDefault();
      cancel();
    }
    const interrupts=['pagehide','pointerdown','resize','legado-back'];
    function cancel(e?:Event) {
      // WebKit may report the previous rotation after a drag has started in the new viewport.
      if(e?.type==='resize'&&window.innerWidth===width&&window.innerHeight===height)return;
      active.current=null;
      cancelAnimationFrame(frame);
      highlight(null);
      for(const type of interrupts)window.removeEventListener(type,cancel,true);
      window.removeEventListener('blur',cancel);
      window.removeEventListener('keydown',escape,true);
      document.removeEventListener('visibilitychange',cancel);
      grip.removeEventListener('pointermove',move);
      grip.removeEventListener('pointerup',finish);
      grip.removeEventListener('pointercancel',finish);
      grip.removeEventListener('lostpointercapture',finish);
      if(grip.hasPointerCapture(pointerId))grip.releasePointerCapture(pointerId);
    }
    active.current=cancel;
    for(const type of interrupts)window.addEventListener(type,cancel,true);
    window.addEventListener('blur',cancel);
    window.addEventListener('keydown',escape,true);
    document.addEventListener('visibilitychange',cancel);
    grip.addEventListener('pointermove',move);
    grip.addEventListener('pointerup',finish);
    grip.addEventListener('pointercancel',finish);
    grip.addEventListener('lostpointercapture',finish);
  }
  return {active,start};
}
