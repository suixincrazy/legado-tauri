// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi} from 'vitest';
import {ReaderSelection} from './ReaderSelection';
import {newBook} from './model';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import * as storage from './storage';

it('keeps the reading preference through ZIP restore, respecting ignored or missing settings',async()=>{
  await storage.put('settings','reader',{selectionReadFromHere:true});
  const saved=await readBackupArchive(await createBackupArchive());
  const omitted=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  expect(omitted.settings.selectionReadFromHere).toBeUndefined();
  await storage.put('settings','reader',{selectionReadFromHere:false});
  await storage.restoreData(saved,['reader']);expect((await storage.settings()).selectionReadFromHere).toBe(false);
  await storage.restoreData(omitted);expect((await storage.settings()).selectionReadFromHere).toBe(false);
  await storage.restoreData(saved);expect((await storage.settings()).selectionReadFromHere).toBe(true);
  delete saved.settings.selectionReadFromHere;
  await storage.restoreData(saved);expect((await storage.settings()).selectionReadFromHere).toBe(true);
});

it('does not play on hold, drag, cancel or a secondary pointer and keeps explicit playback independent',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host=document.createElement('div'),view=document.createElement('div'),root=createRoot(host);
  view.innerHTML='<article class="chapter-body"><p data-text-start="10">甲乙丙丁</p></article>';
  document.body.append(host,view);
  const viewport={current:view},book=newBook('公开选文','txt',[{title:'章节',content:'甲乙丙丁'}]);
  const toggle=vi.fn(),read=vi.fn(),noop=()=>{};
  const render=(continuous=false,enabled=true)=>act(async()=>root.render(<ReaderSelection {...{viewport,book,read,continuous,enabled}} toggleContinuous={toggle} bookmark={noop} notify={noop} dictionary={noop} highlight={noop} search={noop} replaced={noop}/>));
  const select=()=>act(async()=>{
    const text=view.querySelector('p')!.firstChild!,range=document.createRange();
    range.setStart(text,1);range.setEnd(text,3);range.getBoundingClientRect=()=>new DOMRect(0,80,40,20);
    window.getSelection()!.addRange(range);document.dispatchEvent(new Event('selectionchange'));
  });
  const button=(label:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===label)!;
  try{
    await render();await select();vi.useFakeTimers();
    const main=button('朗读');
    const press=(type:string,x=10,primary=true)=>main.dispatchEvent(new PointerEvent(type,{pointerId:1,isPrimary:primary,clientX:x,bubbles:true}));
    const release=()=>{press('pointerup');main.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));};
    for(const interrupt of [()=>press('pointermove',35),()=>press('pointercancel'),()=>press('pointerdown',10,false)]){
      press('pointerdown');interrupt();vi.advanceTimersByTime(550);release();
    }
    expect(toggle).not.toHaveBeenCalled();expect(read).not.toHaveBeenCalled();
    press('pointerdown');vi.advanceTimersByTime(550);main.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}));release();
    expect(toggle).toHaveBeenCalledOnce();expect(read).not.toHaveBeenCalled();
    await render(true);await act(async()=>button('连续朗读').click());expect(read).toHaveBeenLastCalledWith(11,undefined);
    await render(false,false);await select();expect(host.querySelector('.reader-selection')).toBeNull();
    await render();expect(button('朗读')).toBeDefined();
    await act(async()=>button('朗读').click());expect(read).toHaveBeenLastCalledWith(11,13);
    await select();await act(async()=>button('从此处朗读').click());expect(read).toHaveBeenLastCalledWith(11,undefined);
  }finally{vi.useRealTimers();await act(async()=>root.unmount());host.remove();view.remove();vi.unstubAllGlobals();}
});
