import { createContext, useContext, useEffect, useRef, useMemo, useId, useState, useSyncExternalStore, type CSSProperties, type DOMAttributes, type PointerEvent, type ReactNode } from 'react';
import { GripVertical, History } from 'lucide-react';
import {useShelfReorder} from './useShelfReorder';
import { Cover, Modal } from './ui';
import {shelfTagOptions,shelfTags,type ShelfTagSettings} from './shelf-tags';
import {ShelfTagColors} from './ShelfTagColors';
import {ShelfCardColor} from './ShelfCardColor';
import {cardColorLabels,shelfCardStyle,type CardColorKey} from './shelf-card-colors';
import {cssColor,themeColors} from './theme-model';
import { LegadoIcon } from './LegadoIcon';
import { progress, readingCatalog, SHELF_LIST_WIDTH, SHELF_GRID_WIDTH, type Book, type Settings, type ShelfLayoutConfig } from './model';
import {shelfIntroLines,shelfIntroText} from './shelf-intro';
import { shelfSortOptions,unreadChapters,folderCoverCount,immersiveGrid,shelfBookType,shelfSummary,shelfRecentProgress,shelfLayoutFor,shelfTimeAgo,validChapterTime,validShelfFolderLayouts,type ShelfOrientation } from './bookshelf-model';

const landscapeQuery=typeof window==='undefined'?undefined:window.matchMedia?.('(orientation: landscape)');
function subscribeOrientation(onChange:()=>void) {
  landscapeQuery?.addEventListener('change',onChange);
  return ()=>landscapeQuery?.removeEventListener('change',onChange);
}
const shelfOrientation=():ShelfOrientation=>landscapeQuery?.matches?'landscape':'portrait';
export function useShelfOrientation() {
  return useSyncExternalStore<ShelfOrientation>(subscribeOrientation,shelfOrientation,()=>'portrait');
}

function useShelfPress(open:()=>void,detail:()=>void) {
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),held=useRef(false),opened=useRef(false),origin=useRef<{id:number;x:number;y:number}|null>(null);
  const stop=()=>clearTimeout(timer.current);
  const cancel=()=>{stop();held.current=true;origin.current=null;};
  const move=(event:PointerEvent)=>{const start=origin.current;if(start&&event.pointerId===start.id&&Math.hypot(event.clientX-start.x,event.clientY-start.y)>10)cancel();};
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  const handlers:DOMAttributes<HTMLButtonElement>={
    onClick:event=>{if(event.detail===0||!held.current)open();held.current=false;},
    onPointerDown:event=>{
      stop();if(event.isPrimary===false){cancel();return;}
      held.current=false;opened.current=false;if(event.button!==0)return;
      origin.current={id:event.pointerId,x:event.clientX,y:event.clientY};
      timer.current=setTimeout(()=>{held.current=true;opened.current=true;detail();},500);
    },
    onPointerUp:event=>{move(event);stop();origin.current=null;},
    onPointerCancel:cancel,onPointerMove:move,
    onContextMenu:event=>{event.preventDefault();stop();if(!opened.current&&!held.current){opened.current=true;detail();}held.current=true;}
  };
  return {handlers,stop};
}

type ShelfActions={open:(book:Book)=>void;detail:(book:Book)=>void};
function ShelfRecentReading({book,open,detail}:ShelfActions&{book:Book}) {
  const {handlers}=useShelfPress(()=>open(book),()=>detail(book));
  const saved=book.legacy?.durChapterTitle;
  const title=book.chapters.length?book.chapters[book.chapter]?.title:typeof saved==='string'?saved:'';
  const chapter=title?.trim()||'尚未开始阅读',percent=shelfRecentProgress(book);
  return <button type="button" className="shelf-recent" aria-label={`继续阅读 ${book.name}，${chapter}，${percent}%`} {...handlers}>
    <span>继续阅读</span><span className="shelf-recent-name">{book.name}</span>
    <span className="shelf-recent-chapter">{chapter}</span><span>{percent}%</span><LegadoIcon name="ic_arrow_right" size={16}/>
  </button>;
}

export function ShelfHeader({books,prefs,filter,setFilter,filtering,open,detail}:ShelfActions&{books:Book[];prefs:Settings;filter:string;setFilter:(value:string)=>void;filtering?:boolean}) {
  const {recent,readingCount}=useMemo(()=>shelfSummary(books),[books]);
  const showRecent=prefs.shelfShowRecentReading&&recent;
  if(!prefs.showShelfStatus&&!showRecent)return null;
  return <div className="shelf-header">
    {prefs.showShelfStatus&&<div className="shelf-tools"><span>共 {books.length} 本 · 在读 {readingCount} 本</span>
      {!filtering&&books.length>0&&<input aria-label="筛选书架" placeholder="书名、作者或标签" value={filter} onChange={e=>setFilter(e.target.value)}/>}
    </div>}
    {showRecent&&<ShelfRecentReading key={recent.id} book={recent} open={open} detail={detail}/>}
  </div>;
}

