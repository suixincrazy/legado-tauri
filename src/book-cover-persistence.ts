import {originalBookCover,type Book,type Settings} from './model';
import {downloadCoverImage} from './cover-network';
import * as storage from './storage';

export type CoverPersistenceFailure={book:Book;error:unknown};
export type CoverAction='save'|'restore'|'restore-source';
export type CoverBatchResult={changed:number;skipped:number;failures:CoverPersistenceFailure[];cancelled:boolean};
export type CoverPersistenceProgress=(current:number,total:number,book:Book)=>void;

async function saveNetworkCover(book:Book,prefs:Settings,signal:AbortSignal){
  const current=await storage.get<Book>('books',book.id);
  if(!current)return;
  const cover=originalBookCover(current);
  if(!cover||!/^https?:\/\//i.test(cover))return;
  const image=await downloadCoverImage(cover,prefs.coverConfig?.onlyWifi===true,null,signal);
  if(image)return storage.updateBookCoverIfUnchanged(current,{image},signal);
}

export async function updateNetworkCovers(action:CoverAction,books:readonly Book[],prefs:Settings,signal:AbortSignal,onProgress?:CoverPersistenceProgress):Promise<CoverBatchResult>{
  let changed=0,skipped=0;
  const failures:CoverPersistenceFailure[]=[];
  for(let index=0;index<books.length;index++){
    if(signal.aborted)break;
    const requested=books[index];
    try{
      onProgress?.(index+1,books.length,requested);
      const updated=action==='save'
        ? await saveNetworkCover(requested,prefs,signal)
        : await storage.updateBookCoverIfUnchanged(requested,action,signal);
      if(updated)changed++;else skipped++;
    }catch(error){
      if(signal.aborted)break;
      failures.push({book:requested,error});
    }
  }
  return {changed,skipped,failures,cancelled:signal.aborted};
}
