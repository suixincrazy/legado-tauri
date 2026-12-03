import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {Bookshelf} from './Bookshelf';
import {DEFAULT_SETTINGS,newBook} from './model';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const book={...newBook('Gesture fixture','txt',[{title:'Chapter',content:'Public body'}]),id:'gesture',intro:'Public introduction'};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>,node:HTMLButtonElement;
const open=vi.fn(),detail=vi.fn();
beforeEach(()=>{vi.useFakeTimers();vi.clearAllMocks();host=document.createElement('div');document.body.append(host);root=createRoot(host);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();});
async function mount(below=true) {await act(async()=>root.render(<Bookshelf books={[book]} prefs={{...DEFAULT_SETTINGS,layout:'list',shelfShowIntro:true,shelfIntroBelow:below}} open={open} detail={detail} reorder={()=>{}}/>));node=host.querySelector('.book-open')!;}
function pointer(type:string,x:number,y:number,id=1) {const e=new Event(type,{bubbles:true,cancelable:true});Object.assign(e,{button:0,clientX:x,clientY:y,pointerId:id,isPrimary:id===1});node.dispatchEvent(e);}
function click(detail=1) {node.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail}));}

it.each([false,true])('suppresses a displaced release without move events, below=%s',async below=>{
 await mount(below);await act(async()=>{pointer('pointerdown',100,200);pointer('pointerup',100,160);click();});expect(open).not.toHaveBeenCalled();expect(detail).not.toHaveBeenCalled();
});
it('suppresses a click after movement returns to its starting position',async()=>{
 await mount();await act(async()=>{pointer('pointerdown',100,200);pointer('pointermove',100,160);pointer('pointerup',100,200);click();vi.advanceTimersByTime(700);});expect(open).not.toHaveBeenCalled();expect(detail).not.toHaveBeenCalled();
});
it('suppresses a compatibility click after pointer cancellation',async()=>{
 await mount();await act(async()=>{pointer('pointerdown',100,200);pointer('pointercancel',100,200);click();vi.advanceTimersByTime(700);});expect(open).not.toHaveBeenCalled();expect(detail).not.toHaveBeenCalled();
});
it('keeps a genuine tap and the next tap after a cancelled gesture working',async()=>{
 await mount();await act(async()=>{pointer('pointerdown',100,200);pointer('pointercancel',100,200);pointer('pointerdown',100,200);pointer('pointerup',103,202);click();});expect(open).toHaveBeenCalledOnce();expect(detail).not.toHaveBeenCalled();
});
it('allows keyboard activation after a cancelled pointer',async()=>{
 await mount();await act(async()=>{pointer('pointerdown',100,200);pointer('pointercancel',100,200);click(0);});expect(open).toHaveBeenCalledOnce();
});
it('opens long-press details once even if the platform sends contextmenu',async()=>{
 await mount();await act(async()=>{pointer('pointerdown',100,200);vi.advanceTimersByTime(550);node.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));pointer('pointerup',100,200);click();});expect(detail).toHaveBeenCalledOnce();expect(open).not.toHaveBeenCalled();
});
it('keeps a context menu without a preceding primary press working',async()=>{
 await mount();await act(async()=>node.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})));expect(detail).toHaveBeenCalledOnce();
});
it('cancels long press when a second pointer joins',async()=>{
 await mount();await act(async()=>{pointer('pointerdown',100,200);pointer('pointerdown',130,200,2);vi.advanceTimersByTime(550);pointer('pointerup',100,200);click();});expect(detail).not.toHaveBeenCalled();expect(open).not.toHaveBeenCalled();
});
it('clears a pending long press on unmount',async()=>{
 await mount();await act(async()=>{pointer('pointerdown',100,200);root.render(null);});await act(async()=>vi.advanceTimersByTime(700));expect(detail).not.toHaveBeenCalled();
});