const ShelfClock=createContext(0);
function hasUpdateTime(book:Book):book is Book&{latestChapterTime:number}{
  return book.kind==='online'&&validChapterTime(book.latestChapterTime);
}
function ShelfTimes({running,children}:{running:boolean;children:ReactNode}) {
  // Only the time labels subscribe, so a tick need not render the covers or rebuild the list.
  const [,setTick]=useState(0);
  useEffect(()=>{
    if(!running)return;
    let timer:number|undefined;
    const stop=()=>{window.clearInterval(timer);timer=undefined;};
    const tick=()=>setTick(n=>n+1);
    const resume=()=>{
      stop();
      if(document.hidden)return;
      tick();
      timer=window.setInterval(tick,30_000);
    };
    resume();
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('pagehide',stop);
    window.addEventListener('pageshow',resume);
    return()=>{
      stop();
      document.removeEventListener('visibilitychange',resume);
      window.removeEventListener('pagehide',stop);
      window.removeEventListener('pageshow',resume);
    };
  },[running]);
  return <ShelfClock.Provider value={Date.now()}>{children}</ShelfClock.Provider>;
}
function ShelfUpdateTime({id,time}:{id:string;time:number}) {
  const label=shelfTimeAgo(time,useContext(ShelfClock));
  return <time id={id} dateTime={new Date(time).toISOString()} aria-label={'上次更新：'+label}>{label}</time>;
}

