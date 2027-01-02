import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { BookSearch } from './BookSearch';
import { BookRecordHistory } from './BookRecordHistory';
import {RemoteBookUploadDialog} from './RemoteBookUpload';
import { TxtTocManager } from './TxtTocManager';
import { Modal, Cover } from './ui';
import { LegadoIcon } from './LegadoIcon';
import { txtChapterText } from './txt-rules';
import { displayBookCover, originalBookCover, withEditedCover, progress, readingCatalog, type Book, type BookGroup, type Source, type SearchResult, type ReadingRecord, type Settings } from './model';
import { loadOnlineBook } from './sources';
import { updatedBook } from './book-update';
import { saveFile } from './files';
import { shareBookDetails } from './book-share';
import { writeClipboardText } from './clipboard';
import {useCoverImage} from './cover-network';

export function BookDetails({book,records,prefs,sources,groups,inShelf,close,save,setRecording,open,add,remove,cache,login,notify}:{
  book:Book;records:ReadingRecord[];prefs:Settings;sources:Source[];groups:BookGroup[];inShelf:boolean;close:()=>void;save:(book:Book)=>Promise<void>;setRecording:(enabled:boolean)=>Promise<void>;open:()=>void;add:()=>void;remove:()=>void;cache:()=>void;login:(source:Source)=>void;notify:(text:string)=>void;
}) {
  const [toolbar,setToolbar]=useState<HTMLElement|null>(null),[panel,setPanel]=useState(''),[menu,setMenu]=useState(false),[expanded,setExpanded]=useState(false),[busy,setBusy]=useState('');
  const [draft,setDraft]=useState(book),[variables,setVariables]=useState(''),[tocQuery,setTocQuery]=useState('');
  const [sharePreview,setSharePreview]=useState(''),sharing=useRef(false),mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const recordingSave=useRef(false),menuButton=useRef<HTMLButtonElement>(null);
  const catalog=readingCatalog(book);
  const changeRecording=async(enabled:boolean)=>{
    if(recordingSave.current||!inShelf)return;
    recordingSave.current=true;
    try{await run('正在保存',async()=>{await setRecording(enabled);notify(enabled?'已开启本书阅读记录':'已关闭本书阅读记录');});}
    finally{recordingSave.current=false;}
  };
  const source=sources.find(item=>item.bookSourceUrl===book.sourceUrl);
  const cover=useCoverImage(displayBookCover(book));
  useEffect(()=>{setToolbar(document.getElementById('detail-toolbar'));},[]);
  useEffect(()=>{
    const page=toolbar?.closest('[role="dialog"]');
    const back=(event:Event)=>{if(menu){setMenu(false);event.preventDefault();}else if(panel && !['change','toc','txtRules','share','records','upload'].includes(panel)){setPanel('');event.preventDefault();}};
    page?.addEventListener('legado-page-back',back);return()=>page?.removeEventListener('legado-page-back',back);
  },[toolbar,menu,panel]);
  const run=async(label:string,action:()=>Promise<void>)=>{setBusy(label);try{await action();}catch(error){notify(String(error));}finally{setBusy('');}};
  const replaceSource=(result:SearchResult)=>run('正在读取目录',async()=>{
    const nextSource=sources.find(item=>item.bookSourceUrl===result.sourceUrl);if(!nextSource)throw new Error('找不到书源');
    const fresh=await loadOnlineBook(result,nextSource);
    await save(updatedBook(book,fresh));setPanel('');
  });
  const copy=(text:string|undefined)=>run('正在复制',async()=>{if(!text)throw new Error('没有可复制的地址');await navigator.clipboard.writeText(text);notify('已复制');setMenu(false);});
  const edit=()=>{setDraft({...book,cover:originalBookCover(book)});setMenu(false);setPanel('edit');};
  const saveDraft=async()=>{
    if(!draft.name.trim())throw new Error('书名不能为空');
    const next={...draft,cover:book.cover};
    await save(panel==='edit'&&draft.cover!==originalBookCover(book)?withEditedCover(next,draft.cover??''):next);
  };
  const download=()=>run('正在导出',async()=>{const text=book.kind==='txt'?txtChapterText(book.chapters):book.chapters.map(chapter=>`${chapter.title}\n${chapter.content||''}`).join('\n\n');await saveFile(`${book.name.replace(/[\\/:*?"<>|]/g,'_')}.txt`,text);setMenu(false);});
  const share=async()=>{
    if(sharing.current)return;sharing.current=true;
    try{await run('正在准备分享',async()=>{const result=await shareBookDetails(book,groups,source);if(result.status==='preview'&&mounted.current){setSharePreview(result.text);setPanel('share');}});}
    finally{sharing.current=false;}
  };
  return <Modal title="书籍详情" close={close} toolbarId="detail-toolbar"><div className="book-detail-page">
    {toolbar&&createPortal(<><span className="source-manager-title">书籍详情</span><button className="icon-button" aria-label="编辑书籍信息" onClick={edit}><LegadoIcon name="ic_edit"/></button><button className="icon-button" aria-label="分享书籍" disabled={!!busy} onClick={share}><LegadoIcon name="ic_share" size={20}/></button><button className="icon-button" aria-label="书籍详情菜单" ref={menuButton} onClick={()=>setMenu(!menu)}><LegadoIcon name="ic_more_vert"/></button></>,toolbar)}
    <div className="detail-hero" style={{'--detail-cover':`url("${(cover||'/legado/image_cover_default.jpg').replace(/"/g,'%22')}")`} as CSSProperties}><Cover book={book}/></div>
    <h2 className="detail-name">{book.name}</h2><div className="detail-metadata">
      <p><LegadoIcon name="ic_author" size={18}/><span>{book.author}</span></p>
      <p><LegadoIcon name="ic_web_outline" size={18}/><span>{source?.bookSourceName||book.kind.toUpperCase()}</span>{book.kind==='online'&&<button className="accent-label" onClick={()=>setPanel('change')}>换源</button>}</p>
      {book.archiveOrigin&&<p><LegadoIcon name="ic_folder_outline" size={18}/><span style={{overflowWrap:'anywhere'}}>ZIP：{book.archiveOrigin.name} / {book.archiveOrigin.path.join('/')}</span></p>}
      <p><LegadoIcon name="ic_book_last" size={18}/><span>{book.chapters[book.chapter]?.title} · {progress(book)}%</span></p>
      <p><LegadoIcon name="ic_groups" size={18}/><span>{groups.filter(group=>book.groups?.includes(group.id)).map(group=>group.name).join('、')||'未分组'}</span><button className="accent-label" onClick={()=>{setDraft({...book});setPanel('groups');}}>修改分组</button></p>
      <p><LegadoIcon name="ic_toc" size={18}/><span>{catalog.total} 章 · {catalog.last?.title}</span><button className="accent-label" onClick={()=>setPanel('toc')}>查看目录</button></p>
    </div><div className={`detail-description ${expanded?'expanded':'collapsed'}`}>{book.intro||'暂无简介'}</div>{book.intro&&<button className="detail-expand" onClick={()=>setExpanded(!expanded)}>{expanded?'收起简介':'展开简介'}</button>}
    {book.note&&<div className="detail-description">{book.note}</div>}
    <div className="detail-bottom"><button onClick={()=>inShelf?setPanel('delete'):add()}>{inShelf?'移出书架':'加入书架'}</button><button className="detail-read" onClick={open}>阅读</button></div>
    {menu&&<><button className="source-panel-dismiss" aria-label="关闭书籍详情菜单" onClick={()=>setMenu(false)}/><div className="source-popup">{book.kind==='online'&&<><button disabled={!!busy} onClick={()=>{setMenu(false);void replaceSource({name:book.name,author:book.author,url:book.url!,sourceUrl:book.sourceUrl!,sourceName:source?.bookSourceName||'',variables:book.variables});}}>刷新</button>{source&&<button onClick={()=>{setMenu(false);login(source);}}>登录</button>}<button onClick={()=>{setMenu(false);cache();}}>缓存全书</button></>}<button onClick={()=>run('正在保存',async()=>{await save({...book,pinned:!book.pinned});setMenu(false);})}>{book.pinned?'取消置顶':'置顶'}</button>{inShelf&&<button onClick={()=>{menuButton.current?.focus({preventScroll:true});setMenu(false);setPanel('records');}}>本书阅读记录</button>}{inShelf&&<label><input type="checkbox" aria-label="记录本书阅读时长" checked={book.readingRecordEnabled!==false} disabled={!!busy} onChange={event=>void changeRecording(event.target.checked)}/>记录本书阅读时长</label>}<button onClick={()=>{setVariables(JSON.stringify(book.variables||{},null,2));setMenu(false);setPanel('variables');}}>设置书籍变量</button>{book.url&&<button onClick={()=>copy(book.url)}>复制书籍地址</button>}{book.tocUrl&&<button onClick={()=>copy(book.tocUrl)}>复制目录地址</button>}{book.kind==='online'&&<label><input type="checkbox" checked={book.canUpdate!==false} onChange={e=>run('正在保存',()=>save({...book,canUpdate:e.target.checked}))}/>允许更新</label>}{book.kind==='txt'&&<button onClick={()=>{setMenu(false);setPanel('txtRules');}}>TXT目录规则</button>}<button onClick={()=>{menuButton.current?.focus({preventScroll:true});setMenu(false);setPanel('upload');}}>上传原始书籍</button><button onClick={download}>导出已缓存正文</button>{book.kind==='online'&&<button onClick={()=>{setMenu(false);setPanel('clear');}}>清理缓存</button>}<button onClick={edit}>编辑书籍信息</button></div></>}
    {['edit','groups','variables','delete','clear'].includes(panel)&&<div className="dialog-overlay"><div className="material-dialog" role="dialog" aria-modal="true" aria-label={panel==='edit'?'编辑书籍信息':panel==='groups'?'修改分组':panel==='variables'?'设置书籍变量':panel==='delete'?'移出书架':'清理缓存'}><h3>{panel==='edit'?'编辑书籍信息':panel==='groups'?'修改分组':panel==='variables'?'设置书籍变量':panel==='delete'?'移出书架':'清理缓存'}</h3>
      {panel==='edit'?<>{([['name','书名'],['author','作者'],['cover','封面地址'],['intro','简介'],['userTags','用户标签'],['note','书籍备注']] as const).map(([key,label])=><label className="field" key={key}>{label}<textarea aria-label={label} aria-describedby={key==='userTags'?'user-tags-hint':undefined} value={draft[key]||''} onChange={e=>setDraft({...draft,[key]:e.target.value})}/>{key==='userTags'&&<small id="user-tags-hint">多个标签用逗号或换行分隔</small>}</label>)}</>:panel==='groups'?<>{groups.map(group=><label className="setting-row" key={group.id}><span>{group.name}</span><input type="checkbox" checked={draft.groups?.includes(group.id)||false} onChange={e=>setDraft({...draft,groups:e.target.checked?[...(draft.groups||[]),group.id]:(draft.groups||[]).filter(id=>id!==group.id)})}/></label>)}{!groups.length&&<p>请先在书架的分组管理中添加分组。</p>}</>:panel==='variables'?<textarea aria-label="书籍变量JSON" value={variables} onChange={e=>setVariables(e.target.value)}/>:<p>{panel==='delete'?`移出《${book.name}》并删除其本地进度？书签会保留在“我的 → 书签”。`:'清理网络正文缓存？阅读进度和书签会保留。'}</p>}
      <footer><button onClick={()=>setPanel('')}>取消</button><button disabled={!!busy} onClick={()=>run('正在保存',async()=>{if(panel==='delete'){remove();return;}if(panel==='clear')await save({...book,chapters:book.chapters.map(chapter=>({...chapter,content:undefined,originalContent:undefined,reversedOriginal:undefined}))});else if(panel==='variables'){const value=JSON.parse(variables);if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('变量必须是 JSON 对象');await save({...book,variables:value});}else await saveDraft();setPanel('');})}>确定</button></footer>
    </div></div>}
    {panel==='upload'&&<RemoteBookUploadDialog book={book} close={()=>setPanel('')}/>}
    {panel==='records'&&inShelf&&<BookRecordHistory book={book} records={records} prefs={prefs} close={()=>setPanel('')}/>}
    {panel==='share'&&<Modal title="分享书籍" page={false} centered close={()=>setPanel('')}><p>当前浏览器无法打开系统分享。可复制下方书籍信息。</p>{book.kind!=='online'&&<p>分享内容不包含本地书籍文件。</p>}<label className="field">分享内容<textarea aria-label="分享内容" readOnly rows={10} value={sharePreview}/></label><div className="button-row"><button onClick={()=>setPanel('')}>取消</button><button disabled={!!busy} onClick={()=>run('正在复制',async()=>{await writeClipboardText(sharePreview);notify('书籍信息已复制');})}>复制分享内容</button></div></Modal>}
    {panel==='toc'&&<Modal title={book.name} close={()=>setPanel('')}><div className="input-row"><input aria-label="搜索目录" placeholder="搜索目录" value={tocQuery} onChange={e=>setTocQuery(e.target.value)}/></div><div className="toc-list">{book.chapters.map((chapter,index)=>({chapter,index})).filter(({chapter})=>chapter.title.includes(tocQuery)).map(({chapter,index})=>book.kind==='txt'&&chapter.isVolume?<button key={index} className="toc-volume" disabled><span>{chapter.title}</span>分卷</button>:<button key={index} className={index===book.chapter?'current':''} onClick={()=>run('正在打开',async()=>{await save({...book,chapter:index,offset:0});setPanel('');})}><span>{chapter.title}</span>{chapter.content!==undefined&&'✓'}</button>)}</div></Modal>}
    {panel==='change'&&<Modal title="换源" close={()=>setPanel('')} toolbarId="change-source-toolbar"><BookSearch sources={sources} books={[]} canAdd={false} initialQuery={book.name} toolbarId="change-source-toolbar" manage={()=>setPanel('')} choose={replaceSource} open={()=>{}} notify={notify}/></Modal>}
    {panel==='txtRules'&&<Modal title="TXT目录规则" close={()=>setPanel('')} toolbarId="txt-rule-toolbar"><TxtTocManager notify={notify} book={book} saveBook={save} done={()=>setPanel('')}/></Modal>}
    {busy&&<div className="busy" role="status"><span className="spinner"/>{busy}</div>}
  </div></Modal>;
}
