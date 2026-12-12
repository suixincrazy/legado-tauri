// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {invoke,isTauri} from '@tauri-apps/api/core';
import {newBook} from './model';
import {ReaderSelection} from './ReaderSelection';

vi.mock('@tauri-apps/api/core',()=>({invoke:vi.fn(),isTauri:vi.fn()}));
afterEach(()=>{vi.resetAllMocks();vi.unstubAllGlobals();});

async function mount(){
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host=document.createElement('div'),view=document.createElement('div'),root=createRoot(host);
  view.innerHTML='<article class="chapter-body"><p data-text-start="0">甲 乙𠮷\n丙 丁</p></article>';
  document.body.append(view,host);
  const book=newBook('公开书籍','txt',[{title:'第一章',content:'公开正文'},{title:'第二章',content:'其他正文'}]);
  const notify=vi.fn(),noop=()=>{};
  const render=(chapter:number)=>act(async()=>root.render(<ReaderSelection viewport={{current:view}} book={{...book,chapter}} enabled continuous={false} toggleContinuous={noop} read={noop} bookmark={noop} notify={notify} dictionary={noop} highlight={noop} search={noop} replaced={noop}/>));
  await render(0);
  const select=(start=1,end=8)=>act(async()=>{
    const text=view.querySelector('p')!.firstChild!,range=document.createRange(),current=window.getSelection()!;
    range.setStart(text,start);range.setEnd(text,end);range.getBoundingClientRect=()=>new DOMRect(0,80,40,20);
    current.removeAllRanges();current.addRange(range);document.dispatchEvent(new Event('selectionchange'));
  });
  const button=(name:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===name);
  const click=(name:string)=>act(async()=>{expect(button(name)).toBeDefined();button(name)!.click();});
  const close=async()=>{await act(async()=>root.unmount());window.getSelection()?.removeAllRanges();view.remove();host.remove();};
  return {host,select,render,button,click,notify,close};
}

it.each(['Android','iPad'])('shares only the selection on %s without Web Share and lets cancellation retry',async userAgent=>{
  vi.stubGlobal('navigator',{userAgent});
  vi.mocked(isTauri).mockReturnValue(true);
  vi.mocked(invoke).mockResolvedValueOnce({json:'{"value":false}'}).mockResolvedValueOnce({json:'{"value":true}'});
  const ui=await mount();
  try{
    await ui.select(1,2);expect(ui.button('分享')).toBeUndefined();
    await ui.select();await ui.click('分享');
    const payload={title:'分享',text:'乙𠮷\n丙'};
    if(userAgent==='Android')expect(invoke).toHaveBeenCalledWith('java_bridge',{payload:JSON.stringify({operation:'share',...payload})});
    else expect(invoke).toHaveBeenCalledWith('source_browser',{request:{mode:'share',...payload}});
    expect(ui.host.querySelector('textarea')).toBeNull();expect(ui.notify).not.toHaveBeenCalled();
    await ui.click('分享');expect(ui.button('分享')).toBeUndefined();expect(invoke).toHaveBeenCalledTimes(2);
  }finally{await ui.close();}
});

it('allows manual copy on denied access and ignores late share errors after changing chapters',async()=>{
  const writeText=vi.fn().mockRejectedValueOnce(new Error('denied')),share=vi.fn().mockRejectedValueOnce(new Error('unavailable'));
  vi.stubGlobal('navigator',{share,clipboard:{writeText}});
  const ui=await mount();
  try{
    await ui.select();await ui.click('分享');expect(writeText).not.toHaveBeenCalled();
    await ui.click('复制选文');
    expect(ui.host.querySelector('textarea')?.value).toBe('乙𠮷\n丙');
    expect(ui.host.querySelector('[role=alert]')?.textContent).toContain('手动复制');
    await ui.click('取消');
    let reject!:(reason:Error)=>void;
    share.mockReturnValueOnce(new Promise((_,fail)=>{reject=fail;}));
    await ui.select();await ui.click('分享');expect(ui.button('分享')?.disabled).toBe(true);
    await ui.render(1);await act(async()=>reject(new Error('late')));
    expect(ui.host.querySelector('textarea')).toBeNull();
  }finally{await ui.close();}
});
