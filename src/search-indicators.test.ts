import {expect,it} from 'vitest';
import {newBook,type ReadingRecord,type SearchResult} from './model';
import {searchIndicators} from './search-indicators';

const result:SearchResult={name:'Public',author:'Writer',url:'https://public.test/book',sourceUrl:'https://public.test',sourceName:'Public source'};
const book=()=>({...newBook('Public','online',[],'Writer'),url:result.url,lastRead:500});
const record=(value:Partial<ReadingRecord>={}):ReadingRecord=>({id:'record',bookId:'removed',bookName:'Public',author:'Writer',seconds:0,started:1,chapter:'',...value});
it('keeps shelf status ahead of reading history and the mark-read toggle',()=>{
 const status=searchIndicators([book()],[record()]);expect(status([result],true)).toBe('shelf');expect(status([result],false)).toBe('shelf');
 expect(searchIndicators([{...book(),lastRead:0}],[])([result],true)).toBe('shelf');
});
it('matches every grouped URL even after the local title and author change',()=>{
 const status=searchIndicators([{...book(),name:'Renamed',author:'Changed',url:'https://public.test/alternate'}],[]);
 expect(status([result],true)).toBeUndefined();expect(status([result,{...result,url:'https://public.test/alternate'}],true)).toBe('shelf');
 expect(searchIndicators([{...book(),name:'Other',url:''}],[])([{...result,url:''}],true)).toBeUndefined();
});
it('matches shelf identity across sources and falls back only for a blank search author',()=>{
 const status=searchIndicators([{...book(),url:undefined}],[]);
 expect(status([{...result,url:'other'}],true)).toBe('shelf');expect(status([{...result,author:'  '}],true)).toBe('shelf');
 expect(status([{...result,author:'Other'}],true)).toBeUndefined();
 expect(searchIndicators([{...book(),author:'',url:undefined}],[])([result],true)).toBeUndefined();
 expect(status([{...result,author:'未知作者',authorMissing:true}],true)).toBe('shelf');
 expect(status([{...result,author:'未知作者',authorMissing:false}],true)).toBeUndefined();
});
it('uses saved off-shelf records rather than lastRead or duration',()=>{
 expect(searchIndicators([],[record()])([result],true)).toBe('read');expect(searchIndicators([],[record()])([result],false)).toBeUndefined();
 expect(searchIndicators([],[])([result],true)).toBeUndefined();
});
it('keeps same-name authors separate while accepting either missing author',()=>{
 const status=searchIndicators([],[record(),record({id:'two',author:'Second'})]);
 expect(status([{...result,author:'Second'}],true)).toBe('read');expect(status([{...result,author:'Other'}],true)).toBeUndefined();
 expect(status([{...result,author:' \t'}],true)).toBe('read');
 for(const author of [undefined,'','  '])expect(searchIndicators([],[record({author})])([{...result,author:'Other'}],true)).toBe('read');
 expect(status([{...result,name:'public'}],true)).toBeUndefined();
});
it('uses edited display identity and current legacy/fallback record identity',()=>{
 const edited=record({display:{name:'Edited',author:'Editor'}}),status=searchIndicators([],[edited]);
 expect(status([result],true)).toBeUndefined();expect(status([{...result,name:'Edited',author:'Editor'}],true)).toBe('read');
 expect(searchIndicators([],[record({author:undefined,legacy:{displayBookName:'Edited',displayAuthor:'Editor'}})])([{...result,name:'Edited',author:'Editor'}],true)).toBe('read');
 const local=book();local.id='kept';local.name='Public';
 expect(searchIndicators([local],[record({bookId:'kept',author:undefined})])([{...result,author:'Other',url:'different'}],true)).toBeUndefined();
});
it('rebuilds from changed books and records without mutating input or retaining removed marks',()=>{
 const books=[book()],records=[record()];const before=JSON.stringify({books,records});
 searchIndicators(books,records)([result],true);expect(JSON.stringify({books,records})).toBe(before);
 expect(searchIndicators([],records)([result],true)).toBe('read');expect(searchIndicators([],[])([result],true)).toBeUndefined();
});
