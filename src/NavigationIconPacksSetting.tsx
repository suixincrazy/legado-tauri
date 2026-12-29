import {useLayoutEffect,useRef,useState} from 'react';
import {Check,ChevronRight,EllipsisVertical,FileArchive,Plus} from 'lucide-react';
import {Modal} from './ui';
import {NavigationIcon} from './MainNavigation';
import {pickFiles} from './files';
import {sendIconPack} from './navigation-icon-pack-transfer';
import {MAIN_PAGES,type MainPage,type NavigationIconPack,type NavigationIconPacks,type NavigationIcons,type Settings} from './model';
import {MAIN_PAGE_LABELS as labels,NAVIGATION_ICON_STATES as states,NAVIGATION_ICON_STATE_LABELS as stateLabels,prepareNavigationIcon,type NavigationIconState} from './navigation-icons';
import {BUILTIN_ICON_PACK,ICON_PACK_NAME_LIMIT,MAX_ICON_PACKS,iconPackFilename,removeIconPack,saveIconPack,withAssignedIcon} from './navigation-icon-packs';
import {importIconPack,type IconPackDraft,type IconPackImage} from './navigation-icon-pack-import';
import {pickZipSource} from './local-zip-picker';
import {ICON_PACK_ZIP_LIMIT} from './local-zip-model';

type Props={prefs:Settings;save:(next:NavigationIconPacks)=>Promise<void>};
type Slot={page:MainPage;state:NavigationIconState;label:string};
const errorText=(error:unknown)=>error instanceof Error?error.message:'操作失败，请重试';
const showMessage=(node:HTMLElement|null)=>node?.scrollIntoView?.({block:'nearest'});
function editDraft(pack:NavigationIconPack):IconPackDraft{
  const images:IconPackImage[]=[];
  for(const page of MAIN_PAGES)for(const state of states){
    const src=pack.icons[page]?.[state];
    if(src)images.push({name:iconPackFilename(page,state),src});
  }
  return {...pack,images};
}

export function NavigationIconPacksSetting(props:Props){
  const [open,setOpen]=useState(false);
  const {items,active}=props.prefs.navigationIconPacks;
  const current=active===BUILTIN_ICON_PACK?'内置图标':items.find(row=>row.id===active)?.name??'个人图标';
  return <>
    <button type="button" className="setting-row" aria-label="底栏图集" aria-haspopup="dialog" aria-describedby="icon-pack-summary"
      onClick={e=>{e.currentTarget.focus({preventScroll:true});setOpen(true);}}>
      <span>底栏图集<small id="icon-pack-summary">{current} · 已保存 {items.length} 套</small></span><ChevronRight aria-hidden="true"/>
    </button>
    {open&&<PackList {...props} close={()=>setOpen(false)}/>}
  </>;
}

type Choice={id:string|null;name:string;icons:NavigationIcons};
function PackCard({row,current,disabled,select,manage}:{
  row:Choice;current:boolean;disabled:boolean;select:()=>void;manage?:()=>void;
}){
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const start=useRef({x:0,y:0}),held=useRef(false);
  const stop=()=>clearTimeout(timer.current);
  useLayoutEffect(()=>stop,[]);
  return <div className={'pack-card'+(current?' current':'')}>
    <button type="button" className="pack-select" aria-label={'使用'+row.name} aria-pressed={current} disabled={disabled}
      onPointerDown={e=>{
        held.current=false;
        if(!manage||!e.isPrimary||e.button!==0)return;
        const node=e.currentTarget;
        start.current={x:e.clientX,y:e.clientY};stop();
        timer.current=setTimeout(()=>{held.current=true;node.focus({preventScroll:true});manage();},550);
      }} onPointerMove={e=>{if(Math.hypot(e.clientX-start.current.x,e.clientY-start.current.y)>10)stop();}}
      onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop}
      onContextMenu={e=>{if(manage){e.preventDefault();stop();if(!held.current){e.currentTarget.focus({preventScroll:true});manage();}}}}
      onClick={e=>{
        if(held.current&&e.detail){held.current=false;return;}
        if(!current)select();
      }}>
      <span className="pack-preview" aria-hidden="true">
        {MAIN_PAGES.map(page=><NavigationIcon key={page} page={page} icons={row.icons} selected/>)}
      </span>
      <span className="pack-name">{row.name}</span>
      <span className="pack-mark">{current&&<><Check size={16} aria-hidden="true"/>使用中</>}</span>
    </button>
    {manage&&<button type="button" className="icon-button" aria-label={'管理'+row.name} aria-haspopup="dialog" disabled={disabled}
      onClick={e=>{e.currentTarget.focus({preventScroll:true});manage();}}><EllipsisVertical size={20}/></button>}
  </div>;
}

