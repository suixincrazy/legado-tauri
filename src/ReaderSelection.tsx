import { useEffect, useRef, useState, type RefObject } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { Modal } from './ui';
import type { Book } from './model';
import * as storage from './storage';
import { newReplaceRule, type ReplaceRule } from './replacement';
import { openSourceBrowser } from './source-browser';
import { shareText } from './sharing';
import { writeClipboardText } from './clipboard';

function SelectionSpeechButton({continuous,toggle,read}:{continuous:boolean;toggle:()=>void;read:()=>void}){
  const press=useRef<{timer:number;id:number;x:number;y:number}|null>(null),suppress=useRef(false);
  const stop=()=>{if(press.current)clearTimeout(press.current.timer);press.current=null;};
  const cancel=()=>{stop();suppress.current=true;};
  const switchMode=()=>{cancel();toggle();};
  const move=(event:React.PointerEvent)=>{
    const start=press.current;
    if(start&&(event.pointerId!==start.id||Math.hypot(event.clientX-start.x,event.clientY-start.y)>10))cancel();
  };
  useEffect(()=>stop,[]);
  return <button type="button" title="长按或按 Shift+F10 切换朗读范围" aria-keyshortcuts="Shift+F10" style={{WebkitTouchCallout:'none'}}
    onPointerDown={event=>{
      stop();suppress.current=false;
      if(event.isPrimary===false){cancel();return;}
      if(event.button===0)press.current={id:event.pointerId,x:event.clientX,y:event.clientY,timer:window.setTimeout(switchMode,500)};
    }}
    onPointerMove={move} onPointerUp={event=>{move(event);stop();}} onPointerCancel={cancel} onPointerLeave={cancel}
    onContextMenu={event=>{event.preventDefault();if(!suppress.current)switchMode();}}
    onKeyDown={event=>{if(event.key==='ContextMenu'||event.key==='F10'&&event.shiftKey){event.preventDefault();if(!event.repeat)switchMode();}}}
    onClick={event=>{stop();if(!suppress.current||event.detail===0)read();suppress.current=false;}}>
    {continuous?'连续朗读':'朗读'}
  </button>;
}

