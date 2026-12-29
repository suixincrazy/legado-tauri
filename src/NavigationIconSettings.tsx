import {useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {ChevronRight,Plus} from 'lucide-react';
import {LegadoIcon} from './LegadoIcon';
import {Modal} from './ui';
import {pickFiles} from './files';
import {withAssignedIcon} from './navigation-icon-packs';
import {isNavigationIcon,prepareNavigationIcon,NAVIGATION_ICON_STATES as states,NAVIGATION_ICON_STATE_LABELS as stateName,type NavigationIconState} from './navigation-icons';
import type {MainPage,Settings} from './model';

export function IconImage({src,dimmed,children}:{src?:string;dimmed?:boolean;children:ReactNode}){
  const [failed,setFailed]=useState('');
  const valid=useMemo(()=>isNavigationIcon(src),[src]);
  if(!src||!valid||failed===src)return children;
  return <img className="nav-image" alt="" style={{opacity:dimmed ? .4 : 1}} src={src} onError={()=>setFailed(src)}/>;
}

type Entry={page:MainPage;name:string;hidden:boolean;icon:string};
type Slot={page:MainPage;state:NavigationIconState;label:string};
type Props={prefs:Settings;save:(next:Settings)=>void;entries:Entry[]};

export function NavigationIconSettings(props:Props){
  const [open,setOpen]=useState(false);
  const count=props.entries.reduce((n,{page})=>n+states.filter(state=>props.prefs.navigationIcons?.[page]?.[state]).length,0);
  return <>
    <button type="button" className="setting-row" aria-label="导航栏图标" aria-haspopup="dialog"
      aria-describedby="nav-icon-summary" onClick={e=>{
        // WebKit does not focus a button on pointer activation. Give Modal a return target.
        e.currentTarget.focus({preventScroll:true});setOpen(true);
      }}>
      <span>导航栏图标<small id="nav-icon-summary">{count?'已设置 '+count+' / '+props.entries.length*2+' 个图标':'使用默认图标'}
        {props.prefs.navigationIconPacks.active!==null?'；切回个人图标时生效':''}</small></span>
      <ChevronRight aria-hidden="true"/>
    </button>
    {open&&<IconSheet {...props} close={()=>setOpen(false)}/>}
  </>;
}

function IconSheet({prefs,save,entries,close}:Props&{close:()=>void}){
  const [menu,setMenu]=useState<Slot>(),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const latest=useRef(prefs),active=useRef<AbortController|null>(null);
  useLayoutEffect(()=>{latest.current=prefs;},[prefs]);
  useLayoutEffect(()=>()=>{active.current?.abort();},[]);
  function update({page,state}:Slot,data?:string){
    const current=latest.current;
    save({...current,navigationIcons:withAssignedIcon(current.navigationIcons,page,state,data)});
  }
  async function choose(slot:Slot){
    if(active.current)return;
    const controller=new AbortController(),{signal}=controller;
    active.current=controller;setBusy(true);setError('');setMenu(undefined);
    try{
      const [file]=await pickFiles(['png','jpg','jpeg','webp']);
      if(signal.aborted||!file)return;
      const data=await prepareNavigationIcon(file.bytes,signal);
      if(!signal.aborted)update(slot,data);
    }catch(err){
      if(!signal.aborted)setError(err instanceof Error?err.message:'无法读取图片，请重新选择');
    }finally{
      if(!signal.aborted){active.current=null;setBusy(false);}
    }
  }
  return <div className="nav-icon-layer">
    <Modal title="导航栏图标" page={false} bodyClassName="nav-icon-body" close={close}>
      <div className="nav-icon-row nav-icon-head"><span>入口</span><span>未选中</span><span>已选中</span></div>
      {prefs.navigationIconPacks.active!==null&&<p>这里的修改会保留。在“主题设置 → 底栏图集”切回个人图标后生效。</p>}
      {entries.map(({page,name,hidden,icon})=><div key={page} className="nav-icon-row">
        <div><LegadoIcon name={icon}/><span>{name}{hidden&&<small>已隐藏</small>}</span></div>
        {states.map(state=>{
          const src=prefs.navigationIcons?.[page]?.[state],label=name+stateName[state]+'图标';
          const slot={page,state,label};
          return <button type="button" key={state} aria-label={(src?'编辑':'添加')+label}
            aria-disabled={busy} onClick={e=>{
              if(busy)return;
              e.currentTarget.focus({preventScroll:true});
              setError('');
              if(src)setMenu(slot);else void choose(slot);
            }}>
            <IconImage src={src}>{src?'重选':<Plus size={22} aria-hidden="true"/>}</IconImage>
          </button>;
        })}
      </div>)}
      {busy&&<p role="status">正在读取图标…</p>}
      {error&&<p role="alert" ref={node=>{node?.scrollIntoView?.({block:'nearest'});}}>{error}</p>}
      <p>选择 PNG、JPEG 或 WebP 图片，最大 5 MB，宽高不超过 4096 像素。点图标可更换或删除。</p>
      <p>只设置一张时，两种状态共用。只设置已选中图标时，未选中会淡化显示。</p>
    </Modal>
    {menu&&<Modal title={menu.label} page={false} centered bodyClassName="nav-icon-actions" close={()=>setMenu(undefined)}>
      <button type="button" onClick={()=>void choose(menu)}>更换图片</button>
      <button type="button" onClick={()=>{update(menu);setMenu(undefined);}}>删除图标</button>
    </Modal>}
  </div>;
}