function PackList({prefs,save,close}:Props&{close:()=>void}){
  const packs=prefs.navigationIconPacks;
  const [draft,setDraft]=useState<IconPackDraft>(),[menu,setMenu]=useState<NavigationIconPack>(),[remove,setRemove]=useState<NavigationIconPack>();
  const [status,setStatus]=useState(''),[error,setError]=useState(''),[saving,setSaving]=useState(false);
  const task=useRef<AbortController|null>(null),fallback=useRef<HTMLButtonElement>(null);
  const busy=!!status||saving;
  useLayoutEffect(()=>()=>task.current?.abort(),[]);
  const defaults:Choice[]=[{name:'内置图标',id:BUILTIN_ICON_PACK,icons:{}},{name:'个人图标',id:null,icons:prefs.navigationIcons}];
  async function run(label:string,action:(signal:AbortSignal)=>Promise<void>){
    if(task.current||saving)return;
    const controller=new AbortController();
    task.current=controller;setError('');setStatus(label);
    try{await action(controller.signal);}
    catch(err){if(!controller.signal.aborted)setError(errorText(err));}
    finally{if(!controller.signal.aborted){task.current=null;setStatus('');}}
  }
  function chooseZip(){
    void run('正在选择图集…',async signal=>{
      const source=await pickZipSource(ICON_PACK_ZIP_LIMIT);
      if(signal.aborted||!source)return;
      const pending=await importIconPack(source,signal,text=>{if(!signal.aborted)setStatus(text);});
      if(!signal.aborted)setDraft(pending);
    });
  }
  function send(pack:NavigationIconPack,share:boolean){
    setMenu(undefined);
    void run(share?'正在打开分享…':'正在导出…',async()=>{
      await sendIconPack(pack,share);
    });
  }
  async function commit(change:()=>NavigationIconPacks){
    if(busy)return;
    setSaving(true);setError('');
    try{
      await save(change());
      if(remove)requestAnimationFrame(()=>fallback.current?.focus());
      setRemove(undefined);setDraft(undefined);
    }catch(err){setError(errorText(err));}
    finally{setSaving(false);}
  }
  const alert=error&&<p role="alert" ref={showMessage}>{error}</p>;
  return <div className="icon-packs">
    <Modal title="底栏图集" close={()=>{if(!saving)close();}} bodyClassName="pack-body"
      actions={<button type="button" aria-label="导入图集" ref={fallback} className="pack-toolbar"
        aria-disabled={busy||packs.items.length>=MAX_ICON_PACKS}
        onClick={e=>{if(busy||packs.items.length>=MAX_ICON_PACKS)return;e.currentTarget.focus({preventScroll:true});chooseZip();}}>
        <FileArchive size={19} aria-hidden="true"/>导入
      </button>}>
      <div className="pack-content">
        {status&&<div role="status" ref={showMessage}>{status}</div>}
        {!draft&&!remove&&alert}
        <div className="pack-grid">
          {defaults.map(row=><PackCard key={row.name} row={row} disabled={busy} current={packs.active===row.id}
            select={()=>void commit(()=>({...packs,active:row.id}))}/>)}
          {packs.items.map(row=><PackCard key={row.id} row={row} disabled={busy} current={packs.active===row.id}
            select={()=>void commit(()=>({...packs,active:row.id}))} manage={()=>{setError('');setMenu(row);}}/>)}
        </div>
        <p>点按切换图标。长按已导入的图集或点右下角菜单，可编辑、导出、分享或删除。</p>
        <p>个人图标在“主界面设置 → 导航栏图标”中编辑。未配置的入口使用内置图标。</p>
        <p>已保存 {packs.items.length} / {MAX_ICON_PACKS} 套。{packs.items.length>=MAX_ICON_PACKS?'请先删除一套再导入。':'导入 ZIP 后可预览和分配图片。'}</p>
        <p>ZIP 最大 16 MB，最多 64 项，解压合计不超过 32 MB。支持 PNG、JPEG 和 WebP，每张不超过 5 MB，宽高不超过 4096 像素。</p>
      </div>
    </Modal>
    {menu&&<Modal title="管理图集" page={false} centered bodyClassName="nav-icon-actions" close={()=>setMenu(undefined)}>
      <strong>{menu.name}</strong>
      <button type="button" onClick={()=>{setDraft(editDraft(menu));setMenu(undefined);}}>编辑图集</button>
      <button type="button" onClick={()=>send(menu,false)}>导出 ZIP</button>
      <button type="button" onClick={()=>send(menu,true)}>分享图集</button>
      <button type="button" onClick={()=>{setRemove(menu);setMenu(undefined);}}>删除图集</button>
    </Modal>}
    {remove&&<Modal title="删除图集" page={false} centered bodyClassName="pack-delete" close={()=>{if(!saving){setError('');setRemove(undefined);}}}>
      <p>删除“{remove.name}”？{packs.active===remove.id?'底栏将切回个人图标。':''}</p>
      <div className="pack-buttons">
        <button type="button" disabled={saving} onClick={()=>{setError('');setRemove(undefined);}}>取消</button>
        <button type="button" disabled={saving} onClick={()=>void commit(()=>removeIconPack(packs,remove.id))}>确认删除</button>
      </div>
      {alert}
    </Modal>}
    {draft&&<PackEditor initial={draft} save={value=>void commit(()=>saveIconPack(packs,value,draft.id))}
      saving={saving} error={error} close={()=>{setDraft(undefined);setError('');}}/>}
  </div>;
}

