import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {ShelfSearchButton} from './ShelfSearchButton';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const search=vi.fn(),toggle=vi.fn();
let host:HTMLDivElement,root:ReturnType<typeof createRoot>,button:HTMLButtonElement;
beforeEach(()=>{
  vi.useFakeTimers();vi.clearAllMocks();
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.useRealTimers();});
async function render(searchFirst=true,filtering=false){
  await act(async()=>root.render(<ShelfSearchButton searchFirst={searchFirst} filtering={filtering} onSearch={search} onToggleFilter={toggle}/>));
  button=host.querySelector('button')!;
}
const pointer=(type:string,x=12,id=1)=>button.dispatchEvent(new PointerEvent(type,{
  bubbles:true,button:0,clientX:x,clientY:10,pointerId:id,isPrimary:id===1,pointerType:'touch',
}));
const mouse=(type:string)=>button.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,detail:1}));
const shortcut=(repeat=false)=>button.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Enter',shiftKey:true,repeat}));
const hint=()=>document.getElementById(button.getAttribute('aria-describedby')!)?.textContent;

it.each([true,false])('keeps a short touch and a long press distinct when searchFirst=%s',async first=>{
  await render(first);
  const primary=first?search:toggle,alternate=first?toggle:search;
  pointer('pointerdown');vi.advanceTimersByTime(499);pointer('pointerup',14);pointer('pointerout');mouse('click');
  expect(primary).toHaveBeenCalledOnce();expect(alternate).not.toHaveBeenCalled();
  pointer('pointerdown');vi.advanceTimersByTime(500);
  expect(alternate).toHaveBeenCalledOnce();
  expect(mouse('contextmenu')).toBe(false);
  pointer('pointerup');mouse('click');
  expect(primary).toHaveBeenCalledOnce();expect(alternate).toHaveBeenCalledOnce();
  pointer('pointerdown');pointer('pointerup');mouse('click');
  expect(primary).toHaveBeenCalledTimes(2);
});

it('handles a context menu before the hold timer without also firing a click',async()=>{
  await render();
  pointer('pointerdown');vi.advanceTimersByTime(350);mouse('contextmenu');
  vi.advanceTimersByTime(500);pointer('pointerup');mouse('click');
  expect(toggle).toHaveBeenCalledOnce();expect(search).not.toHaveBeenCalled();
});

it('reflects both actions and open state for keyboard and screen reader users',async()=>{
  await render();
  expect(button.getAttribute('aria-label')).toBe('搜索书籍');
  expect(button.getAttribute('aria-keyshortcuts')).toBe('Shift+Enter');
  expect(hint()).toContain('筛选书架');
  expect(shortcut()).toBe(false);expect(shortcut(true)).toBe(false);
  expect(toggle).toHaveBeenCalledOnce();expect(search).not.toHaveBeenCalled();
  await render(false,true);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(button.getAttribute('aria-label')).toBe('收起书架筛选');
  expect(hint()).toContain('搜索书籍');
  shortcut();button.click();
  expect(search).toHaveBeenCalledOnce();expect(toggle).toHaveBeenCalledTimes(2);
  await render(false,false);
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(button.getAttribute('aria-label')).toBe('筛选书架');
});

it('cancels drift, displaced release, leaving, interruption and additional touches',async()=>{
  await render();
  for(const cancel of [()=>pointer('pointermove',40),()=>pointer('pointerup',30),()=>pointer('pointerout'),
    ()=>pointer('pointercancel'),()=>pointer('pointerdown',12,2)]){
    pointer('pointerdown');cancel();vi.advanceTimersByTime(600);
    pointer('pointerup');mouse('click');
  }
  expect(search).not.toHaveBeenCalled();expect(toggle).not.toHaveBeenCalled();
  pointer('pointerdown');pointer('pointercancel');button.click();
  expect(search).toHaveBeenCalledOnce();
});

it('stops a pending press on leaving the shelf',async()=>{
  await render();pointer('pointerdown');
  await act(async()=>root.render(null));vi.advanceTimersByTime(600);
  expect(toggle).not.toHaveBeenCalled();expect(search).not.toHaveBeenCalled();
});
