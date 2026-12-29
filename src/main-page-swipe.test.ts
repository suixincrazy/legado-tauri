import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {bindMainPageSwipe} from './main-page-swipe';
import {bindShelfRefresh} from './shelf-refresh';

const step=vi.fn(),refresh=vi.fn();
let main:HTMLElement,detach:()=>void,enabled:boolean;
beforeEach(()=>{
  vi.clearAllMocks();enabled=true;
  main=document.createElement('main');document.body.append(main);
  const off=bindMainPageSwipe(main,()=>enabled,step),stop=bindShelfRefresh(main,refresh);
  detach=()=>{off();stop();};
});
afterEach(()=>{detach();main.remove();document.getSelection()?.removeAllRanges();});
function touch(type:string,x:number,y=120,target:Element=main,count=1,cancelable=true){
  const point={identifier:3,clientX:x,clientY:y},event=new Event(type,{bubbles:true,cancelable});
  Object.assign(event,{changedTouches:[point],touches:type==='touchend'?[]:Array.from({length:count},(_,i)=>({...point,identifier:3+i}))});
  target.dispatchEvent(event);return event.defaultPrevented;
}
function swipe(node:Element=main,from=260,to=75){
  touch('touchstart',from,120,node);
  const claimed=touch('touchmove',(to+from)/2,122,node);
  touch('touchend',to,121,node);return claimed;
}

it('steps once per horizontal release without stealing vertical scroll or pull to refresh',()=>{
  expect(swipe()).toBe(true);
  main.scrollTop=80;expect(swipe(main,85,260)).toBe(true);
  touch('touchstart',160);expect(touch('touchmove',162,99)).toBe(false);
  touch('touchend',63,110);
  main.scrollTop=0;
  touch('touchstart',160);expect(touch('touchmove',169,275)).toBe(true);touch('touchend',166,275);
  expect(step.mock.calls).toEqual([[1],[-1]]);expect(refresh).toHaveBeenCalledOnce();
});
it('ignores a tap, a short pull, diagonal motion, reversal, vertical drift and a scroll already in progress',()=>{
  touch('touchstart',170);expect(touch('touchend',170)).toBe(false);
  swipe(main,190,160);
  for(const [x,y,endX,endY] of [[100,208,55,200],[250,120,60,115],[120,120,110,270],[50,120,80,214]]){
    touch('touchstart',180);touch('touchmove',x,y);touch('touchend',endX,endY);
  }
  touch('touchstart',240);touch('touchmove',150,115,main,1,false);touch('touchend',70);
  expect(step).not.toHaveBeenCalled();expect(refresh).not.toHaveBeenCalled();
});
it('does not take touches from controls, scrolling image strips, drag handles or either screen edge',()=>{
  for(const markup of ['<input>','<select></select>','<textarea></textarea>','<label><span></span></label>',
    '<div contenteditable="true"></div>','<div class="shelf-reorder"><span></span></div>',
    '<div class="shelf-tags"><span></span></div>','<div class="shelf-folder-books"><button></button></div>',
    '<div role="dialog"><button></button></div>','<div class="source-popup"><button></button></div>']){
    main.innerHTML=markup;expect(swipe(main.querySelector(':last-child :last-child')||main.firstElementChild!)).toBe(false);
  }
  swipe(main,12,180);swipe(main,window.innerWidth-8,200);
  main.style.setProperty('--swipe-left','47px');main.style.setProperty('--swipe-right','47px');
  swipe(main,39,253);swipe(main,window.innerWidth-39,121);
  expect(step).not.toHaveBeenCalled();
});
it('drops interrupted swipes and respects a new selection, a blocking layer or an unmounted page',()=>{
  main.textContent='Public text';
  for(const type of ['touchcancel','contextmenu','dragstart','blur','legado-back','selection','menu','multitouch']){
    touch('touchstart',230);touch('touchmove',135);
    if(type==='selection')document.getSelection()!.selectAllChildren(main);
    else if(type==='menu')enabled=false;
    else if(type==='multitouch')touch('touchmove',111,99,main,2);
    else (type==='blur'||type==='legado-back'?window:main).dispatchEvent(new Event(type));
    touch('touchend',62);enabled=true;document.getSelection()?.removeAllRanges();
  }
  detach();expect(swipe()).toBe(false);expect(step).not.toHaveBeenCalled();
});