function ShelfBook({book,prefs,compactDetails,moreInfo,sort,open,detail,reorder}:{book:Book;prefs:Settings;compactDetails:boolean;moreInfo:boolean;sort:Settings['shelfSort'];open:()=>void;detail:()=>void;reorder:(from:string,to:string)=>void}) {
  const {handlers,stop}=useShelfPress(open,detail);
  const expandedList=prefs.layout==='list'&&!compactDetails;
  const listDetails=expandedList&&moreInfo;
  const introId=useId(),showIntro=listDetails&&prefs.shelfShowIntro===true,lines=shelfIntroLines(prefs);
  const intro=useMemo(()=>showIntro?shelfIntroText(book.intro):'',[showIntro,book.intro]);
  const tagId=useId(),tags=listDetails&&prefs.shelfShowTags===true?shelfTags(book,prefs):[];
  const colors=prefs.shelfCustomTagColors===true?prefs.shelfTagColors:undefined;
  const bylineId=useId(),badgeId=useId(),unread=unreadChapters(book);
  const showBadge=prefs.shelfUnread&&unread>0;
  const updated=showBadge&&prefs.shelfShowUnreadNew&&book.hasNewChapters===true;
  const badge=showBadge&&<span className="shelf-unread" data-new={updated||undefined} id={updated?badgeId:undefined}
    role={updated?'img':undefined} aria-label={updated?(compactDetails?'有新章节':`有新章节，未读 ${unread} 章`):undefined}>
    {updated&&<History size={12} aria-hidden="true"/>}{unread}
  </span>;
  const timeId=useId(),time=moreInfo&&prefs.shelfUpdateTime===true&&hasUpdateTime(book)
    ?<ShelfUpdateTime id={timeId} time={book.latestChapterTime}/>:null;
  const descriptions=[compactDetails?bylineId:'',tags.length?tagId:'',intro?introId:'',updated?badgeId:'',time?timeId:''].filter(Boolean).join(' ');
  const below=!!intro&&prefs.shelfIntroBelow===true;
  const synopsis=intro&&<p id={introId} className={`shelf-intro${lines===0?' shelf-intro-all':''}`} style={{WebkitLineClamp:lines||undefined}}>{intro}</p>;
  const showLatest=prefs.shelfShowLatestChapter!==false;
  const percent=prefs.shelfProgress>0&&!compactDetails&&prefs.layout!=='grid'?<small>{progress(book)}%</small>:null;
  const type=prefs.shelfShowBookType===true?shelfBookType(book):'';
  const typeLabel=type&&<span className="shelf-book-type" aria-hidden="true">{type}</span>;
  const topLabels=prefs.layout==='grid'&&(prefs.shelfName==='overlay'||immersiveGrid(prefs));
  return <article className={`book${intro?' has-shelf-intro':''}${below?' shelf-intro-below':''}`} data-book-id={book.id} data-pinned={book.pinned||undefined} draggable={sort==='manual'} onDragStart={event=>{if(sort!=='manual'||event.defaultPrevented){event.preventDefault();return;}event.dataTransfer.setData('text/legado-book',book.id);stop();}} onDragOver={event=>{if(sort==='manual')event.preventDefault();}} onDrop={event=>{if(sort!=='manual')return;event.preventDefault();const from=event.dataTransfer.getData('text/legado-book');if(from)reorder(from,book.id);}}>
    <button className={tags.length?'book-open has-shelf-tags':'book-open'} aria-describedby={descriptions||undefined} aria-label={`阅读 ${book.name}${type?`，类型：${type}`:''}`} {...handlers}>
      <div className="shelf-cover"><Cover book={book}/>
        {topLabels&&type&&badge?<div className="shelf-cover-labels">{badge}{typeLabel}</div>
          :<>{typeLabel}{prefs.layout==='grid'&&badge}</>}
      </div>
      <div className="book-meta"><h2><span className="shelf-book-name">{book.name}</span>{prefs.layout!=='grid'&&badge}</h2>{prefs.layout!=='grid'&&<>
        <p className="shelf-author"><span className="shelf-byline" id={compactDetails?bylineId:undefined}>
          {!compactDetails&&<LegadoIcon name="ic_author" size={18}/>}<span>{book.author}</span>
          {compactDetails&&<><span aria-hidden="true">•</span><span className="shelf-unread-summary">{unread}章未读</span></>}
          {prefs.layout==='compact'&&<><span>·</span><span>{book.chapters[book.chapter]?.title}</span></>}
        </span>{time}</p>
        {expandedList&&<p><LegadoIcon name="ic_history" size={18}/><span>{book.chapters[book.chapter]?.title}</span>{!moreInfo&&percent}</p>}
        {moreInfo&&(showLatest||percent)&&<p>{showLatest&&<><LegadoIcon name="ic_book_last" size={18}/><span className="shelf-latest">{readingCatalog(book).last?.title}</span></>}{percent}</p>}
        {tags.length>0&&<div className="shelf-tags" id={tagId}>{tags.map((tag,index)=>{
          const pair=colors?.length?colors[index%colors.length]:undefined;
          return <span key={tag} style={pair?{color:pair.text,backgroundColor:pair.background}:undefined}>{tag}</span>;
        })}</div>}
        {!below&&synopsis}</>}{prefs.shelfProgress>0&&<div className="shelf-progress" style={{height:prefs.shelfProgress}}><span style={{width:`${progress(book)}%`}}/></div>}</div>
      {below&&synopsis}
    </button>
    {sort==='manual'&&<button type="button" className="shelf-reorder" aria-label={`移动 ${book.name}`} title="拖至上下边缘可滚动排序，也可使用方向键" onKeyDown={e=>{
      if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();const card=e.currentTarget.closest('.book');
      const target=(['ArrowUp','ArrowLeft'].includes(e.key)?card?.previousElementSibling:card?.nextElementSibling) as HTMLElement|null;
      if(target?.dataset.bookId)reorder(book.id,target.dataset.bookId);
    }}><GripVertical size={19}/></button>}
  </article>;
}
export function Bookshelf({books,prefs,sort=prefs.shelfSort,foreground=true,open,detail,reorder}:{books:Book[];prefs:Settings;sort?:Settings['shelfSort'];foreground?:boolean;open:(book:Book)=>void;detail:(book:Book)=>void;reorder:(from:string,to:string)=>void}) {
  const colors=shelfCardStyle(prefs,prefs.layout!=='grid');
  const {active,start}=useShelfReorder(books,sort==='manual',reorder);
  const compactDetails=prefs.layout==='list'&&prefs.shelfCompactDetails===true;
  const moreInfo=prefs.layout==='compact'||(prefs.layout==='list'&&!compactDetails&&prefs.shelfShowMoreInfo!==false);
  const running=foreground&&moreInfo&&prefs.shelfUpdateTime===true&&books.some(hasUpdateTime);
  return <ShelfTimes running={running}><div onPointerDown={start} onDragStartCapture={e=>{if(active.current)e.preventDefault();}}
    className={`bookshelf ${prefs.layout==='compact'?'list compact':prefs.layout} shelf-name-${prefs.shelfName}${sort==='manual'?' manual':''}`}
    data-compact-details={compactDetails||undefined} data-card-color={colors?true:undefined} data-list-divider={prefs.layout!=='grid'&&prefs.shelfShowDivider!==false||undefined}
    data-immersive={immersiveGrid(prefs)||undefined} data-cover-shadow={prefs.shelfCoverShadow||undefined} data-small-title={prefs.shelfTitleSmallFont||undefined} data-grid-sizing={prefs.shelfGridSizing} style={{...colors,'--shelf-title-align':prefs.shelfTitleCenter===false?'start':'center','--shelf-title-lines':prefs.shelfTitleMaxLines,'--shelf-grid-width':`${prefs.shelfGridCoverWidth}px`,'--shelf-margin':`${prefs.shelfMargin}px`,'--shelf-columns':prefs.shelfColumns,'--shelf-list-align':prefs.shelfListCoverCenter===false?'flex-start':'center','--shelf-list-width':prefs.shelfListCoverWidth==null?undefined:`${prefs.shelfListCoverWidth}px`,'--shelf-list-columns':prefs.shelfListColumns} as CSSProperties}>{books.map(book=><ShelfBook key={book.id} book={book} prefs={prefs} compactDetails={compactDetails} moreInfo={moreInfo} sort={sort} open={()=>open(book)} detail={()=>detail(book)} reorder={reorder}/>)}</div></ShelfTimes>;
}
function ListColumns({label,layout,save}:{label:string;layout:ShelfLayoutConfig;save:(layout:ShelfLayoutConfig)=>void}) {
  if(layout.layout==='grid')return null;
  return <label className="option-row">{label}<select aria-label={label} className="shelf-list-columns" value={layout.listColumns??1} onChange={e=>save({...layout,listColumns:Number(e.target.value)})}>
    {[1,2,3,4,5].map(count=><option key={count} value={count}>{count} 列</option>)}
  </select></label>;
}
export function BookshelfSettings({prefs,orientation='portrait',save,close}:{prefs:Settings;orientation?:ShelfOrientation;save:(settings:Settings)=>void;close:()=>void}) {
  const [tagDraft,setTagDraft]=useState<ShelfTagSettings|null>(null);
  const [colorOpen,setColorOpen]=useState(false);
  const [cardField,setCardField]=useState<CardColorKey|null>(null);
  const trigger=useRef<HTMLButtonElement|null>(null),editing=!!tagDraft||colorOpen||!!cardField;
  const summary=shelfTagOptions.filter(([key])=>prefs[key]!==false).map(([,label])=>label).join(' · ');
  const separate=!!prefs.shelfLandscapeLayout,landscape=separate&&orientation==='landscape';
  const shelfLayout=shelfLayoutFor(prefs,orientation);
  const showInfoOptions=shelfLayout.layout!=='list'||prefs.shelfShowMoreInfo!==false;
  const adaptive=prefs.shelfGridSizing==='adaptive',fill=prefs.shelfGridSizing==='fill';
  const layoutChoices=adaptive?['列表','紧凑列表','网格']:['列表','紧凑列表','两列','三列','四列','五列','六列'];
  const layoutIndex=({layout,columns}:ShelfLayoutConfig)=>layout==='list'?0:layout==='compact'?1:adaptive?2:columns;
  const layoutChoice=(index:number,current:ShelfLayoutConfig):ShelfLayoutConfig=>({
    ...current,layout:index===0?'list':index===1?'compact':'grid',columns:index>=2&&!adaptive?index:current.columns,
  });
  const folderLayouts=validShelfFolderLayouts(prefs.shelfFolderLayouts)?prefs.shelfFolderLayouts:null;
  const folderLayout=prefs.shelfGroupStyle==='folder'&&prefs.shelfFolderLayout!=='horizontal'?folderLayouts?.[orientation]:undefined;
  const horizontalFolders=prefs.shelfGroupStyle==='folder'&&prefs.shelfFolderLayout==='horizontal';
  const hasList=shelfLayout.layout!=='grid'||(folderLayout&&folderLayout.layout!=='grid');
  const hasGrid=shelfLayout.layout==='grid'||folderLayout?.layout==='grid';
  const immersive=hasGrid&&immersiveGrid(prefs,'grid');
  const updateLimitText=prefs.shelfUpdateLimit>0?prefs.shelfUpdateLimit+' 本':'无限制';
  const folderLayoutLabel=orientation==='landscape'?'横屏文件夹布局':'竖屏文件夹布局';
  const saveLayout=(next:ShelfLayoutConfig)=>save(landscape?{...prefs,shelfLandscapeLayout:next}:{
    ...prefs,layout:next.layout,shelfColumns:next.columns,shelfListColumns:next.listColumns??1,
  });
  const selectLayout=(index:number)=>saveLayout(layoutChoice(index,shelfLayout));
  const saveFolderLayout=(next:ShelfLayoutConfig)=>{
    if(folderLayouts)save({...prefs,shelfFolderLayouts:{...folderLayouts,[orientation]:next}});
  };
  useEffect(()=>{
    if(!editing&&trigger.current){trigger.current.focus({preventScroll:true});trigger.current=null;}
    const back=(event:Event)=>{
      event.preventDefault();event.stopImmediatePropagation();
      if(cardField)setCardField(null);else if(colorOpen)setColorOpen(false);else if(editing)setTagDraft(null);else close();
    };
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape')back(event);};
    window.addEventListener('legado-back',back,true);window.addEventListener('keydown',key,true);
    return()=>{window.removeEventListener('legado-back',back,true);window.removeEventListener('keydown',key,true);};
  },[close,editing,colorOpen,cardField]);
  return <><div className="dialog-overlay" inert={editing}><div className="material-dialog bookshelf-config" role="dialog" aria-modal="true" aria-label="书架布局"><h3>书架布局</h3>
    <label className="option-row">分组样式<select aria-label="分组样式" value={prefs.shelfGroupStyle} onChange={e=>save({...prefs,shelfGroupStyle:e.target.value as Settings['shelfGroupStyle']})}><option value="tabs">顶部标签</option><option value="folder">文件夹</option></select></label>
    <label className="option-row shelf-hide-empty">隐藏空分组<input aria-label="隐藏空分组" type="checkbox" checked={prefs.shelfHideEmptyGroups===true} onChange={e=>save({...prefs,shelfHideEmptyGroups:e.target.checked})}/></label>
    {prefs.shelfGroupStyle==='tabs'&&<label className="option-row">显示更多分组按钮<input type="checkbox" aria-label="显示更多分组按钮"
      checked={prefs.shelfShowGroupMenu===true} onChange={e=>save({...prefs,shelfShowGroupMenu:e.target.checked})}/></label>}
    {prefs.shelfGroupStyle==='folder'&&<>
      <label className="option-row">显示分组书籍数量<input type="checkbox" aria-label="显示分组书籍数量"
        checked={prefs.shelfShowGroupBookCount!==false} onChange={e=>save({...prefs,shelfShowGroupBookCount:e.target.checked})}/></label>
      <label className="option-row">文件夹布局<select aria-label="文件夹布局" value={prefs.shelfFolderLayout==='horizontal'?'horizontal':'standard'} onChange={e=>save({...prefs,shelfFolderLayout:e.target.value as Settings['shelfFolderLayout']})}><option value="standard">组合封面</option><option value="horizontal">横排书籍封面</option></select></label>
      {prefs.shelfFolderLayout==='horizontal'?<label className="option-row">横排封面数量<select aria-label="横排封面数量" value={folderCoverCount(prefs)} onChange={e=>save({...prefs,shelfFolderCoverCount:Number(e.target.value)})}>{Array.from({length:10},(_,i)=><option key={i+1} value={i+1}>{i+1}</option>)}</select></label>:<>
        <label className="option-row">文件夹使用独立布局<input type="checkbox" aria-label="文件夹使用独立布局" checked={!!folderLayouts} onChange={e=>save({...prefs,shelfFolderLayouts:e.target.checked?{
          portrait:shelfLayoutFor(prefs,'portrait'),landscape:shelfLayoutFor(prefs,'landscape'),
        }:null})}/></label>
        {folderLayout&&<>
          <label className="option-row">{folderLayoutLabel}<select className="shelf-folder-orientation-choice" aria-label={folderLayoutLabel} value={layoutIndex(folderLayout)} onChange={e=>saveFolderLayout(layoutChoice(Number(e.target.value),folderLayout))}>
            {layoutChoices.map((label,index)=><option key={label} value={index}>{label}</option>)}
          </select></label>
          <ListColumns label="文件夹列表列数" layout={folderLayout} save={saveFolderLayout}/>
        </>}
      </>}
    </>}
    <label className="option-row">阅读进度<select aria-label="阅读进度" value={prefs.shelfProgress} onChange={e=>save({...prefs,shelfProgress:+e.target.value as 0|2|4})}><option value={0}>隐藏</option><option value={2}>标准（2dp）</option><option value={4}>增强（4dp）</option></select></label>
    <label className="option-row shelf-type-option">显示书籍类型<input aria-label="显示书籍类型" type="checkbox" checked={prefs.shelfShowBookType===true} onChange={e=>save({...prefs,shelfShowBookType:e.target.checked})}/></label>
    {shelfLayout.layout==='list'&&<>
      <label className="option-row">显示更多信息<input type="checkbox" aria-label="显示更多信息" aria-describedby="shelf-more-info-hint"
        checked={prefs.shelfShowMoreInfo!==false} onChange={e=>save({...prefs,shelfShowMoreInfo:e.target.checked})}/></label>
      <p className="shelf-list-hint" id="shelf-more-info-hint">{prefs.shelfCompactDetails?'关闭“精简详情”后生效。':'关闭后保留作者和当前章，隐藏最新章、更新时间、标签和简介。'}</p>
    </>}
    {showInfoOptions&&<>
      <label className="option-row shelf-latest-option">显示最新章节<input aria-label="显示最新章节" type="checkbox" checked={prefs.shelfShowLatestChapter!==false} onChange={e=>save({...prefs,shelfShowLatestChapter:e.target.checked})}/></label>
      <label className="option-row shelf-tag-option">显示标签<input aria-label="显示标签" type="checkbox" checked={prefs.shelfShowTags===true} onChange={e=>save({...prefs,shelfShowTags:e.target.checked})}/></label>
      {prefs.shelfShowTags===true&&<><button type="button" className="shelf-tag-content" aria-haspopup="dialog" aria-label="标签显示内容" aria-describedby="shelf-tag-summary" onClick={e=>{
        trigger.current=e.currentTarget;
        setTagDraft({shelfShowCustomTags:prefs.shelfShowCustomTags!==false,shelfShowSourceTags:prefs.shelfShowSourceTags!==false,shelfShowWordCount:prefs.shelfShowWordCount!==false});
      }}>标签显示内容<small id="shelf-tag-summary">{summary||'未选择显示内容'}</small></button>
      <label className="option-row shelf-color-option">自定义标签颜色<input aria-label="自定义标签颜色" type="checkbox" checked={prefs.shelfCustomTagColors===true} onChange={e=>save({...prefs,shelfCustomTagColors:e.target.checked})}/></label>
      {prefs.shelfCustomTagColors===true&&<button type="button" className="shelf-tag-content" aria-haspopup="dialog" aria-label="管理标签颜色" aria-describedby="shelf-color-summary" onClick={e=>{
        trigger.current=e.currentTarget;setColorOpen(true);
      }}>管理标签颜色<small id="shelf-color-summary">{prefs.shelfTagColors?.length?prefs.shelfTagColors.length+' 组颜色':'使用默认配色'}</small></button>}</>}
      <label className="option-row shelf-intro-option">显示书籍简介<input aria-label="显示书籍简介" type="checkbox" checked={prefs.shelfShowIntro===true} onChange={e=>save({...prefs,shelfShowIntro:e.target.checked})}/></label>
      {prefs.shelfShowIntro===true&&<><p className="shelf-intro-hint">仅普通列表显示书籍已有简介。</p><label className="option-row shelf-intro-option">简介显示在书卡下方<input aria-label="简介显示在书卡下方" type="checkbox" checked={prefs.shelfIntroBelow===true} onChange={e=>save({...prefs,shelfIntroBelow:e.target.checked})}/></label><label className="option-row shelf-intro-option">简介行数<select aria-label="简介行数" value={shelfIntroLines(prefs)} onChange={e=>save({...prefs,shelfIntroLines:Number(e.target.value)})}>{Array.from({length:10},(_,i)=><option key={i+1} value={i+1}>{i+1} 行</option>)}<option value={0}>全部</option></select></label></>}
    </>}
    {([['shelfUnread','显示未读角标'],['shelfShowUnreadNew','显示新章节更新标志'],['shelfShowWaitUpCount','显示等待更新数量'],['shelfUpdateTime','显示上次更新时间'],['shelfFastScroller','显示快速滚动条'],['shelfShowRecentReading','最近阅读'],['showShelfStatus','书架统计']] as const).map(([key,label])=><label className="option-row" key={key}>{label}<input type="checkbox" aria-label={label} checked={prefs[key]===true} onChange={e=>save({...prefs,[key]:e.target.checked})}/></label>)}
    <label className="option-row">搜索按钮优先打开搜索页面<input type="checkbox" aria-label="搜索按钮优先打开搜索页面" aria-describedby="shelf-search-first-hint"
      checked={prefs.shelfSearchFirst!==false} onChange={e=>save({...prefs,shelfSearchFirst:e.target.checked})}/></label>
    <p className="shelf-list-hint" id="shelf-search-first-hint">开启：点击搜索，长按筛选；关闭：点击筛选，长按搜索。</p>
    <label className="shelf-range"><span>书架更新数量限制</span><span>{updateLimitText}</span>
      <input type="range" min={0} max={100} aria-label="书架更新数量限制" aria-valuetext={updateLimitText} aria-describedby="shelf-update-limit-hint"
        value={prefs.shelfUpdateLimit} onChange={e=>save({...prefs,shelfUpdateLimit:Number(e.target.value)})}/>
    </label>
    <p className="shelf-list-hint" id="shelf-update-limit-hint">更新目录和下拉刷新按当前列表顺序检查。跳过的书也计入上限，设为 0 则不限制。</p>
    <label className="option-row">横屏使用独立布局<input aria-label="横屏使用独立布局" type="checkbox" checked={separate} onChange={e=>save({...prefs,shelfLandscapeLayout:e.target.checked?shelfLayoutFor(prefs,'portrait'):null})}/></label>
    <div className="shelf-config-columns"><fieldset><legend>{separate?(landscape?'横屏布局':'竖屏布局'):'横竖屏共用布局'}</legend>{layoutChoices.map((label,index)=><label key={label}><input type="radio" name="shelf-layout" checked={layoutIndex(shelfLayout)===index} onChange={()=>selectLayout(index)}/>{label}</label>)}</fieldset><fieldset><legend>排序</legend>{shelfSortOptions.map(([value,label])=><label key={label}><input type="radio" name="shelf-sort" checked={prefs.shelfSort===value} onChange={()=>save({...prefs,shelfSort:value})}/>{label}</label>)}</fieldset></div>
    <ListColumns label="书架列表列数" layout={shelfLayout} save={saveLayout}/>
    {(hasList||horizontalFolders)&&<label className="option-row">显示分隔线<input type="checkbox" aria-label="显示分隔线"
      checked={prefs.shelfShowDivider!==false} onChange={e=>save({...prefs,shelfShowDivider:e.target.checked})}/></label>}
    {(hasList||horizontalFolders)&&(['shelfCardColor','shelfCardColorDark'] as const).map(field=>{
      const value=prefs[field];
      return <button key={field} type="button" className="shelf-card-option" aria-label={cardColorLabels[field]}
        aria-haspopup="dialog" aria-describedby={field+'-summary'} onClick={e=>{trigger.current=e.currentTarget;setCardField(field);}}>
        {cardColorLabels[field]}
        <small id={field+'-summary'}>{value?<><span style={{backgroundColor:cssColor(value)}}/>{value}</>:'跟随主题'}</small>
      </button>;
    })}
    {shelfLayout.layout==='list'&&<>
      <label className="option-row">精简详情<input type="checkbox" aria-label="精简详情" aria-describedby="shelf-compact-details-hint"
        checked={prefs.shelfCompactDetails===true} onChange={e=>save({...prefs,shelfCompactDetails:e.target.checked})}/></label>
      <p className="shelf-list-hint" id="shelf-compact-details-hint">书名下只显示作者和未读章数，封面宽度不变。</p>
    </>}
    {hasList&&<fieldset className="shelf-list-sizing">
      <legend>列表封面宽度</legend>
      <label className="option-row">跟随布局<input type="checkbox" aria-label="列表封面宽度跟随布局"
        checked={prefs.shelfListCoverWidth==null}
        onChange={e=>save({...prefs,shelfListCoverWidth:e.target.checked?null:SHELF_LIST_WIDTH.initial})}/></label>
      {prefs.shelfListCoverWidth!=null&&<label className="shelf-cover-width"><span>自定义宽度</span><span>{prefs.shelfListCoverWidth}</span>
        <input type="range" aria-label="列表封面宽度" min={SHELF_LIST_WIDTH.min} max={SHELF_LIST_WIDTH.max}
          value={prefs.shelfListCoverWidth} onChange={e=>save({...prefs,shelfListCoverWidth:Number(e.target.value)})}/>
      </label>}
      <p className="shelf-list-hint">{prefs.shelfListCoverWidth==null?'普通和紧凑列表各用默认宽度。':'书架和组合封面文件夹共用。'}空间不足时自动减少列数。</p>
    </fieldset>}
    {hasList&&showInfoOptions&&prefs.shelfShowIntro===true&&<>
      <label className="option-row">封面垂直居中<input type="checkbox" aria-label="封面垂直居中" aria-describedby="shelf-list-align-hint"
        checked={prefs.shelfListCoverCenter!==false} onChange={e=>save({...prefs,shelfListCoverCenter:e.target.checked})}/></label>
      <p className="shelf-list-hint" id="shelf-list-align-hint">关闭时，列表中的书籍和文件夹封面顶部对齐。</p>
    </>}
    {hasGrid&&<fieldset className="shelf-grid-sizing">
      <legend>网格尺寸</legend>
      <label className="option-row">固定列数<input type="checkbox" aria-label="固定列数" checked={!adaptive}
        onChange={e=>save({...prefs,shelfGridSizing:e.target.checked?'fixed':'adaptive'})}/></label>
      {!immersive&&<label className="option-row">固定封面宽度<input type="checkbox" aria-label="固定封面宽度" checked={!fill}
        onChange={e=>save({...prefs,shelfGridSizing:e.target.checked?'fixed':'fill'})}/></label>}
      {(adaptive||!immersive&&!fill)&&<label className="shelf-cover-width"><span>网格封面宽度</span><span>{prefs.shelfGridCoverWidth}</span>
        <input type="range" aria-label="网格封面宽度" min={SHELF_GRID_WIDTH.min} max={SHELF_GRID_WIDTH.max}
          value={prefs.shelfGridCoverWidth} onChange={e=>save({...prefs,shelfGridCoverWidth:Number(e.target.value)})}/>
      </label>}
      <p className="shelf-list-hint">书架和组合封面文件夹共用。{immersive?
        (adaptive?'按封面宽度自动排列，再铺满列宽。':'沉浸网格下封面铺满列宽。'):
        adaptive?'按封面宽度自动调整列数。':fill?'封面随列宽缩放。':'列宽不足时，封面自动缩小。'}</p>
    </fieldset>}
    <label className="option-row">排序方向<select className="shelf-sort-direction" aria-label="排序方向" value={prefs.shelfSortDirection==='asc'||prefs.shelfSortDirection==='desc'?prefs.shelfSortDirection:'auto'} onChange={e=>save({...prefs,shelfSortDirection:e.target.value as Settings['shelfSortDirection']})}><option value="auto">默认（随排序方式）</option><option value="asc">升序</option><option value="desc">降序</option></select></label>
    <fieldset className="shelf-name-options"><legend>书名</legend>{([['show','显示'],['hide','隐藏'],['overlay','覆盖']] as const).map(([value,label])=><label key={value}><input type="radio" name="shelf-name" checked={prefs.shelfName===value} onChange={()=>save({...prefs,shelfName:value})}/>{label}</label>)}</fieldset>
    {hasGrid&&<>
      <label className="option-row">网格小号标题<input type="checkbox" aria-label="网格小号标题"
        checked={prefs.shelfTitleSmallFont} onChange={e=>save({...prefs,shelfTitleSmallFont:e.target.checked})}/></label>
      <label className="option-row">网格标题居中<input type="checkbox" aria-label="网格标题居中"
        checked={prefs.shelfTitleCenter} onChange={e=>save({...prefs,shelfTitleCenter:e.target.checked})}/></label>
    </>}
    <label className="shelf-range"><span>标题最大行数</span><span>{prefs.shelfTitleMaxLines} 行</span>
      <input type="range" min={1} max={5} aria-label="标题最大行数" aria-valuetext={prefs.shelfTitleMaxLines+' 行'} aria-describedby="shelf-title-lines-hint"
        value={prefs.shelfTitleMaxLines} onChange={e=>save({...prefs,shelfTitleMaxLines:Number(e.target.value)})}/>
    </label>
    <p className="shelf-list-hint" id="shelf-title-lines-hint">用于列表和网格封面下方的书名、文件夹名。覆盖书名和横排预览不受影响。</p>
    <label className="option-row">封面阴影<input type="checkbox" aria-label="封面阴影"
      checked={prefs.shelfCoverShadow} onChange={e=>save({...prefs,shelfCoverShadow:e.target.checked})}/></label>
    {hasGrid&&(prefs.shelfName==='show'?<p className="shelf-list-hint">书名选“隐藏”或“覆盖”后，可开启沉浸网格。</p>:<>
      <label className="option-row">沉浸网格<input type="checkbox" aria-label="沉浸网格" aria-describedby="shelf-immersive-hint"
        checked={immersive} onChange={e=>save({...prefs,shelfGridImmersive:e.target.checked})}/></label>
      <p className="shelf-list-hint" id="shelf-immersive-hint">封面直角贴边，间隔 1 像素。关闭后恢复原来的封面宽度和边距。</p>
    </>)}
    {(!immersive||shelfLayout.layout!=='grid')&&<label className="option-row">边距 {prefs.shelfMargin}<input aria-label="书架边距" type="range" min={0} max={60} value={prefs.shelfMargin} onChange={e=>save({...prefs,shelfMargin:+e.target.value})}/></label>}
    <label className="option-row">阅读状态分组<input type="checkbox" checked={prefs.shelfSmartGroups} onChange={e=>save({...prefs,shelfSmartGroups:e.target.checked})}/></label><footer><button onClick={close}>确定</button></footer>
  </div></div>
  {cardField&&<ShelfCardColor prefs={prefs} field={cardField} close={()=>setCardField(null)} save={color=>{
    save({...prefs,[cardField]:color});setCardField(null);
  }}/>}
  {colorOpen&&<ShelfTagColors primary={themeColors(prefs).primaryColor} colors={prefs.shelfTagColors??[]} close={()=>setColorOpen(false)} save={shelfTagColors=>{
    save({...prefs,shelfTagColors});setColorOpen(false);
  }}/>}
  {tagDraft&&<div className="shelf-tag-picker"><Modal title="标签显示内容" page={false} centered showClose={false} close={()=>setTagDraft(null)}>
    {shelfTagOptions.map(([key,label])=><label key={key} className="option-row">{label}<input type="checkbox" aria-label={label} checked={tagDraft[key]} onChange={e=>setTagDraft({...tagDraft,[key]:e.target.checked})}/></label>)}
    <footer><button onClick={()=>setTagDraft(null)}>取消</button><button onClick={()=>{save({...prefs,...tagDraft});setTagDraft(null);}}>确定</button></footer>
  </Modal></div>}</>;
}
