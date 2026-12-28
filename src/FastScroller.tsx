import {useLayoutEffect,useRef,useState,type PointerEvent,type RefObject} from 'react';
import './fast-scroller.css';

export function FastScroller({container,page}:{container:RefObject<HTMLElement|null>;page:'书架'|'发现'}) {
  const [position,setPosition]=useState<number|null>(null);
  const [active,setActive]=useState(false);
  const drag=useRef<number|null>(null),timer=useRef<number>(0);
  const reveal=()=>{
    setActive(true);
    window.clearTimeout(timer.current);
    timer.current=window.setTimeout(()=>{if(drag.current===null)setActive(false);},1000);
  };

  useLayoutEffect(()=>{
    const main=container.current!;
    const items=page==='发现'?'.explore-source':'.book,[data-shelf-group]';
    const sync=()=>{
      const range=main.scrollHeight-main.clientHeight;
      // Empty messages can overflow in landscape without any rows to navigate.
      if(range<=0||main.clientHeight<60||!main.querySelector(items)){
        // WKWebView can retain the previous offset when filtering removes all overflow.
        if(range<=0&&main.clientHeight>0&&main.scrollTop!==0)main.scrollTop=0;
        drag.current=null;setPosition(null);return;
      }
      setPosition(Math.max(0,Math.min(1,main.scrollTop/range)));
      reveal();
    };
    const size=new ResizeObserver(sync);
    const observe=()=>{
      size.disconnect();children.disconnect();
      size.observe(main);
      children.observe(main,{childList:true});
      // Filtering keeps the list element. Its rows can return before WebKit reports a resize.
      for(const child of main.children){
        size.observe(child);
        // Discovery categories arrive asynchronously inside the source row.
        children.observe(child,{childList:true,subtree:page==='发现'});
      }
      sync();
    };
    const children=new MutationObserver(observe);
    observe();
    main.addEventListener('scroll',sync,{passive:true});
    return()=>{
      children.disconnect();size.disconnect();window.clearTimeout(timer.current);
      main.removeEventListener('scroll',sync);
    };
  },[container,page]);

  if(position===null)return null;
  function seek(event:PointerEvent<HTMLDivElement>){
    const main=container.current!,rail=event.currentTarget;
    const rect=rail.getBoundingClientRect(),handle=rail.firstElementChild!.getBoundingClientRect().height;
    const ratio=(event.clientY-rect.top-handle/2)/(rect.height-handle);
    main.scrollTop=Math.max(0,Math.min(1,ratio))*(main.scrollHeight-main.clientHeight);
  }
  function stop(event:PointerEvent<HTMLDivElement>){
    if(event.pointerId!==drag.current)return;
    drag.current=null;reveal();
  }
  const percent=position*100+'%';
  return <div className="fast-scroller" role="scrollbar" aria-label={page+'快速滚动条'}
    aria-controls="main-content" aria-orientation="vertical" aria-valuenow={Math.round(position*100)}
    tabIndex={0} data-active={active} onPointerDown={event=>{
      if(event.button!==0||!event.isPrimary||drag.current!==null)return;
      event.preventDefault();
      drag.current=event.pointerId;
      event.currentTarget.setPointerCapture(event.pointerId);
      reveal();seek(event);
    }} onPointerMove={event=>{if(drag.current===event.pointerId)seek(event);}}
    onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
    onKeyDown={event=>{
      const main=container.current!;
      const targets:Record<string,number>={
        ArrowDown:main.scrollTop+44,ArrowUp:main.scrollTop-44,
        PageDown:main.scrollTop+main.clientHeight,PageUp:main.scrollTop-main.clientHeight,
        Home:0,End:main.scrollHeight
      };
      if(typeof targets[event.key]==='number'){
        event.preventDefault();main.scrollTop=targets[event.key];
      }
    }}>
    <span style={{top:percent,transform:'translateY(-'+percent+')'}}/>
  </div>;
}