export function ReaderSelection({viewport,book,enabled,bookmark,notify,dictionary,highlight,search,replaced,read,continuous,toggleContinuous}:{continuous:boolean;toggleContinuous:()=>void;viewport:RefObject<HTMLDivElement|null>;book:Book;enabled:boolean;bookmark:(start:number|undefined,text:string)=>void;notify:(text:string)=>void;dictionary:(text:string)=>void;highlight:(start:number,end:number)=>void;search:(text:string,position?:number)=>void;replaced:()=>void;read:(start:number,end?:number)=>void}) {
  const [selection,setSelection]=useState<{text:string;top:number;start:number;end:number}|null>(null),[replace,setReplace]=useState(''),[replacement,setReplacement]=useState(''),[name,setName]=useState('');
  useEffect(()=>{
    const position=(node:Node,offset:number)=>{const element=(node instanceof Element?node:node.parentElement)?.closest<HTMLElement>('[data-text-start]');if(!element)return -1;const range=document.createRange();range.selectNodeContents(element);range.setEnd(node,offset);return Number(element.dataset.textStart)+range.toString().length;};
    const change=()=>{const current=window.getSelection(),node=viewport.current?.querySelector('.chapter-body');if(!enabled||!current||!current.rangeCount||current.isCollapsed||!node?.contains(current.anchorNode)||!node.contains(current.focusNode)){setSelection(null);return;}const text=current.toString().trim();if(!text){setSelection(null);return;}const range=current.getRangeAt(0),rect=range.getBoundingClientRect();setSelection({text,top:rect.top-52,start:position(range.startContainer,range.startOffset),end:position(range.endContainer,range.endOffset)});};
    // A selection can change while the speech panel is closing, before this listener is re-enabled.
    change();
    document.addEventListener('selectionchange',change);return()=>document.removeEventListener('selectionchange',change);
  },[viewport,enabled,book.chapter]);
  const [preview,setPreview]=useState<{text:string;message:string}|null>(null),[busy,setBusy]=useState(false);
  const pending=useRef<symbol|null>(null);
  const closePreview=()=>{pending.current=null;setBusy(false);setPreview(null);};
  useEffect(()=>{
    closePreview();
    return ()=>{pending.current=null;};
  },[book.id,book.chapter,enabled]);
  useEffect(()=>{setSelection(null);window.getSelection()?.removeAllRanges();},[book.id,book.chapter]);
  const clear=()=>{setSelection(null);window.getSelection()?.removeAllRanges();};
  const send=async(text:string,action:'copy'|'share')=>{
    if(pending.current)return;
    const request=Symbol(),range=window.getSelection()?.rangeCount?window.getSelection()!.getRangeAt(0):null;
    pending.current=request;setBusy(true);
    try{
      if(action==='copy')await writeClipboardText(text);
      else if(!await shareText(text))return;
      if(pending.current!==request)return;
      if(action==='copy')notify('已复制');
      setPreview(null);
      const current=window.getSelection();
      if(current?.rangeCount&&current.getRangeAt(0)===range)clear();
    }catch{
      if(pending.current!==request)return;
      setPreview({text,message:action==='copy'?'复制失败，请选中下方文字手动复制。':'无法打开系统分享，请复制下方选文。'});
      clear();
    }finally{
      if(pending.current===request){pending.current=null;setBusy(false);}
    }
  };
  const run=async(action:()=>Promise<void>)=>{try{await action();clear();}catch(error){notify(String(error));}};
  const readSelection=(fromHere=false)=>{if(!selection||selection.start<0)return;read(selection.start,fromHere?undefined:selection.end);clear();};
  return <>{enabled&&selection&&<div className="reader-selection" role="toolbar" aria-label="选中文字操作" style={{'--selection-top':selection.top+'px'} as React.CSSProperties} onPointerDown={event=>event.preventDefault()}>
    <button onClick={()=>{setReplace(selection.text);setReplacement('');setName(selection.text.slice(0,40));clear();}}>替换</button><button disabled={busy} onClick={()=>void send(selection.text,'copy')}>复制</button><button onClick={()=>{bookmark(selection.start<0?undefined:selection.start,selection.text);clear();}}>书签</button><button disabled={selection.start<0||selection.end<=selection.start} onClick={()=>{highlight(selection.start,selection.end);clear();}}>高亮</button>
    <SelectionSpeechButton continuous={continuous} toggle={toggleContinuous} read={()=>readSelection(continuous)}/>
    <button onClick={()=>readSelection(true)}>从此处朗读</button><button onClick={()=>{dictionary(selection.text);clear();}}>词典</button><button onClick={()=>{search(selection.text,selection.start<0?undefined:selection.start);clear();}}>正文搜索</button><button onClick={()=>run(async()=>{const url=`https://www.baidu.com/s?wd=${encodeURIComponent(selection.text)}`;if(isTauri())await openSourceBrowser({url,title:selection.text,mode:'login'});else window.open(url,'_blank','noopener,noreferrer');})}>浏览器</button>
    <button disabled={busy} onClick={()=>void send(selection.text,'share')}>分享</button>
  </div>}
  {preview&&<div className="selection-share"><Modal title="分享选文" page={false} centered close={closePreview}>
    <p role="alert">{preview.message}</p>
    <label className="field">选中文字<textarea readOnly rows={4} value={preview.text}/></label>
    <div className="source-actions"><button onClick={closePreview}>取消</button><button disabled={busy} onClick={()=>void send(preview.text,'copy')}>复制选文</button></div>
  </Modal></div>}
  {replace&&<Modal title="替换" page={false} centered close={()=>setReplace('')}><label className="field">名称<input aria-label="替换规则名称" value={name} onChange={event=>setName(event.target.value)}/></label><label className="field">替换内容<textarea aria-label="选文替换内容" value={replace} onChange={event=>setReplace(event.target.value)}/></label><label className="field">替换为<textarea aria-label="选文替换为" value={replacement} onChange={event=>setReplacement(event.target.value)}/></label><p className="subtle">作用范围：{book.name}</p><div className="source-actions"><button onClick={()=>setReplace('')}>取消</button><button onClick={()=>run(async()=>{const rules=await storage.preference<ReplaceRule[]>('replaceRules',[]);await storage.put('settings','replaceRules',[...rules,{...newReplaceRule(),name:name||replace,pattern:replace,replacement,isRegex:false,scope:book.name,order:rules.length}]);setReplace('');replaced();})}>保存</button></div></Modal>}</>;
}
