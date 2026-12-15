import type {Book,Source} from './model';
import {loadOnlineBook,searchSource} from './sources';
import {updatedBook} from './book-update';
import {checkSourceCancelled,type SourceExecution} from './source-trace';

export async function replaceLibraryBookSource(book:Book,source:Source,execution?:SourceExecution):Promise<Book>{
  if(book.kind!=='online'||!book.sourceUrl||!book.url)throw new Error('仅支持已有网络书籍换源');
  if(source.enabled===false)throw new Error('目标书源已停用');
  checkSourceCancelled(execution?.signal);
  if(!book.author?.trim()||book.author==='未知作者')throw new Error('缺少作者，无法确认是否为同一本书');
  const results=await searchSource(source,book.name,false,undefined,1,execution);
  checkSourceCancelled(execution?.signal);
  const exact=results.filter(item=>item.name===book.name&&item.author===book.author&&!item.authorMissing);
  const candidates=[...new Map(exact.map(item=>[item.url,item])).values()];
  if(!candidates.length)throw new Error('目标书源没有找到书名和作者完全一致的结果');
  if(candidates.length>1)throw new Error('目标书源找到多个同名结果，已跳过以避免换错书');
  const fresh=await loadOnlineBook(candidates[0],source,execution);
  checkSourceCancelled(execution?.signal);
  if(fresh.name!==book.name||fresh.author!==book.author)throw new Error('详情中的书名或作者不一致');
  if(!fresh.chapters.length)throw new Error('目标书源没有可用目录');
  return updatedBook(book,fresh);
}

export type SourceChange={previous:Book;source:Source;signal:AbortSignal};
export type SaveLibraryBook=(book:Book,change?:SourceChange)=>Promise<void>;

function waitForNextBook(seconds:number,signal:AbortSignal){
  return new Promise<void>(resolve=>{
    const timer=setTimeout(finish,seconds*1000);
    function finish(){
      clearTimeout(timer);
      signal.removeEventListener('abort',finish);
      resolve();
    }
    signal.addEventListener('abort',finish,{once:true});
  });
}

export async function changeLibrarySources(books:Book[],source:Source,delay:number,signal:AbortSignal,
  save:SaveLibraryBook,progress:(text:string)=>void){
  const targets=books.filter(b=>b.kind==='online'&&b.url&&b.sourceUrl&&b.sourceUrl!==source.bookSourceUrl);
  let changed=0;
  const failures:{book:Book;error:unknown}[]=[];
  for(const [index,book] of targets.entries()){
    if(signal.aborted)break;
    if(index&&delay){
      progress(`等待 ${delay} 秒后继续 · 已处理 ${index} / ${targets.length} 本`);
      await waitForNextBook(delay,signal);
      if(signal.aborted)break;
    }
    progress(`正在换源 ${index+1} / ${targets.length} · ${book.name}`);
    try{
      const next=await replaceLibraryBookSource(book,source,{signal});
      if(signal.aborted)break;
      await save(next,{previous:book,source,signal});
      changed++;
    }catch(error){
      if(signal.aborted)break;
      failures.push({book,error});
    }
  }
  return {changed,skipped:books.length-targets.length,failures,remaining:targets.length-changed-failures.length};
}
