import type { Source } from './model';
import { exploreKinds, loadChapter, loadOnlineBook, searchSource, sourceSupport } from './sources';
import {fetchText} from './network';
import {clearExploreCache} from './source-explore-cache';
import {validateSourceCheckOptions,type SourceCheckOptions} from './source-check-options';
import { getDomain } from 'tldts';
import {checkSourceCancelled,type SourceExecution} from './source-trace';
import type {SourceCheckResult} from './source-check-model';
import {sourceCheckKeyword} from './source-keyword';
import {sourceState} from './storage';
export {mergeSourceImport} from './source-import';

export type SourceFilter = { query: string; group: string; status: string; sort: string; descending: boolean; domainGroups?: boolean; showCheckStatus?: boolean; showBookshelfCount?: boolean };
export const defaultSourceFilter: SourceFilter = { query: '', group: '', status: '', sort: 'customOrder', descending: false, domainGroups:false, showCheckStatus:false, showBookshelfCount:false };
export function sourceHost(source: Source): string {
  try { const url = new URL(source.bookSourceUrl); if(!/^https?:$/.test(url.protocol))return '#';return getDomain(url.hostname, { allowPrivateDomains:true }) || url.hostname || '#'; } catch { return '#'; }
}
export function sourceGroups(source: Source): string[] { return [...new Set((source.bookSourceGroup || '').split(/[,，;；\n]/).map(s => s.trim()).filter(Boolean))]; }
export function changeGroups(source: Source, names: string[], remove = false): Source {
  const groups = sourceGroups(source);
  return { ...source, bookSourceGroup: (remove ? groups.filter(g => !names.includes(g)) : [...new Set([...groups, ...names])]).join(',') };
}
export function filterSources(sources: Source[], filter: SourceFilter): Source[] {
  const query = filter.query.trim().toLowerCase();
  return sources.filter(source => {
    if (query && !`${source.bookSourceName} ${source.bookSourceUrl} ${source.bookSourceGroup || ''} ${source.bookSourceComment || ''}`.toLowerCase().includes(query)) return false;
    if (filter.group === '$none' ? sourceGroups(source).length : filter.group && !sourceGroups(source).includes(filter.group)) return false;
    switch (filter.status) {
      case 'enabled': return source.enabled !== false;
      case 'disabled': return source.enabled === false;
      case 'login': return !!(source.loginUi || source.loginUrl);
      case 'explore': return source.enabledExplore !== false && !!source.exploreUrl;
      case 'noExplore': return source.enabledExplore === false || !source.exploreUrl;
      case 'failed': return source.checkResult?.status === 'error';
      case 'ok': return source.checkResult?.status === 'ok';
      default: return true;
    }
  }).sort((a, b) => {
    if (filter.domainGroups) {
      const first=sourceHost(a), second=sourceHost(b);
      return Number(first==='#')-Number(second==='#') || first.localeCompare(second) || Number(b.lastUpdateTime||0)-Number(a.lastUpdateTime||0);
    }
    let order = 0;
    if (filter.sort === 'bookSourceName' || filter.sort === 'bookSourceUrl') order = String(a[filter.sort]).localeCompare(String(b[filter.sort]), 'zh-CN', { numeric: true });
    else if (filter.sort === 'enabled') {
      order = Number(b.enabled !== false) - Number(a.enabled !== false);
      return (filter.descending ? -order : order) || a.bookSourceName.localeCompare(b.bookSourceName, 'zh-CN', { numeric: true });
    }
    else if (filter.sort === 'lastUpdateTime') order = Number(b.lastUpdateTime || 0) - Number(a.lastUpdateTime || 0);
    else order = Number(a[filter.sort] || 0) - Number(b[filter.sort] || 0);
    return (filter.descending ? -order : order) || a.bookSourceUrl.localeCompare(b.bookSourceUrl);
  });
}
export function moveSources(sources: Source[], keys: Set<string>, end: boolean): Source[] {
  const sorted = filterSources(sources, defaultSourceFilter);
  const selected = sorted.filter(s => keys.has(s.bookSourceUrl)), others = sorted.filter(s => !keys.has(s.bookSourceUrl));
  return (end ? [...others, ...selected] : [...selected, ...others]).map((s, customOrder) => ({ ...s, customOrder }));
}
export function safeSourceError(error: unknown): string {
  return String(error instanceof Error ? error.message : error).replace(/https?:\/\/[^\s"'<>]+/g, '[网址已隐藏]').replace(/(cookie|authorization|token|password|sessionid)\s*[:=]\s*[^\s,;]+/gi, '$1=[已隐藏]').slice(0, 1200);
}
function checkFailure(error:unknown){return error&&typeof error==='object'&&'name' in error&&error.name==='AbortError'?'请求中断或超时，请重试':safeSourceError(error);}
export async function checkSource(source: Source, keyword: string, settings: SourceCheckOptions, execution:SourceExecution, stage: (text: string) => void): Promise<SourceCheckResult> {
  const options=validateSourceCheckOptions(settings);
  keyword=sourceCheckKeyword(source,keyword);
  checkSourceCancelled(execution.signal);
  const start=Date.now(),stages:string[]=[],controller=new AbortController(),deadline=Math.min(start+options.timeoutSeconds*1000,execution.deadline??Infinity);let timedOut=false,completed=0;
  const abort=()=>controller.abort();execution.signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(()=>{timedOut=true;controller.abort();},Math.max(0,deadline-start));
  const current:SourceExecution={...execution,signal:controller.signal,deadline};
  const checkCurrent=()=>{if(Date.now()>=deadline){timedOut=true;controller.abort();}checkSourceCancelled(controller.signal);};
  const step=(text:string)=>{checkCurrent();stages.push(text);stage(text);};
  const failures:string[]=[],failureGroups:string[]=[];let outerGroup='校验失败';
  const annotations=()=>({groups:failureGroups.filter(Boolean),writeComment:options.writeSourceComment});
  const branch=async(discovery:boolean,branchExecution:SourceExecution)=>{
    const label=discovery?'发现':'搜索';let failureGroup=label+'失效';
    try{
      const warning=sourceSupport(source);if(warning)throw Error(warning);
      let url:string|undefined;
      if(discovery){
        if(source.enabledExplore===false||!source.exploreUrl?.trim()){step(source.enabledExplore===false?'发现已停用，跳过':'未配置发现，跳过');return;}
        step('发现分类');await clearExploreCache([source.bookSourceUrl]);checkCurrent();
        const kinds=await exploreKinds(source,branchExecution);
        url=kinds.find(item=>item.url&&(!item.type||item.type==='url')&&!item.title.startsWith('ERROR:'))?.url;
        if(!url){failureGroup='发现规则为空';throw Error('没有可用的发现分类');}
      }
      if(!discovery&&!source.mainJs?.trim()&&!source.searchUrl?.trim()){failureGroup='搜索链接规则为空';throw Error('搜索链接规则为空');}
      failureGroup=label+'失效';step(label);const books=await searchSource(source,discovery?'':keyword,discovery,url,1,branchExecution);
      if(!books.length)throw Error(discovery?'没有发现结果':'没有搜索结果，请更换校验关键词');
      if(options.info){
        failureGroup=label+'详情失效';step(label+'详情');let tocLogged=false;
        const book=await loadOnlineBook(books[0],source,{...branchExecution,onPhase:phase=>{if(phase==='toc'&&!tocLogged){tocLogged=true;failureGroup=label+'目录失效';step(label+'目录');}branchExecution.onPhase?.(phase);}},options.toc);
        if(options.toc){
          failureGroup=label+'目录失效';if(!tocLogged)step(label+'目录');
          const index=book.chapters.findIndex(chapter=>!(chapter.isVolume&&chapter.url?.startsWith(chapter.title)));
          if(index<0)throw Error('没有正文章节');
          if(options.content){failureGroup=label+'正文失效';step(label+'正文');book.chapter=index;const content=await loadChapter(book.chapters[index],source,book,branchExecution);if(!content.trim())throw Error('正文为空');}
        }
      }
      completed++;
    }catch(error){checkCurrent();const message=label+'：'+checkFailure(error);failures[discovery?1:0]=message;failureGroups[discovery?1:0]=failureGroup;step(message);}
  };
  try {
    if(options.search&&!keyword.trim())throw Error('请输入校验关键词');
    if(options.domain){
      outerGroup='域名失效';
      step('域名');const url=new URL(source.bookSourceUrl);if(!/^https?:$/.test(url.protocol))throw Error('域名校验需要 HTTP 或 HTTPS 源地址');
      const response=await fetchText({url:url.origin+'/',method:'HEAD',cookieJar:false},controller.signal);
      checkCurrent();if(response.status!==undefined&&response.status<100)throw Error('无法读取域名响应');completed++;
    }
    outerGroup='校验失败';
    if(options.quickMode){
      const state=await sourceState(source.bookSourceUrl);checkCurrent();
      const results=await Promise.allSettled(([false,true] as const).filter(discovery=>discovery?options.discovery:options.search).map(discovery=>branch(discovery,{...current,session:{state:JSON.parse(JSON.stringify(state))}})));
      const rejected=results.find(result=>result.status==='rejected');if(rejected?.status==='rejected')throw rejected.reason;
    }else{
      if(options.search)await branch(false,current);
      if(options.discovery)await branch(true,current);
    }
    if(failures.length)throw Error(failures.filter(Boolean).join('；'));
    if(!completed)throw Error('没有可执行的校验项目');
    step('完成');
    return { respondTime: Date.now() - start, checkResult: { status: 'ok', time: Date.now(), message: `通过 · ${completed} 个校验分支`, stages },annotations:annotations() };
  } catch (error) {
    checkSourceCancelled(execution.signal);
    if(timedOut)failureGroups.push('校验超时');else if(!failureGroups.length)failureGroups.push(outerGroup);
    return { respondTime: Date.now() - start, checkResult: { status: 'error', time: Date.now(), message: timedOut?`校验超时（${options.timeoutSeconds} 秒）`:checkFailure(error), stages },annotations:annotations() };
  } finally {clearTimeout(timer);execution.signal?.removeEventListener('abort',abort);}
}
