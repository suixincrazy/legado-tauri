import type {Book,Settings} from './model';
import {downloadCoverImage} from './cover-network';
import * as storage from './storage';

export type CoverPersistenceFailure={book:Book;error:unknown};
export type CoverPersistenceResult={saved:number;skipped:number;failures:CoverPersistenceFailure[];cancelled:boolean};
export type CoverPersistenceProgress=(current:number,total:number,book:Book)=>void;

function networkCover(book:Book):string|undefined {
  const source=typeof book.legacy?.coverUrl==='string'?book.legacy.coverUrl:undefined;
  const custom=typeof book.legacy?.customCoverUrl==='string'?book.legacy.customCoverUrl:undefined;
  // Legacy rows may still hold the source URL in `cover` while the edited
  // custom URL remains in the original metadata. Keep an explicitly edited
  // current value authoritative, but persist the custom URL for untouched rows.
  const value=custom&&(!book.cover||book.cover===source)?custom:book.cover;
  return typeof value==='string'&&/^https?:/i.test(value)?value:undefined;
}
function cancelled(signal:AbortSignal){if(signal.aborted)throw new DOMException('保存封面已取消','AbortError');}

export async function persistNetworkCovers(books:readonly Book[],prefs:Settings,signal:AbortSignal,onProgress?:CoverPersistenceProgress):Promise<CoverPersistenceResult>{
  let saved=0,skipped=0,cancelledRun=false;const failures:CoverPersistenceFailure[]=[];
  for(let index=0;index<books.length;index++){
    const requested=books[index];
    try{
      cancelled(signal);onProgress?.(index+1,books.length,requested);
      const current=await storage.get<Book>('books',requested.id);
      if(!current){skipped++;continue;}
      const cover=networkCover(current);
      if(!cover){skipped++;continue;}
      const customCoverUrl=typeof current.legacy?.customCoverUrl==='string'?current.legacy.customCoverUrl:undefined;
      const expected={sourceUrl:current.sourceUrl,cover:current.cover,customCoverUrl,persistedCoverUrl:current.persistedCoverUrl};
      const image=await downloadCoverImage(cover,prefs.coverConfig?.onlyWifi===true,null,signal);
      if(!image){skipped++;continue;}
      cancelled(signal);
      const updated=await storage.updatePersistedCoverUrlIfUnchanged(current.id,expected,image);
      if(updated)saved++;else skipped++;
    }catch(error){
      if((error as DOMException)?.name==='AbortError'){cancelledRun=true;break;}
      failures.push({book:requested,error});
    }
  }
  return {saved,skipped,failures,cancelled:cancelledRun};
}
