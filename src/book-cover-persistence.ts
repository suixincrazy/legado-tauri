import {originalBookCover,type Book,type Settings} from './model';
import {downloadCoverImage} from './cover-network';
import * as storage from './storage';

export type CoverPersistenceFailure={book:Book;error:unknown};
export type CoverPersistenceResult={saved:number;skipped:number;failures:CoverPersistenceFailure[];cancelled:boolean};
export type CoverPersistenceProgress=(current:number,total:number,book:Book)=>void;

function cancelled(signal:AbortSignal){if(signal.aborted)throw new DOMException('保存封面已取消','AbortError');}

export async function persistNetworkCovers(books:readonly Book[],prefs:Settings,signal:AbortSignal,onProgress?:CoverPersistenceProgress):Promise<CoverPersistenceResult>{
  let saved=0,skipped=0,cancelledRun=false;const failures:CoverPersistenceFailure[]=[];
  for(let index=0;index<books.length;index++){
    const requested=books[index];
    try{
      cancelled(signal);onProgress?.(index+1,books.length,requested);
      const current=await storage.get<Book>('books',requested.id);
      if(!current){skipped++;continue;}
      const cover=originalBookCover(current);
      if(!cover||!/^https?:\/\//i.test(cover)){skipped++;continue;}
      const customCoverUrl=typeof current.legacy?.customCoverUrl==='string'?current.legacy.customCoverUrl:undefined;
      const expected={sourceUrl:current.sourceUrl,cover:current.cover,customCoverUrl,persistedCoverUrl:current.persistedCoverUrl};
      const image=await downloadCoverImage(cover,prefs.coverConfig?.onlyWifi===true,null,signal);
      cancelled(signal);
      if(!image){skipped++;continue;}
      const updated=await storage.updatePersistedCoverUrlIfUnchanged(current.id,expected,image,signal);
      if(updated)saved++;else skipped++;
    }catch(error){
      if(signal.aborted){cancelledRun=true;break;}
      failures.push({book:requested,error});
    }
  }
  return {saved,skipped,failures,cancelled:cancelledRun};
}
