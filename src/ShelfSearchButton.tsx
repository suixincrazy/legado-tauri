import {useEffect,useId,useRef,type PointerEvent,type Ref} from 'react';
import {X} from 'lucide-react';
import {LegadoIcon} from './LegadoIcon';

type Props={ref?:Ref<HTMLButtonElement>;searchFirst:boolean;filtering:boolean;onSearch:()=>void;onToggleFilter:()=>void};

export function ShelfSearchButton({ref,searchFirst,filtering,onSearch,onToggleFilter}:Props){
  const hintId=useId(),filterLabel=filtering?'收起书架筛选':'筛选书架';
  const label=searchFirst?'搜索书籍':filterLabel;
  const hint='长按或按 Shift+Enter '+(searchFirst?filterLabel:'搜索书籍');
  const press=useRef<{timer:number;id:number;x:number;y:number}|null>(null),suppress=useRef(false);
  const stop=()=>{if(press.current)clearTimeout(press.current.timer);press.current=null;};
  const cancel=()=>{stop();suppress.current=true;};
  const alternate=()=>{cancel();if(searchFirst)onToggleFilter();else onSearch();};
  const move=(event:PointerEvent)=>{
    const start=press.current;
    if(start&&(event.pointerId!==start.id||Math.hypot(event.clientX-start.x,event.clientY-start.y)>10))cancel();
  };
  useEffect(()=>stop,[]);

  return <button ref={ref} type="button" className="icon-button shelf-search-button" aria-label={label} aria-expanded={filtering}
    aria-controls={filtering?'shelf-filter-bar':undefined}
    aria-keyshortcuts="Shift+Enter" aria-describedby={hintId} title={label+'，'+hint}
    onPointerDown={event=>{
      stop();suppress.current=false;
      if(event.isPrimary===false){cancel();return;}
      if(event.button===0)press.current={id:event.pointerId,x:event.clientX,y:event.clientY,timer:window.setTimeout(alternate,500)};
    }}
    onPointerMove={move} onPointerUp={event=>{move(event);stop();}} onPointerCancel={cancel}
    onPointerLeave={()=>{if(press.current)cancel();}}
    onContextMenu={event=>{event.preventDefault();if(!suppress.current)alternate();}}
    onKeyDown={event=>{
      if(event.key==='Enter'&&event.shiftKey){event.preventDefault();if(!event.repeat)alternate();}
    }}
    onClick={event=>{
      stop();
      // Keyboard and screen-reader activations have no pointer sequence.
      if(!suppress.current||event.detail===0){if(searchFirst)onSearch();else onToggleFilter();}
      suppress.current=false;
    }}>
    <LegadoIcon name="ic_search"/><span id={hintId} hidden>{hint}</span>
  </button>;
}

export function ShelfFilterBar({value,onChange,onSearch,onClose,group}:{
  value:string;onChange:(value:string)=>void;onSearch:()=>void;onClose:()=>void;group?:string;
}){
  const field=useRef<HTMLInputElement>(null);
  return <div id="shelf-filter-bar" className="shelf-filter-bar" role="search" aria-label="书架内筛选">
    <div className="shelf-filter-field">
      <LegadoIcon name="ic_search" size={20}/>
      {group&&<span id="shelf-filter-group" title={group}>{group}</span>}
      <input autoFocus ref={field} aria-label="筛选书架" aria-describedby={group?'shelf-filter-group':undefined} placeholder="书名、作者或标签" enterKeyHint="search"
        value={value} onChange={e=>onChange(e.target.value)} onKeyDown={e=>{
          if(e.key!=='Enter'||e.nativeEvent.isComposing||e.nativeEvent.keyCode===229)return;
          e.preventDefault();
          if(value.trim())onSearch();
        }}/>
      {value&&<button type="button" className="icon-button" aria-label="清空书架筛选" onClick={()=>{
        onChange('');field.current?.focus({preventScroll:true});
      }}><X/></button>}
    </div>
    <button type="button" aria-label="收起书架筛选" onClick={onClose}>收起</button>
  </div>;
}
