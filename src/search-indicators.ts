import type {Book,ReadingRecord,SearchResult} from './model';
import {readingRecordGroup} from './reading-records';

export function searchIndicators(books:Book[],records:readonly ReadingRecord[]) {
  const names=new Set<string>(),identities=new Set<string>(),urls=new Set<string>(),authors=new Map<string,Set<string>>();
  for(const book of books){
    names.add(book.name);identities.add(JSON.stringify([book.name,book.author]));
    if(book.url?.trim())urls.add(book.url);
  }
  for(const record of records){
    const identity=readingRecordGroup(record,books),values=authors.get(identity.name)||new Set<string>();
    values.add(identity.author||'');authors.set(identity.name,values);
  }
  return (items:readonly SearchResult[],markRead:boolean):'shelf'|'read'|undefined=>{
    if(items.some(item=>!!item.url.trim()&&urls.has(item.url)||(!item.authorMissing&&item.author.trim()?identities.has(JSON.stringify([item.name,item.author])):names.has(item.name))))return 'shelf';
    if(markRead&&items.some(item=>{
      const values=authors.get(item.name);
      return !!values&&(item.authorMissing||!item.author.trim()||values.has(item.author)||[...values].some(author=>!author.trim()));
    }))return 'read';
    return undefined;
  };
}
