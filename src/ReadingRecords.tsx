import {useRef,useState} from 'react';
import {MoreVertical} from 'lucide-react';
import {IconButton,Modal} from './ui';
import {useCoverImageResult} from './cover-network';
import {filterReadingRecordRows,readingRecordRows,sortReadingRecordRows,type ReadingRecordRow} from './reading-records';
import type {Book,ReadingRecord,Settings} from './model';

function CoverCandidate({urls}:{urls:string[]}){
  const [url,...rest]=urls,{value,pending}=useCoverImageResult(url,true);
  const [failed,setFailed]=useState<string>();
  if(value&&failed!==value)return <img src={value} alt="" onError={()=>setFailed(value)}/>;
  if(pending||!rest.length)return null;
  return <CoverCandidate key={rest[0]} urls={rest}/>;
}
function RecordCover({row,prefs}:{row:ReadingRecordRow;prefs:Settings}){
  const fallback=prefs.dark?prefs.readRecordCoverDark:prefs.readRecordCover;
  const urls=[...new Set([row.book?.cover,row.cover,fallback].filter((value):value is string=>!!value))];
  return <span className="record-cover" role="img" aria-label={row.name+'封面'}>{urls.length>0&&<CoverCandidate key={urls[0]} urls={urls}/>}</span>;
}
const duration=(seconds:number)=>seconds<60?`${seconds} 秒`:`${Math.floor(seconds/60)} 分钟`;
const sortOptions=[['name','按书名排序'],['duration','按阅读时长排序'],['recent','按最近阅读排序']] as const;
export function ReadingRecords({records,books,prefs,save,close}:{records:ReadingRecord[];books:Book[];prefs:Settings;save:(prefs:Settings)=>void;close:()=>void}){
  const [menu,setMenu]=useState(false),rows=readingRecordRows(records,books),simple=prefs.readRecordSimpleLayout!==false;
  const [query,setQuery]=useState(''),search=useRef<HTMLInputElement>(null);
  const sort=prefs.readRecordSort??'recent',ordered=sortReadingRecordRows(filterReadingRecordRows(rows,query),sort);
  const total=rows.reduce((n,row)=>n+row.seconds,0),top=[...rows].sort((a,b)=>b.seconds-a.seconds).slice(0,3);
  return <Modal title="阅读记录" close={close} wide bodyClassName="reading-record-body" actions={<div className="record-layout-actions"><IconButton label="阅读记录菜单" onClick={()=>setMenu(!menu)}><MoreVertical/></IconButton>
    {menu&&<div className="record-layout-menu" role="menu">{sortOptions.map(([value,label])=><button key={value} role="menuitemradio" aria-checked={sort===value} onClick={()=>{save({...prefs,readRecordSort:value});setMenu(false);}}><span>{label}</span><span aria-hidden="true">{sort===value?'✓':''}</span></button>)}<button role="menuitemcheckbox" aria-checked={simple} onClick={()=>{save({...prefs,readRecordSimpleLayout:!simple});setMenu(false);}}><span>简洁布局</span><span aria-hidden="true">{simple?'✓':''}</span></button></div>}</div>}>
    <form className="record-search" role="search" aria-label="阅读记录搜索" onSubmit={event=>{event.preventDefault();search.current?.blur();}}><div><input ref={search} type="search" aria-label="搜索阅读记录" placeholder="搜索书名或作者" value={query} onChange={event=>setQuery(event.target.value)}/><button type="button" disabled={!query} onClick={()=>{setQuery('');search.current?.focus();}}>清除搜索</button></div><small role="status">当前 {ordered.length} / {rows.length} 本</small></form>
    <div className={'record-overview'+(simple?' simple':'')}><div><strong>{rows.length}</strong> 本书<p>总阅读时长 {duration(total)}</p></div>{!simple&&<div className="record-cover-stack">{top.map(row=><RecordCover key={row.key} row={row} prefs={prefs}/>)}</div>}</div>
    {ordered.map(row=><article className={'reading-record'+(simple?' simple':'')} key={row.key}>
      {!simple&&<RecordCover row={row} prefs={prefs}/>}<div className="reading-record-text"><h3>{row.name}</h3><p>{row.author||'未知作者'}</p>{!simple&&<p>{row.chapter||'暂无章节信息'}</p>}<small>阅读时长 {duration(row.seconds)}{row.started>0?' · '+new Date(row.started).toLocaleDateString('zh-CN'):''}</small></div>
    </article>)}
    {!ordered.length&&<p className="empty">{rows.length?'没有匹配的阅读记录':'还没有阅读记录'}</p>}
  </Modal>;
}
