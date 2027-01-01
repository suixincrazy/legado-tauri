import {useId,useLayoutEffect,useRef,useState,type KeyboardEvent,type Ref} from 'react';
import {Check,List} from 'lucide-react';

type Props={
  groups:string[];extraGroups:string[];current:string;
  groupName:(id:string)=>string;choose:(id:string)=>void;dismissRef:Ref<HTMLButtonElement>;
};

export function ShelfGroupMenu({groups,extraGroups,current,groupName,choose,dismissRef}:Props){
  const [open,setOpen]=useState(false);
  const id=useId(),trigger=useRef<HTMLButtonElement>(null),menu=useRef<HTMLDivElement>(null);
  function close(){
    setOpen(false);
    trigger.current?.focus({preventScroll:true});
  }
  useLayoutEffect(()=>{
    if(!open)return;
    const checked=menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]');
    checked?.focus({preventScroll:true});
    checked?.scrollIntoView?.({block:'nearest'});
  },[open,current]);
  function navigate(event:KeyboardEvent<HTMLDivElement>){
    if(event.key==='Tab'){setOpen(false);return;}
    const items=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]'));
    const index=items.findIndex(item=>item===document.activeElement);
    let next:number;
    switch(event.key){
      case 'ArrowDown':next=(index+1)%items.length;break;
      case 'ArrowUp':next=(index+items.length-1)%items.length;break;
      case 'Home':next=0;break;
      case 'End':next=items.length-1;break;
      default:return;
    }
    event.preventDefault();items[next].focus();
  }
  const item=(value:string)=><button type="button" role="menuitemradio" key={value} tabIndex={-1}
    aria-checked={current===value} onClick={()=>{choose(value);close();}}>
    <span>{groupName(value)}</span>{current===value&&<Check size={20} aria-hidden="true"/>}
  </button>;
  return <>
    <button type="button" className="icon-button shelf-group-menu-button" ref={trigger}
      aria-label="更多分组" title="更多分组" aria-haspopup="menu" aria-expanded={open} aria-controls={open?id:undefined}
      onClick={()=>open?close():setOpen(true)}
      onKeyDown={event=>{
        if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();setOpen(true);}
      }}><List aria-hidden="true"/></button>
    {open&&<>
      <button type="button" className="menu-dismiss shelf-group-menu-dismiss" tabIndex={-1} ref={dismissRef} aria-label="关闭分组菜单" onClick={close}/>
      <div ref={menu} id={id} className="shelf-group-menu" role="menu" aria-label="书架分组" onKeyDown={navigate}>
        {groups.map(item)}
        {extraGroups.length>0&&<><div role="separator"/>{extraGroups.map(item)}</>}
      </div>
    </>}
  </>;
}
