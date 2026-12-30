import {useLayoutEffect,useRef,useState,type CSSProperties,type PointerEvent} from 'react';
import {ChevronDown,ChevronUp,GripVertical} from 'lucide-react';
import {LegadoIcon} from './LegadoIcon';
import {Modal} from './ui';
import {IconImage,NavigationIconSettings} from './NavigationIconSettings';
import {MAIN_PAGE_LABELS as pages,MAIN_PAGE_ICON_NAMES as mainTabIcons} from './navigation-icons';
import {displayNavigationIcons} from './navigation-icon-packs';
import {MAIN_PAGES,NAVIGATION_LABEL_MODES,isNavigationOrder,type MainPage,type Book,type Settings,type Source} from './model';

export type MainTab=typeof pages[keyof typeof pages];
const labelNames={auto:'自动',selected:'选中时显示',labeled:'常驻',unlabeled:'不显示'};
type NavigationPrefs=Pick<Settings,'showDiscovery'|'showRss'|'startPage'|'navigationOrder'>;
export function startupBook(books:readonly Book[],sources:readonly Source[]):Book|undefined {
  // Unlike the bookshelf header, the launcher uses time even at the start of chapter one.
  let recent:Book|undefined;
  for(const book of books){
    if(!Number.isFinite(book.lastRead)||book.lastRead<=0)continue;
    if(!recent||book.lastRead>recent.lastRead||book.lastRead===recent.lastRead&&
      (book.added>recent.added||book.added===recent.added&&book.id<recent.id))recent=book;
  }
  if(!recent)return;
  const chapter=recent.chapters[recent.chapter];
  if(!chapter)return;
  if(chapter.content!==undefined)return recent;
  if(recent.kind!=='online')return;
  const source=sources.find(row=>row.bookSourceUrl===recent.sourceUrl);
  if(source&&source.enabled!==false&&(source.mainJs?.trim()||chapter.url&&source.ruleContent?.content))return recent;
}
function navigationPages(prefs:NavigationPrefs){
  return isNavigationOrder(prefs.navigationOrder)?prefs.navigationOrder:MAIN_PAGES;
}
function visible(page:MainPage,prefs:NavigationPrefs){
  return !(page==='discover'&&prefs.showDiscovery===false||page==='subscriptions'&&prefs.showRss===false);
}
export function mainTabs(prefs:NavigationPrefs):MainTab[] {
  return navigationPages(prefs).filter(page=>visible(page,prefs)).map(page=>pages[page]);
}
export function useMainNavigation(prefs:NavigationPrefs,ready:boolean){
  const [page,setPage]=useState<MainTab>('书架'),started=useRef(false),tabs=mainTabs(prefs);
  const tab=tabs.includes(page)?page:'书架';
  // Resolve the initial tab before the welcome screen gives way to user input.
  useLayoutEffect(()=>{
    if(!ready)return;
    if(!started.current){
      started.current=true;const initial=pages[prefs.startPage||'books'];
      const next=tabs.includes(initial)?initial:'书架';
      if(page!==next)setPage(next);
    }else if(page!==tab)setPage(tab);
  },[ready,prefs.startPage,prefs.showDiscovery,prefs.showRss,page,tab]);
  return {tab,tabs,setTab:setPage};
}
export function NavigationIcon({page,icons,selected=false}:{page:MainPage;icons:Settings['navigationIcons'];selected?:boolean}){
  const pair=icons?.[page];
  const src=selected?pair?.selected||pair?.normal:pair?.normal||pair?.selected;
  return <IconImage src={src} dimmed={!selected&&!pair?.normal}>
    <LegadoIcon name={'ic_bottom_'+mainTabIcons[page]+(selected?'_s':'_e')}/>
  </IconImage>;
}
type NavigationBarProps={tabs:MainTab[];tab:MainTab;floating?:boolean;labels:Settings['navigationLabels'];icons:Settings['navigationIcons'];onSelect:(name:MainTab)=>void};
export function MainNavigationBar({tabs,tab,floating,labels,icons,onSelect}:NavigationBarProps){
  const drag=useRef<{id:number;x:number;step:number}|null>(null);
  const [preview,setPreview]=useState<number|null>(null);
  const index=tabs.indexOf(tab);
  const offset=(x:number)=>Math.max(0,Math.min(tabs.length-1,index+(x-drag.current!.x)/drag.current!.step));
  function cancel(e:PointerEvent){
    if(drag.current?.id!==e.pointerId)return;
    drag.current=null;setPreview(null);
  }
  const capsule=floating?{
    style:{'--nav-count':tabs.length,'--nav-position':preview??index} as CSSProperties,
    'data-dragging':preview!==null,
    onPointerDown(e:PointerEvent<HTMLElement>){
      const button=(e.target as Element).closest('button[aria-current]');
      if(!button||!e.isPrimary||e.button!==0)return;
      const step=button.getBoundingClientRect().width*(getComputedStyle(button).direction==='rtl'?-1:1);
      // Capture on the bar so releasing a drag cannot click the original button.
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={id:e.pointerId,x:e.clientX,step};
    },
    onPointerMove(e:PointerEvent){
      if(drag.current?.id===e.pointerId)setPreview(offset(e.clientX));
    },
    onPointerUp(e:PointerEvent){
      if(drag.current?.id!==e.pointerId)return;
      const target=tabs[Math.round(offset(e.clientX))];
      cancel(e);onSelect(target);
    },
    onPointerCancel:cancel,onLostPointerCapture:cancel,
  }:undefined;
  return <nav className="bottom-nav" aria-label="主导航" {...capsule}>{tabs.map(name=>{
    const selected=tab===name,page=MAIN_PAGES.find(key=>pages[key]===name)!;
    // The MD3 bottom bar treats automatic mode like selected-only.
    const showLabel=labels==='labeled'||selected&&(labels==='selected'||labels==='auto');
    return <button key={name} type="button" aria-label={name} aria-current={selected?'page':undefined}
      title={name} className={selected?'selected':''} onClick={()=>onSelect(name)}>
      <NavigationIcon page={page} selected={selected} icons={icons}/>
      {showLabel&&<span className="nav-label" aria-hidden="true">{name}</span>}
    </button>;
  })}</nav>;
}
export function MainPagePicker({tabs,tab,onSelect,close}:Pick<NavigationBarProps,'tabs'|'tab'|'onSelect'>&{close:()=>void}){
  return <Modal title="切换主页面" close={close} page={false} centered bodyClassName="main-page-picker">
    {tabs.map(name=><button type="button" className="setting-row" key={name}
      aria-current={tab===name?'page':undefined} onClick={()=>onSelect(name)}><span>{name}</span></button>)}
  </Modal>;
}
type NavigationSettingsProps={prefs:Settings;save:(next:Settings)=>void};
function NavigationOrder({prefs,save}:NavigationSettingsProps){
  const order=navigationPages(prefs);
  const icons=displayNavigationIcons(prefs);
  const drag=useRef<number|null>(null);
  const [target,setTarget]=useState<MainPage|null>(null);
  const [notice,setNotice]=useState('');
  const focusAfterMove=useRef<HTMLButtonElement|null>(null);
  useLayoutEffect(()=>{
    const button=focusAfterMove.current;
    if(!button)return;
    focusAfterMove.current=null;
    const next=button.disabled?button.parentElement?.querySelector<HTMLButtonElement>('button:enabled'):button;
    next?.focus({preventScroll:true});
    next?.scrollIntoView?.({block:'nearest'});
  },[order]);
  const move=(from:number,to:number,button?:HTMLButtonElement)=>{
    if(to<0||to>=order.length||from===to)return;
    focusAfterMove.current=button??null;
    const next=[...order];
    const [moved]=next.splice(from,1);
    next.splice(to,0,moved);
    save({...prefs,navigationOrder:next});
    setNotice(pages[order[from]]+'已移至第 '+(to+1)+' 位');
  };
  const cancel=()=>{drag.current=null;setTarget(null);};
  const destination=(e:PointerEvent)=>{
    const row=document.elementFromPoint(e.clientX,e.clientY)?.closest('li');
    if(!row||row.parentElement!==e.currentTarget.closest('ol'))return null;
    return order.find(page=>page===row.dataset.page)??null;
  };
  return <section className="navigation-order" aria-labelledby="order-title">
    <div className="preference-category"><h3 id="order-title">底栏顺序</h3>
      <button type="button" disabled={order.every((p,i)=>p===MAIN_PAGES[i])} onClick={()=>{
        save({...prefs,navigationOrder:MAIN_PAGES});setNotice('已恢复默认顺序');
      }}>恢复默认顺序</button>
    </div>
    <p>拖动左侧手柄或点按箭头排序。隐藏的入口保留位置。</p>
    <ol>{order.map((page,index)=>{
      const name=pages[page],hidden=!visible(page,prefs);
      return <li key={page} data-page={page} className={target===page?'drop-target':''}
        onKeyDown={e=>{
          if(e.key!=='ArrowUp'&&e.key!=='ArrowDown'||!(e.target instanceof HTMLButtonElement))return;
          e.preventDefault();move(index,index+(e.key==='ArrowUp'?-1:1),e.target);
        }}>
        <span className="nav-grip" aria-hidden="true"
          onPointerDown={e=>{
            if(!e.isPrimary||e.button!==0)return;
            e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);
            drag.current=e.pointerId;setTarget(page);
          }} onPointerMove={e=>{if(drag.current===e.pointerId)setTarget(destination(e));}}
          onPointerCancel={cancel} onLostPointerCapture={cancel} onPointerUp={e=>{
            if(drag.current!==e.pointerId)return;
            const to=destination(e);cancel();
            if(to)move(index,order.indexOf(to));
          }}><GripVertical size={20}/></span>
        <NavigationIcon page={page} icons={icons}/>
        <span className="nav-name">{name}{hidden&&<small>已隐藏</small>}</span>
        <button type="button" className="icon-button" aria-label={'上移'+name} disabled={!index} onClick={e=>move(index,index-1,e.currentTarget)}><ChevronUp/></button>
        <button type="button" className="icon-button" aria-label={'下移'+name} disabled={index===order.length-1} onClick={e=>move(index,index+1,e.currentTarget)}><ChevronDown/></button>
      </li>;
    })}</ol>
    <span className="order-notice" role="status">{notice}</span>
  </section>;
}
export function MainNavigationSettings({prefs,save}:NavigationSettingsProps){
  return <div className="preference-list">
    <label className="setting-row"><span>自动跳转最近阅读<small id="start-reading-hint">下次启动时继续阅读，返回后显示启动页面</small></span><input type="checkbox" role="switch" aria-label="自动跳转最近阅读" aria-describedby="start-reading-hint" checked={prefs.startRecentReading===true} onChange={e=>save({...prefs,startRecentReading:e.target.checked})}/></label>
    <label className="setting-row"><span>显示发现</span><input type="checkbox" role="switch" checked={prefs.showDiscovery!==false} onChange={e=>save({...prefs,showDiscovery:e.target.checked})}/></label>
    <label className="setting-row"><span>发现页显示快速滚动条</span><input type="checkbox" role="switch" checked={prefs.showDiscoveryFastScroller===true} onChange={e=>save({...prefs,showDiscoveryFastScroller:e.target.checked})}/></label>
    <label className="setting-row"><span>显示订阅</span><input type="checkbox" role="switch" checked={prefs.showRss!==false} onChange={e=>save({...prefs,showRss:e.target.checked})}/></label>
    <label className="setting-row"><span>启动页面<small>所选入口隐藏时打开书架</small></span><select aria-label="启动页面" value={prefs.startPage||'books'} onChange={e=>save({...prefs,startPage:e.target.value as Settings['startPage']})}>{navigationPages(prefs).map(page=><option key={page} value={page}>{pages[page]}{visible(page,prefs)?null:'（已隐藏）'}</option>)}</select></label>
    <label className="setting-row"><span>导航栏标签显示方式<small id="nav-label-hint">自动模式只显示当前页的名称</small></span>
      <select aria-label="导航栏标签显示方式" aria-describedby="nav-label-hint" value={prefs.navigationLabels}
        onChange={e=>save({...prefs,navigationLabels:e.target.value as Settings['navigationLabels']})}>
        {NAVIGATION_LABEL_MODES.map(mode=><option key={mode} value={mode}>{labelNames[mode]}</option>)}
      </select>
    </label>
    <NavigationIconSettings prefs={prefs} save={save} entries={navigationPages(prefs).map(page=>({
      page,name:pages[page],hidden:!visible(page,prefs),icon:'ic_bottom_'+mainTabIcons[page]+'_e',
    }))}/>
    <NavigationOrder prefs={prefs} save={save}/>
  </div>;
}
