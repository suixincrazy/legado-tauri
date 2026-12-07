import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Book, ReadingRecord, SearchResult, Source } from './model';
import {searchIndicators} from './search-indicators';
import { LegadoIcon } from './LegadoIcon';
import { searchSource } from './sources';
import { sourceGroups, safeSourceError } from './source-management';
import { defaultSearchOptions, groupSearchResults, mergeSearchResults, searchOriginCount, searchSourceSections, resolveSearchScope, sameSearchScope, type SearchOptions } from './search-model';
import { Cover, Modal } from './ui';
import {SearchSourceResults} from './SearchSourceResults';
import {SearchResultButton,SearchResultPreview} from './SearchResultPreview';
import * as storage from './storage';

export function BookSearch({ sources, books, records=[], target, exploreUrl, initialQuery, prefill='', toolbarId='search-toolbar', manage, choose, open, notify, onAdded, canAdd=true }: {
  onAdded?:(book:Book)=>void;canAdd?:boolean;
  sources: Source[]; books: Book[]; records?:ReadingRecord[]; target?: Source | null; exploreUrl?: string;
  initialQuery?:string;
  prefill?:string;
  toolbarId?:string;
  manage: () => void; choose: (result: SearchResult) => void; open: (book: Book) => void; notify: (text: string) => void;
}) {
  const [toolbar, setToolbar] = useState<HTMLElement | null>(null);
  const [query, setQuery] = useState(prefill), [searched, setSearched] = useState('');
  const [history, setHistory] = useState<string[]>([]), [options, setOptions] = useState<SearchOptions>(defaultSearchOptions);
  const [preview,setPreview]=useState<SearchResult[]|null>(null);
  const [layout,setLayout]=useState<'list'|'sources'>('list');
  const layoutScroll=useRef({list:0,sources:0}),restoreLayoutScroll=useRef(false);
  const [results, setResults] = useState<SearchResult[]>([]), [errors, setErrors] = useState<string[]>([]);
  const [running, setRunning] = useState(false), [finished, setFinished] = useState(0), [total, setTotal] = useState(0);
  const [page, setPage] = useState(0), [hasMore, setHasMore] = useState(false), [inputHelp, setInputHelp] = useState(true);
  const [popup, setPopup] = useState(''), [origins, setOrigins] = useState<SearchResult[]>([]);
  const [scopeDraft, setScopeDraft] = useState(options), [filterDraft, setFilterDraft] = useState('');
  const [scopeQuery,setScopeQuery]=useState(''),[ready,setReady]=useState(false),[completed,setCompleted]=useState(false);
  const [succeeded,setSucceeded]=useState(0),[stopped,setStopped]=useState(false);
  const generation = useRef(0), rows = useRef<SearchResult[]>([]), exhausted = useRef(new Set<string>());
  const controller=useRef<AbortController|null>(null),pending=useRef<Promise<unknown>|null>(null);
  const requestSources = useRef<Source[]>([]);
  const [expanded,setExpanded]=useState<{source:Source;query:string;visible:boolean;waitFor:Promise<unknown>|null}|null>(null);
  const sourcePending=useRef<Promise<unknown>|null>(null);
  const sourcePages = useRef(new Map<string,number>());
  const indicator=useMemo(()=>searchIndicators(books,records),[books,records]);
  useEffect(() => {
    let current=true;
    setToolbar(document.getElementById(toolbarId));
    setReady(false);
    Promise.all([storage.preference<string[]>('searchHistory',[]),storage.preference<SearchOptions>('searchOptions',defaultSearchOptions),storage.preference('searchLayout','list')]).then(([history,value,layout])=>{if(current){setHistory(history);setOptions({...defaultSearchOptions,...value});setLayout(layout==='sources'?'sources':'list');setReady(true);}}).catch(error=>{if(current)notify(String(error));});
    return () => { current=false; };
  }, [toolbarId]);
  const configure = (next: SearchOptions) => { setOptions(next); storage.put('settings', 'searchOptions', next).catch(error=>notify(String(error))); };
  const changeLayout=()=>{
    const body=toolbar?.closest('.modal')?.querySelector('.modal-body');if(body)layoutScroll.current[layout]=body.scrollTop;
    const next=layout==='list'?'sources':'list';restoreLayoutScroll.current=true;setLayout(next);setPopup('');
    storage.put('settings','searchLayout',next).catch(error=>notify(String(error)));
  };
  useLayoutEffect(()=>{if(!restoreLayoutScroll.current)return;restoreLayoutScroll.current=false;const body=toolbar?.closest('.modal')?.querySelector('.modal-body');if(body)body.scrollTop=layoutScroll.current[layout];},[layout,toolbar]);
  const stop = () => { generation.current++; controller.current?.abort();controller.current=null;setRunning(false);setCompleted(false);setStopped(true); setHasMore(requestSources.current.some(s=>!exhausted.current.has(s.bookSourceUrl))); };
  useEffect(() => {
    const dialog = toolbar?.closest('[role="dialog"]');
    const back = (event: Event) => {
      if(event.target!==dialog)return;
      if (origins.length) setOrigins([]);
      else if (popup) setPopup('');
      else if (inputHelp && page) setInputHelp(false);
      else return;
      event.preventDefault();
    };
    dialog?.addEventListener('legado-page-back',back);
    return ()=>dialog?.removeEventListener('legado-page-back',back);
  },[toolbar,origins,popup,inputHelp,page]);
  const run = async (word = query, more = false, requested=options) => {
    if(!ready)return;
    const key = word.trim();
    if (!key && exploreUrl === undefined) return;
    const resolved=resolveSearchScope(sources,requested,target);
    const enabled = more ? requestSources.current.filter(s=>!exhausted.current.has(s.bookSourceUrl)) : resolved.sources;
    if(!more&&!sameSearchScope(requested,resolved.options)){configure(resolved.options);notify(resolved.options.scope==='all'?'原搜索范围已失效，已使用全部书源':'已移除搜索范围中失效的分组或书源');}
    controller.current?.abort();const next=new AbortController();controller.current=next;
    const token = ++generation.current, nextPage = more ? page + 1 : 1;
    if (!more) {
      layoutScroll.current={list:0,sources:0};
      setExpanded(null);setPreview(null);
      requestSources.current = enabled; exhausted.current.clear(); sourcePages.current.clear(); rows.current = []; setResults([]); setErrors([]); setSearched(key);
      if (key) { const next = [key,...history.filter(item=>item!==key)].slice(0,50); setHistory(next); storage.put('settings','searchHistory',next).catch(error=>notify(String(error))); }
    }
    setQuery(key); setPage(nextPage); setInputHelp(false); setPopup(''); setRunning(enabled.length>0);setCompleted(false);setSucceeded(0);setStopped(false); setFinished(0); setTotal(enabled.length); setHasMore(false);
    if(!enabled.length){controller.current=null;notify('没有已启用的书源');return;}
    await Promise.all([pending.current?.catch(()=>{}),sourcePending.current?.catch(()=>{})]);
    if(token!==generation.current||next.signal.aborted)return;
    let index = 0;
    const worker = async () => {
      while (index < enabled.length && token === generation.current) {
        const source = enabled[index++];
        try {
          const sourcePage = sourcePages.current.get(source.bookSourceUrl) || 1;
          const items = await searchSource(source,key,exploreUrl !== undefined,exploreUrl,sourcePage,{signal:next.signal});
          if (token !== generation.current) return;
          sourcePages.current.set(source.bookSourceUrl,sourcePage+1);
          const merged = mergeSearchResults(rows.current, items);
          if (!items.length || merged.length === rows.current.length) exhausted.current.add(source.bookSourceUrl);
          rows.current = merged; setResults(merged);
          setSucceeded(value=>value+1);
        } catch (error) {
          if (token !== generation.current) return;
          setErrors(old=>[...old,`${source.bookSourceName}：${safeSourceError(error)}`]);
        }
        if (token === generation.current) setFinished(value=>value+1);
      }
    };
    const task=Promise.all(Array.from({length:Math.min(4,enabled.length)},worker));pending.current=task;
    await task;if(pending.current===task)pending.current=null;
    if (token !== generation.current) return;
    controller.current=null;
    setRunning(false);setCompleted(true); setHasMore(enabled.some(source=>!exhausted.current.has(source.bookSourceUrl)));
  };
  const clearResults=()=>{
    layoutScroll.current={list:0,sources:0};
    generation.current++;controller.current?.abort();controller.current=null;setExpanded(null);setPreview(null);
    rows.current=[];requestSources.current=[];exhausted.current.clear();sourcePages.current.clear();
    setQuery('');setSearched('');setResults([]);setErrors([]);setOrigins([]);setPopup('');
    setPage(0);setHasMore(false);setRunning(false);setCompleted(false);setSucceeded(0);setStopped(false);setFinished(0);setTotal(0);setInputHelp(true);
    const body=toolbar?.closest('.modal')?.querySelector('.modal-body');if(body)body.scrollTop=0;
    toolbar?.querySelector<HTMLInputElement>('input')?.focus({preventScroll:true});
  };
  const sourcesSignature=useMemo(()=>JSON.stringify(sources),[sources]);
  const targetSignature=useMemo(()=>target?JSON.stringify(target):'',[target]);
  useEffect(()=>{
    setExpanded(null);setPreview(null);
    setRunning(false);setHasMore(false);setCompleted(false);setStopped(false);setSucceeded(0);
    return()=>{generation.current++;controller.current?.abort();controller.current=null;};
  },[sourcesSignature,targetSignature,exploreUrl,initialQuery]);
  useEffect(()=>{
    if(!ready)return;
    if(exploreUrl!==undefined)void run('',false);
    else if(initialQuery)void run(initialQuery,false);
  },[sourcesSignature,targetSignature,exploreUrl,initialQuery,ready]);
  const grouped = groupSearchResults(results,searched,options);
  const sourceSections=searchSourceSections(grouped,requestSources.current);
  const enabledSources=resolveSearchScope(sources,defaultSearchOptions).sources;
  const resultSources=requestSources.current.map(source=>enabledSources.find(current=>current.bookSourceUrl===source.bookSourceUrl)).filter((source):source is Source=>!!source);
  const groups = [...new Set(enabledSources.flatMap(sourceGroups))].sort((a,b)=>a.localeCompare(b,'zh-CN'));
  const visibleHistory=history.filter(word=>word.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const local = query.trim() ? books.filter(book=>`${book.name}\n${book.author}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())) : [];
  const toggleScope = (value: string) => setScopeDraft(old=>({...old,scope:old.scope==='all'?'groups':old.scope,selected:old.selected.includes(value)?old.selected.filter(item=>item!==value):[...old.selected,value]}));
  const openScope=()=>{setScopeDraft(options);setScopeQuery('');setPopup('scope');};
  const applyScope=(value:SearchOptions)=>{
    const next=resolveSearchScope(sources,value).options;setPopup('');
    if(sameSearchScope(options,next))return;
    configure(next);setOrigins([]);
    if(searched&&page)void run(searched,false,next);
  };
  const relaxPrecision=()=>{
    const next={...options,precise:false};configure(next);setOrigins([]);
    void run(searched,false,next);
  };
  const recoverable=completed&&succeeded>0&&!target&&exploreUrl===undefined;
  const emptyMessage=stopped?'搜索已停止':!total?'没有已启用的书源':completed&&!succeeded?'书源搜索失败，请查看日志':!completed?'请重新搜索':'没有搜索到书籍';
  const scopeNames=options.scope==='sources'?options.selected.map(url=>sources.find(source=>source.bookSourceUrl===url)?.bookSourceName||url):options.selected;
  const expandSource=(source:Source)=>{
    if(running)stop();setInputHelp(false);setOrigins([]);setPopup('');
    setExpanded(old=>old?.source.bookSourceUrl===source.bookSourceUrl&&old.query===searched?{...old,source,visible:true,waitFor:pending.current}:{source,query:searched,visible:true,waitFor:pending.current});
  };
  const scopeItems=(scopeDraft.scope==='sources'?enabledSources.map(source=>({id:source.bookSourceUrl,name:source.bookSourceName,match:source.bookSourceName+'\n'+source.bookSourceUrl+'\n'+(source.bookSourceGroup||'')})):groups.map(group=>({id:group,name:group,match:group}))).filter(item=>item.match.toLocaleLowerCase().includes(scopeQuery.trim().toLocaleLowerCase()));
  return <div className="book-search-page">
    {ready && toolbar && createPortal(<><form className="source-toolbar-search search-toolbar-form" onSubmit={event=>{event.preventDefault();void run();}}><input aria-label="书名或作者" placeholder={target ? target.bookSourceName : '搜索'} value={query} onFocus={()=>setInputHelp(true)} onChange={event=>{setQuery(event.target.value);setInputHelp(true);}} enterKeyHint="search"/><button type="submit" aria-label="开始搜索"><LegadoIcon name="ic_search" size={20}/></button></form><button className="icon-button" aria-label="搜索菜单" onClick={()=>setPopup(popup==='menu'?'':'menu')}><LegadoIcon name="ic_more_vert"/></button></>,toolbar)}
    {running && <div className="search-progress" role="progressbar" aria-label="搜索进度" aria-valuenow={finished} aria-valuemax={total}><span style={{width:`${finished/Math.max(1,total)*100}%`}}/></div>}
    {popup === 'menu' && <><button className="source-panel-dismiss" aria-label="关闭搜索菜单" onClick={()=>setPopup('')}/><div className="source-popup"><label><input type="checkbox" checked={options.precise} onChange={e=>configure({...options,precise:e.target.checked})}/>精准搜索</label><label><input type="checkbox" checked={options.markRead} onChange={e=>configure({...options,markRead:e.target.checked})}/>标记已读书籍</label><button onClick={()=>{setFilterDraft(options.exclusions);setPopup('filter');}}>搜索结果屏蔽</button><button onClick={manage}>书源管理</button>{!target&&exploreUrl===undefined&&<button onClick={openScope}>分组或书源</button>}<button onClick={()=>setPopup('log')}>日志</button>{exploreUrl===undefined&&<button onClick={changeLayout}>{layout==='sources'?'合并结果列表':'按书源分组'}</button>}{exploreUrl===undefined&&<button disabled={!query&&!page} onClick={clearResults}>清空搜索结果</button>}</div></>}
    {ready&&!target&&exploreUrl===undefined&&<div className="search-scope-summary"><button aria-label="选择搜索范围" onClick={openScope}><span>搜索范围：{options.scope==='all'?'全部书源':scopeNames.join('、')}</span></button>{options.scope!=='all'&&<button onClick={()=>applyScope({...options,scope:'all',selected:[]})}>重置范围</button>}</div>}
    {inputHelp && exploreUrl === undefined ? <div className="search-help">{local.length>0 && <><h3>书架</h3>{local.map(book=><button className="history-item" key={book.id} onClick={()=>open(book)}><LegadoIcon name="ic_bottom_books_e" size={18}/><span>{book.name}<small>{book.author}</small></span></button>)}</>}<header><h3>搜索历史</h3>{history.length>0&&<button onClick={()=>setPopup('history')}>清空</button>}</header>{!visibleHistory.length&&<p className="search-history-empty" role="status">{history.length?'没有匹配的搜索历史':'暂无搜索历史'}</p>}{visibleHistory.map(word=><div className="history-row" key={word}><button className="history-item" onClick={()=>void run(word)}><LegadoIcon name="ic_history" size={18}/><span>{word}</span></button><button className="icon-button" aria-label={`删除搜索历史 ${word}`} onClick={()=>{const next=history.filter(item=>item!==word);setHistory(next);storage.put('settings','searchHistory',next).catch(error=>notify(String(error)));}}>×</button></div>)}</div> : <>
      {!target&&exploreUrl===undefined&&layout==='list'&&page>0&&resultSources.length>0&&<nav className="search-source-links" aria-label="按书源查看"><span>按书源查看</span>{resultSources.map(source=><button key={source.bookSourceUrl} onClick={()=>expandSource(source)} aria-label={'查看书源结果 '+source.bookSourceName}>{source.bookSourceName}</button>)}</nav>}
      {layout==='sources'&&exploreUrl===undefined?<div className="search-source-sections" aria-label="按书源分组的搜索结果">{sourceSections.map(section=><section className="search-source-section" key={section.sourceUrl} aria-label={section.sourceName}>
        <header><h3>{section.sourceName}</h3><span className="origin-badge" aria-label={`已显示 ${section.items.length} 个结果`}>{section.items.length}</span>{!target&&resultSources.some(source=>source.bookSourceUrl===section.sourceUrl)&&<button aria-label={'查看书源结果 '+section.sourceName} onClick={()=>expandSource(resultSources.find(source=>source.bookSourceUrl===section.sourceUrl)!)}>查看全部</button>}</header>
        <div className="search-source-cards" tabIndex={0} aria-label={section.sourceName+'的书籍'}>{section.items.map(result=>{const status=indicator([result],options.markRead);return <SearchResultButton className="search-source-card" key={result.url} choose={()=>choose(result)} preview={()=>setPreview([result])}><div className="search-cover"><Cover book={result} restricted/></div><strong>{status&&<i className={status+'-dot'} role="img" aria-label={status==='shelf'?'已在书架':'有阅读记录'}/>}<span>{result.name}</span></strong><small>{result.author}</small></SearchResultButton>;})}</div>
      </section>)}</div>:grouped.map(items=>{const result=items[0];const status=indicator(items,options.markRead);return <SearchResultButton className="original-search-result" key={JSON.stringify([result.name,result.author])} choose={()=>items.length>1?setOrigins(items):choose(result)} preview={()=>setPreview(items)}><div className="search-cover"><Cover book={result} restricted/></div><div className="search-result-info"><h3>{status && <i className={status+'-dot'} role="img" aria-label={status==='shelf'?'已在书架':'有阅读记录'}/>}<span>{result.name}</span><small className="origin-badge">{searchOriginCount(items)}</small></h3><p>{result.author}</p><div className="search-labels">{[result.sourceName,...(result.category||'').split(/[,，]/)].filter(Boolean).map((label,index)=><span key={index}>{label}</span>)}</div>{result.latestChapterTitle && <p>{result.latestChapterTitle}</p>}<p className="search-intro">{result.intro}</p></div></SearchResultButton>;})}
      {!running && page>0 && !grouped.length && <div className="legado-empty search-empty" role="status"><p>{emptyMessage}</p>{recoverable&&(options.precise?<button className="search-load-more" onClick={relaxPrecision}>关闭精准搜索并重搜</button>:options.scope!=='all'&&<button className="search-load-more" onClick={()=>applyScope({...options,scope:'all',selected:[]})}>改用全部书源搜索</button>)}{completed&&succeeded>0&&options.exclusions.trim()&&<button className="search-load-more" onClick={()=>{setFilterDraft(options.exclusions);setPopup('filter');}}>查看屏蔽规则</button>}</div>}
      {hasMore && !running && <button className="search-load-more" onClick={()=>void run(searched,true)}>加载下一页</button>}
      {errors.length>0 && <button className="search-error-link" onClick={()=>setPopup('log')}>{errors.length} 个书源搜索失败，查看日志</button>}
    </>}
    {running && <div className="search-stop"><small>{finished}/{total}</small><button aria-label="停止搜索" onClick={stop}><span/></button></div>}
    {['scope','filter','log'].includes(popup) && <div className="dialog-overlay"><div className="material-dialog search-dialog" role="dialog" aria-modal="true" aria-label={popup==='scope'?'搜索范围':popup==='filter'?'搜索结果屏蔽':'日志'}><h3>{popup==='scope'?'搜索范围':popup==='filter'?'搜索结果屏蔽':'日志'}</h3>{popup==='scope'?<><nav className="toc-tabs">{(['groups','sources'] as const).map(value=><button key={value} className={(scopeDraft.scope==='sources'?'sources':'groups')===value?'selected':''} onClick={()=>{if(scopeDraft.scope!==value)setScopeDraft({...scopeDraft,scope:value,selected:[]});setScopeQuery('');}}>{value==='groups'?'分组':'书源'}</button>)}</nav><input className="search-scope-filter" aria-label="筛选搜索范围" placeholder="筛选分组、书源名称或网址" value={scopeQuery} onChange={event=>setScopeQuery(event.target.value)}/><div className="search-scope-list">{scopeItems.map(({id,name})=><label key={id}><input type="checkbox" checked={scopeDraft.selected.includes(id)} onChange={()=>toggleScope(id)}/><span>{name}</span></label>)}{!scopeItems.length&&<p>没有匹配的分组或书源</p>}</div></>:popup==='filter'?<><p>每行一个关键词，匹配书名、作者或分类，忽略大小写</p><textarea aria-label="屏蔽关键词" value={filterDraft} onChange={e=>setFilterDraft(e.target.value)}/></>:<pre className="source-check-log">{errors.join('\n')||'没有搜索错误'}</pre>}<footer>{popup==='scope' && <button onClick={()=>applyScope({...options,scope:'all',selected:[]})}>全部书源</button>}<button onClick={()=>setPopup('')}>{popup==='log'?'关闭':'取消'}</button>{popup!=='log' && <button onClick={()=>{if(popup==='scope')applyScope(scopeDraft);else{configure({...options,exclusions:filterDraft});setPopup('');}}}>确定</button>}</footer></div></div>}
    {popup==='history'&&<Modal title="清空搜索历史" close={()=>setPopup('')} page={false} centered bodyClassName="search-history-confirm"><p>确定清空全部 {history.length} 条搜索历史？包括当前筛选未显示的记录。</p><div className="source-actions"><button onClick={()=>setPopup('')}>取消</button><button onClick={()=>{setHistory([]);setPopup('');storage.put('settings','searchHistory',[]).catch(error=>notify(String(error)));}}>清空全部</button></div></Modal>}
    {origins.length>0 && <div className="dialog-overlay"><div className="material-dialog" role="dialog" aria-modal="true" aria-label="选择书源"><h3>{origins[0].name}</h3>{origins.map(item=><button className="setting-row" key={JSON.stringify([item.sourceUrl,item.url])} onClick={()=>{setOrigins([]);choose(item);}}><span>{item.sourceName}<small>{item.latestChapterTitle}</small></span></button>)}<footer><button onClick={()=>setOrigins([])}>取消</button></footer></div></div>}
    {expanded&&<SearchSourceResults key={expanded.source.bookSourceUrl+'\n'+expanded.query} {...expanded} books={books} records={records} markRead={options.markRead} onAdded={onAdded} canAdd={canAdd} queue={sourcePending} close={()=>setExpanded(old=>old?{...old,visible:false}:null)} choose={choose}/>}
    {preview&&<SearchResultPreview items={preview} sources={sources} books={books} close={()=>setPreview(null)} choose={choose} added={onAdded} canAdd={canAdd}/>}
  </div>;
}
