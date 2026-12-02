import type {Book,BookGroup,Settings} from './model';
import {shelfGroupBooks,shelfGroupIds} from './bookshelf-model';
import {GroupCover} from './GroupCover';
import './shelf-folders.css';

export function ShelfFolders({books,groups,prefs,filter,open}:{books:Book[];groups:BookGroup[];prefs:Settings;filter:string;open:(id:string)=>void}) {
  return <div className={`shelf-folders ${prefs.layout} shelf-name-${prefs.shelfName}`} aria-label="书架文件夹">{shelfGroupIds(groups,prefs).filter(id=>id!=='全部').map(id=>{
    const group=groups.find(group=>group.id===id),name=group?.name||id,items=shelfGroupBooks(books,id,groups,prefs,filter);
    return <button key={id} data-shelf-group={id} aria-label={`打开分组 ${name}，${items.length} 本书`} onClick={()=>open(id)}><GroupCover name={name} cover={group?.cover} books={items}/><span className="shelf-folder-info"><span className="shelf-folder-name">{name}</span><small className="shelf-folder-count">{items.length} 本书</small>{!items.length&&<small className="shelf-folder-empty">{filter?'无匹配书籍':'空分组'}</small>}</span></button>;
  })}</div>;
}
