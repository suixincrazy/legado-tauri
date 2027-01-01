import { expect,it,vi } from 'vitest';
import { updatedBook } from './book-update';
import {displayBookCover, newBook} from './model';

it('keeps edited content and maps reading marks when the catalog reorders',()=>{
  const book={...newBook('书','online',[{title:'甲',url:'/a',content:'编辑内容',originalContent:'原文',keepSameTitle:true},{title:'乙',url:'/b'}]),sourceUrl:'https://example.org',chapter:0,offset:.4,useReplaceRule:false,reSegment:true,bookmarks:[{chapter:0,offset:.4,title:'甲',created:1}]};
  const fresh={...newBook('书','online',[{title:'新增',url:'/new'},{title:'甲更新',url:'/a'},{title:'乙',url:'/b'}]),sourceUrl:book.sourceUrl};
  const result=updatedBook(book,fresh);expect(result.chapter).toBe(1);expect(result.bookmarks[0].chapter).toBe(1);expect(result.chapters[1]).toMatchObject({title:'甲更新',content:'编辑内容',originalContent:'原文',keepSameTitle:true});expect(result.useReplaceRule).toBe(false);expect(result.offset).toBe(.4);
  const other=updatedBook(book,{...fresh,sourceUrl:'https://other.example'});expect(other.chapters[1].content).toBeUndefined();expect(other.chapters[1].originalContent).toBeUndefined();expect(other.reSegment).toBe(true);
});
it('marks only a growing online catalog and keeps an unseen update across later checks',()=>{
  const book={...newBook('书','online',[{title:'甲',url:'/a'},{title:'乙',url:'/b'}]),url:'https://public.example/book',sourceUrl:'https://public.example',finished:true};
  const grown={...book,chapters:[...book.chapters,{title:'丙',url:'/c'}]};
  const result=updatedBook(book,grown);
  expect(result).toMatchObject({hasNewChapters:true,finished:false});
  expect(updatedBook(result,{...grown,chapters:[...grown.chapters].reverse()}).hasNewChapters).toBe(true);
  expect(updatedBook(result,book).hasNewChapters).toBe(true);
  expect(updatedBook(book,{...book,chapters:[...book.chapters].reverse()}).hasNewChapters).toBeFalsy();
  expect(updatedBook({...book,chapters:[]},grown).hasNewChapters).toBeFalsy();
  expect(updatedBook(book,{...grown,url:book.url+'2'}).hasNewChapters).toBeFalsy();
  expect(updatedBook(result,{...grown,sourceUrl:'https://other.example'}).hasNewChapters).toBeFalsy();
});
it('records a growing catalog once, ignoring the fetch time of unchanged and shorter results',()=>{
  const old={...newBook('示例书','online',[{title:'甲'}]),latestChapterTime:123,added:100,lastRead:300};
  const fresh={...old,latestChapterTime:800,chapters:[...old.chapters,{title:'乙'}]};
  const clock=vi.spyOn(Date,'now').mockReturnValue(900);
  try{
    const updated=updatedBook(old,fresh);
    expect(updated).toMatchObject({latestChapterTime:900,added:100,lastRead:300});
    clock.mockReturnValue(1200);
    expect(updatedBook(updated,{...fresh,latestChapterTime:1100}).latestChapterTime).toBe(900);
    expect(updatedBook(updated,{...fresh,chapters:[...fresh.chapters].reverse()}).latestChapterTime).toBe(900);
    expect(updatedBook(updated,old).latestChapterTime).toBe(900);
    expect(updatedBook({...old,latestChapterTime:undefined},old).latestChapterTime).toBeUndefined();
  }finally{clock.mockRestore();}
});
it('keeps saved and edited cover choices distinct after a source update',()=>{
  const book={...newBook('Public','online',[], 'Author'),sourceUrl:'https://old.example',cover:'https://cover.test/current.png',persistedCoverUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMoyV34HwAFXQKCQwXHOAAAAABJRU5ErkJggg==',legacy:{coverUrl:'https://cover.test/source.png',customCoverUrl:'https://cover.test/custom.png'}};
  const fresh={...newBook('Public','online',[], 'Author'),sourceUrl:'https://new.example',cover:'https://cover.test/next.png',legacy:{coverUrl:'https://cover.test/next.png'}};
  const updated=updatedBook(book,fresh);
  expect(updated.persistedCoverUrl).toBe(book.persistedCoverUrl);
  expect(displayBookCover(updated)).toBe(book.persistedCoverUrl);
  expect(displayBookCover({...updated,cover:'https://cover.test/edited.png',persistedCoverUrl:undefined,legacy:{coverUrl:'https://cover.test/source.png'}})).toBe('https://cover.test/edited.png');
});
it('maps an imported reading anchor separately from bookmark indices and advances its anchor after reorder',()=>{
  const old={...newBook('Public','online',[]),sourceUrl:'https://public.example',legacyPosition:{chapter:2,position:15,titleVisible:true,indent:2},bookmarks:[{chapter:0,offset:0,title:'First',created:1},{chapter:2,offset:0,title:'Last',created:2}]};
  const fresh={...newBook('Public','online',[{title:'First',url:'/1'},{title:'Middle',url:'/2'},{title:'Last',url:'/3'}]),sourceUrl:old.sourceUrl};
  const loaded=updatedBook(old,fresh);expect(loaded.chapter).toBe(2);expect(loaded.legacyPosition).toEqual(old.legacyPosition);expect(loaded.bookmarks.map(m=>m.chapter)).toEqual([0,2]);
  const reordered=updatedBook(loaded,{...fresh,chapters:[fresh.chapters[2],fresh.chapters[0],fresh.chapters[1]]});
  expect(reordered.chapter).toBe(0);expect(reordered.legacyPosition).toEqual({...old.legacyPosition,chapter:0});expect(reordered.bookmarks.map(m=>m.chapter)).toEqual([1,0]);
});
