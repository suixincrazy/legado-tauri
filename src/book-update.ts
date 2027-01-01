import {bookSourceCover,originalBookCover,type Book} from './model';

export function updatedBook(book:Book,fresh:Book):Book {
  const sameSource=book.sourceUrl===fresh.sourceUrl;
  const sameCatalog=book.kind==='online'&&sameSource&&book.url===fresh.url;
  const grew=fresh.chapters.length>book.chapters.length;
  const hasNewChapters=sameCatalog&&(book.hasNewChapters===true||grew&&book.chapters.length>0);
  const chapters=fresh.chapters.map(chapter=>{
    const old=sameSource?book.chapters.find(item=>item.url===chapter.url):undefined;
    return {...chapter,wordCount:old?.wordCount??chapter.wordCount,content:old?.content,originalContent:old?.originalContent,reversedOriginal:old?.reversedOriginal,keepSameTitle:old?.keepSameTitle};
  });
  const locate=(index:number)=>{const previous=book.chapters[index];let found=sameSource&&previous?.url?chapters.findIndex(item=>item.url===previous.url):-1;if(found<0&&previous)found=chapters.findIndex(item=>item.title===previous.title);return found>=0?found:Math.max(0,Math.min(index,chapters.length-1));};
  const chapter=locate(!book.chapters.length&&book.legacyPosition?book.legacyPosition.chapter:book.chapter);
  const sourceCover=fresh.cover||(sameSource?bookSourceCover(book):undefined);
  const previous=originalBookCover(book);
  const custom=book.sourceCoverUrl!==undefined||previous!==bookSourceCover(book)?previous:undefined;
  const legacy=fresh.legacy??book.legacy;
  const covers:Pick<Book,'cover'|'sourceCoverUrl'|'legacy'>=custom!==undefined
    ? {cover:custom,sourceCoverUrl:sourceCover??''} : {cover:sourceCover};
  if(legacy){
    covers.legacy={...legacy};
    delete covers.legacy.coverUrl;
    delete covers.legacy.customCoverUrl;
    delete covers.legacy.persistedCoverUrl;
  }
  return {...book,...fresh,...covers,id:book.id,added:book.added,lastRead:book.lastRead,note:book.note,userTags:book.userTags,
    category:fresh.category??(sameSource?book.category:undefined),wordCount:fresh.wordCount??(sameSource?book.wordCount:undefined),
    groups:book.groups,canUpdate:book.canUpdate,pinned:book.pinned,persistedCoverUrl:book.persistedCoverUrl,order:book.order,useReplaceRule:book.useReplaceRule,reSegment:book.reSegment,tocExpanded:book.tocExpanded,readingRecordEnabled:book.readingRecordEnabled,hasNewChapters,finished:grew?false:book.finished,chapter,offset:book.offset,chapters,legacyPosition:book.legacyPosition&&{...book.legacyPosition,chapter},syncPosition:book.syncPosition&&{...book.syncPosition,chapter:locate(book.syncPosition.chapter)},latestChapterTime:grew?Date.now():book.latestChapterTime,bookmarks:book.bookmarks.map(mark=>({...mark,chapter:locate(mark.chapter)})),highlights:book.highlights?.map(mark=>({...mark,bookUrl:fresh.url||book.id,chapterIndex:locate(mark.chapterIndex),chapterUrl:chapters[locate(mark.chapterIndex)]?.url||''}))};
}
