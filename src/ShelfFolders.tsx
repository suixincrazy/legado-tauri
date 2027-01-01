import type {CSSProperties} from 'react';
import type {Book,BookGroup,Settings} from './model';
import {folderCoverCount,immersiveGrid,shelfBookType,shelfFolderLayoutFor,shelfGroupBooks,shelfGroupIds,type ShelfOrientation} from './bookshelf-model';
import {shelfCardStyle} from './shelf-card-colors';
import {GroupCover} from './GroupCover';
import {Cover} from './ui';
import {ChevronRight} from 'lucide-react';
import './shelf-folders.css';

export function ShelfFolders({books,groups,prefs,orientation='portrait',filter,open,read}:{books:Book[];groups:BookGroup[];prefs:Settings;orientation?:ShelfOrientation;filter:string;open:(id:string)=>void;read?:(book:Book,groupId:string)=>void}) {
  const horizontal=prefs.shelfFolderLayout==='horizontal',count=folderCoverCount(prefs);
  const {layout,columns,listColumns}=shelfFolderLayoutFor(prefs,orientation);
  const colors=shelfCardStyle(prefs,horizontal||layout!=='grid');
  return <div className={`shelf-folders ${horizontal?'horizontal':layout} shelf-name-${prefs.shelfName}`}
    data-card-color={colors?true:undefined} data-list-divider={(horizontal||layout!=='grid')&&prefs.shelfShowDivider!==false||undefined}
    data-immersive={immersiveGrid(prefs,horizontal?'horizontal':layout)||undefined} data-cover-shadow={prefs.shelfCoverShadow||undefined} data-small-title={prefs.shelfTitleSmallFont||undefined} data-grid-sizing={prefs.shelfGridSizing} style={{...colors,'--shelf-title-align':prefs.shelfTitleCenter===false?'start':'center','--shelf-title-lines':prefs.shelfTitleMaxLines,'--shelf-grid-width':`${prefs.shelfGridCoverWidth}px`,'--shelf-columns':columns,'--shelf-list-align':prefs.shelfListCoverCenter===false?'flex-start':'center','--shelf-list-width':prefs.shelfListCoverWidth==null?undefined:`${prefs.shelfListCoverWidth}px`,'--shelf-list-columns':listColumns} as CSSProperties} aria-label="书架文件夹">{shelfGroupIds(groups,prefs,books).filter(id=>id!=='全部').map(id=>{
    const group=groups.find(group=>group.id===id),name=group?.name||id,items=shelfGroupBooks(books,id,groups,prefs,filter);
    const countText=prefs.shelfShowGroupBookCount===false?null:`${items.length} 本书`;
    const label=countText?`打开分组 ${name}，${countText}`:`打开分组 ${name}`;
    const badge=countText&&<small className="shelf-folder-count">{countText}</small>;
    if(horizontal)return <section key={id} className="shelf-folder-row" aria-label={`分组 ${name}`}><button className="shelf-folder-heading" data-shelf-group={id} aria-label={label} onClick={()=>open(id)}><span>{name}</span>{badge}<ChevronRight size={20}/></button>{items.length?<div className="shelf-folder-books" style={{gridTemplateColumns:`repeat(${count},minmax(64px,1fr))`}}>{items.slice(0,count).map(book=>{const type=prefs.shelfShowBookType===true?shelfBookType(book):'';return <button key={book.id} className="shelf-folder-book" data-folder-book={book.id} data-folder-id={id} aria-label={`阅读 ${book.name}，${book.author||'未知作者'}${type?`，类型：${type}`:''}`} onClick={()=>read?.(book,id)}><div className="shelf-folder-cover"><Cover book={book}/>{type&&<span className="shelf-book-type" aria-hidden="true">{type}</span>}</div><span>{book.name}</span></button>;})}{Array.from({length:Math.max(0,count-items.length)},(_,i)=><span key={`empty-${i}`} aria-hidden="true"/>)}</div>:<p className="shelf-folder-empty">{filter?'无匹配书籍':'空分组'}</p>}</section>;
    const showInfo=layout!=='grid'||prefs.shelfName!=='hide'||countText!==null||!items.length;
    return <button key={id} data-shelf-group={id} aria-label={label} onClick={()=>open(id)}>
      <GroupCover name={name} cover={group?.cover} books={items}/>
      {showInfo&&<span className="shelf-folder-info">
        <span className="shelf-folder-name">{name}</span>{badge}
        {!items.length&&<small className="shelf-folder-empty">{filter?'无匹配书籍':'空分组'}</small>}
      </span>}
    </button>;
  })}</div>;
}
