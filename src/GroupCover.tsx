import {useState} from 'react';
import {LegadoIcon} from './LegadoIcon';
import {Cover} from './ui';
import type {Book} from './model';

export function GroupCover({cover,name,books=[]}:{cover?:string;name:string;books?:Book[]}) {
  const [failed,setFailed]=useState<string>();
  const local=typeof cover==='string'&&/^data:image\/(png|jpeg|webp);base64,/.test(cover),unavailable=!!cover&&(!local||failed===cover);
  const fallback=books.length?'书籍组合封面':'默认分组封面';
  const label=unavailable?`封面无法显示，已使用${fallback}`:cover?'分组封面':fallback;
  return <div className="group-cover" role="img" aria-label={`${name}：${label}`} title={label}>{local&&!unavailable?<img src={cover} alt="" onError={()=>setFailed(cover)}/>:books.length?<div className="group-cover-composite" aria-hidden="true">{books.slice(0,4).map(book=><Cover key={book.id} book={book}/>)}</div>:<LegadoIcon name="ic_folder_outline" size={40}/>}{unavailable?<small className="group-cover-fallback">默认</small>:null}</div>;
}