function PackEditor({initial,save,saving,error,close}:{
  initial:IconPackDraft;save:(draft:Pick<NavigationIconPack,'name'|'icons'>)=>void;saving:boolean;error:string;close:()=>void;
}){
  const [name,setName]=useState(initial.name),[icons,setIcons]=useState(initial.icons),[images,setImages]=useState(initial.images);
  const [slot,setSlot]=useState<Slot>(),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const active=useRef<AbortController|null>(null);
  useLayoutEffect(()=>()=>active.current?.abort(),[]);
  function dismiss(){
    active.current?.abort();active.current=null;setBusy(false);setSlot(undefined);setMessage('');
  }
  function assign(src?:string){
    if(!slot)return;
    setIcons(withAssignedIcon(icons,slot.page,slot.state,src));dismiss();
  }
  async function chooseFile(){
    if(active.current)return;
    const controller=new AbortController(),{signal}=controller;
    active.current=controller;setMessage('');setBusy(true);
    try{
      const [file]=await pickFiles(['png','jpg','jpeg','webp']);
      if(signal.aborted||!file)return;
      const src=await prepareNavigationIcon(file.bytes,signal);
      if(signal.aborted)return;
      if(!images.some(image=>image.src===src))setImages([...images,{name:file.name,src}]);
      assign(src);
    }catch(err){if(!signal.aborted)setMessage(errorText(err));}
    finally{if(!signal.aborted){active.current=null;setBusy(false);}}
  }
  const count=MAIN_PAGES.reduce((total,page)=>total+states.filter(state=>icons[page]?.[state]).length,0);
  return <>
    <Modal title={initial.id?'编辑图集':'分配图标'} bodyClassName="pack-body" close={()=>{if(!saving)close();}}
      actions={<button type="button" className="pack-toolbar" disabled={saving||!name.trim()||!count}
        onClick={()=>save({name,icons})}>保存图集</button>}>
      <div className="pack-editor">
        <label>图集名称<input type="text" autoComplete="off" aria-label="图集名称" disabled={saving}
          value={name} onChange={e=>setName(Array.from(e.target.value).slice(0,ICON_PACK_NAME_LIMIT).join(''))}/></label>
        <p>已分配 {count} / 8。点格子选择或清除图片，至少分配一张。</p>
        <div className="nav-icon-row nav-icon-head"><span>入口</span><span>未选中</span><span>已选中</span></div>
        {MAIN_PAGES.map(page=><div className="nav-icon-row" key={page}>
          <div><NavigationIcon page={page} icons={icons} selected/><span>{labels[page]}</span></div>
          {states.map(state=>{
            const src=icons[page]?.[state],label=labels[page]+stateLabels[state]+'图标';
            return <button type="button" key={state} disabled={saving} aria-label={'分配'+label} aria-haspopup="dialog"
              onClick={e=>{e.currentTarget.focus({preventScroll:true});setSlot({page,state,label});}}>
              {src?<img className="nav-image" src={src} alt="已分配"/>:<Plus size={22} aria-hidden="true"/>}
            </button>;
          })}
        </div>)}
        {error&&<p role="alert" ref={showMessage}>{error}</p>}
        <p>只分配一张时两种状态共用。只分配已选中图标时，未选中会淡化显示。</p>
        <p>同名图集会自动编号。仅保存已分配的图标，{initial.id?'当前选择不变。':'保存后立即使用。'}</p>
      </div>
    </Modal>
    {slot&&<Modal title={slot.label} page={false} bodyClassName="pack-palette" close={dismiss}>
      <div className="pack-buttons">
        <button type="button" disabled={busy} onClick={()=>void chooseFile()}>本地图片</button>
        <button type="button" disabled={busy||!icons[slot.page]?.[slot.state]} onClick={()=>assign()}>清除分配</button>
      </div>
      {busy&&<p role="status">正在读取图片…</p>}
      {message&&<p role="alert" ref={showMessage}>{message}</p>}
      <div className="pack-images">
        {images.map(({src,name},index)=><button key={index} type="button" title={name} disabled={busy}
          aria-label={'选择 '+name} aria-pressed={icons[slot.page]?.[slot.state]===src}
          onClick={()=>assign(src)}><img src={src} alt=""/><span>{name}</span></button>)}
      </div>
    </Modal>}
  </>;
}
