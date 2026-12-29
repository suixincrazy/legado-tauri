type Direction=-1|1;
const localGesture='input,select,textarea,label,[contenteditable]:not([contenteditable="false"]),.shelf-reorder,.shelf-folder-books,.shelf-tags,.source-popup,.source-panel-dismiss,[role="dialog"]';

export function bindMainPageSwipe(main:HTMLElement,enabled:()=>boolean,step:(direction:Direction)=>void) {
  let origin:{id:number;x:number;y:number;direction?:Direction}|undefined;
  const selection=()=>document.getSelection()?.isCollapsed===false;
  const cancel=()=>{origin=undefined;};
  function start(event:TouchEvent) {
    cancel();
    const point=event.touches[0];
    if(event.touches.length!==1||event.defaultPrevented||!enabled()||selection()||(event.target as Element)?.closest?.(localGesture))return;
    const viewport=document.documentElement.clientWidth||window.innerWidth;
    // Leave room for Android back, iOS edge gestures, and landscape safe areas.
    const css=getComputedStyle(main);
    const left=Math.max(24,parseFloat(css.getPropertyValue('--swipe-left'))||0);
    const right=viewport-Math.max(24,parseFloat(css.getPropertyValue('--swipe-right'))||0);
    if(point.clientX<=left||point.clientX>=right)return;
    origin={id:point.identifier,x:point.clientX,y:point.clientY};
  }
  function move(event:TouchEvent) {
    if(!origin)return;
    const point=event.touches[0];
    if(event.touches.length!==1||point.identifier!==origin.id||event.defaultPrevented||!event.cancelable)return cancel();
    const dx=point.clientX-origin.x,dy=Math.abs(point.clientY-origin.y);
    if(!origin.direction){
      if(Math.max(Math.abs(dx),dy)<10)return;
      if(Math.abs(dx)<dy*1.35||selection()){
        cancel();return;
      }
      origin.direction=dx<0?1:-1;
    }
    event.preventDefault();
  }
  function end(event:TouchEvent) {
    const saved=origin;cancel();
    if(!saved?.direction||event.touches.length||event.defaultPrevented||!enabled()||selection())return;
    const point=Array.from(event.changedTouches).find(touch=>touch.identifier===saved.id);
    if(!point)return;
    const dx=(saved.x-point.clientX)*saved.direction,dy=Math.abs(point.clientY-saved.y);
    if(event.cancelable)event.preventDefault();
    if(dx>=56&&dx>=dy*1.35)step(saved.direction);
  }
  main.addEventListener('touchstart',start,{passive:true});
  main.addEventListener('touchmove',move,{passive:false});
  main.addEventListener('touchend',end,{passive:false});
  main.addEventListener('touchcancel',cancel);
  main.addEventListener('contextmenu',cancel);
  main.addEventListener('dragstart',cancel);
  window.addEventListener('legado-back',cancel,true);
  window.addEventListener('blur',cancel);
  return ()=>{
    cancel();
    main.removeEventListener('touchstart',start);
    main.removeEventListener('touchmove',move);
    main.removeEventListener('touchend',end);
    main.removeEventListener('touchcancel',cancel);
    main.removeEventListener('contextmenu',cancel);
    main.removeEventListener('dragstart',cancel);
    window.removeEventListener('legado-back',cancel,true);
    window.removeEventListener('blur',cancel);
  };
}
