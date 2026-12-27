import {bookSourceCover,type Book,type Source} from './model';
import {booksForShelfUpdate} from './bookshelf-model';
import {loadOnlineBook} from './sources';
import {checkSourceCancelled} from './source-trace';
import type {RuntimeSession} from './source-runtime';
import * as storage from './storage';

async function updateCatalog(book:Book,source:Source|undefined,signal:AbortSignal){
  const current=await storage.get<Book>('books',book.id);
  if(!current||!storage.sameShelfTarget(current,book))return false;
  if(!current.url)throw new Error('书籍缺少详情地址');
  if(!source)throw new Error('对应书源不存在');
  const [target]=await storage.sourceCheckTargets([source]);
  if(!target)throw new Error('书源已变化，请重新打开书架管理');
  const original=await storage.sourceState(source.bookSourceUrl);
  const session:RuntimeSession={state:JSON.parse(JSON.stringify(original))};
  checkSourceCancelled(signal);
  const fresh=await loadOnlineBook({
    name:current.name,author:current.author,url:current.url,sourceUrl:source.bookSourceUrl,
    sourceName:source.bookSourceName,variables:current.variables,cover:bookSourceCover(current),
    intro:current.intro,category:current.category,wordCount:current.wordCount
  },target.source,{signal,session});
  checkSourceCancelled(signal);
  if(!fresh.chapters.length)throw new Error('书源目录为空');
  const changes=Object.fromEntries(Object.entries(session.state||{}).filter(([key,value])=>JSON.stringify(value)!==JSON.stringify(original[key])));
  return storage.saveShelfCatalog(current,fresh,{target,signal,original,changes});
}

export async function refreshLibraryCatalogs(books:Book[],sources:Source[],signal:AbortSignal,
  progress:(current:number,total:number,book:Book)=>void){
  // Manual selections are independent of the group's caught-up-only refresh preference.
  const targets=booksForShelfUpdate(books,undefined);
  const byUrl=new Map(sources.map(source=>[source.bookSourceUrl,source]));
  const failures:{book:Book;error:unknown}[]=[];
  let updated=0,skipped=books.length-targets.length;
  for(const [index,book] of targets.entries()){
    if(signal.aborted)break;
    progress(index+1,targets.length,book);
    try{
      if(await updateCatalog(book,byUrl.get(book.sourceUrl||''),signal))updated++;
      else skipped++;
    }catch(error){
      if(signal.aborted)break;
      failures.push({book,error});
    }
  }
  return {updated,skipped,failures,remaining:books.length-updated-skipped-failures.length};
}
