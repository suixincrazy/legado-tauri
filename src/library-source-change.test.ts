import {afterEach,expect,it,vi} from 'vitest';
import {newBook,type SearchResult,type Source} from './model';
import {changeLibrarySources,replaceLibraryBookSource} from './library-source-change';

vi.mock('./sources',()=>({searchSource:vi.fn(),loadOnlineBook:vi.fn()}));
import {loadOnlineBook,searchSource} from './sources';

const source:Source={bookSourceUrl:'https://target.test',bookSourceName:'Target',enabled:true};
const book={...newBook('Public','online',[{title:'第一章',url:'old-1',content:'cached'},{title:'第二章',url:'old-2'}],'Writer'),id:'book',sourceUrl:'https://old.test',url:'https://old.test/book',chapter:1,offset:.4,lastRead:42,finished:true,groups:['group'],canUpdate:false,pinned:true,useReplaceRule:false,bookmarks:[{chapter:0,offset:.25,title:'mark',created:5}],note:'keep'};
const result=(url:string,name='Public',author='Writer'):SearchResult=>({name,author,url,sourceUrl:source.bookSourceUrl,sourceName:source.bookSourceName});
afterEach(()=>vi.resetAllMocks());

it('requires one exact book and author match, loads its catalog, and migrates the reader state',async()=>{
  vi.mocked(searchSource).mockResolvedValue([result('https://target.test/partial','Public extra'),result('https://target.test/book')]);
  vi.mocked(loadOnlineBook).mockResolvedValue({...newBook('Public','online',[{title:'第二章',url:'new-2'},{title:'第一章',url:'new-1'}],'Writer'),sourceUrl:source.bookSourceUrl,url:'https://target.test/book'});
  const replacement=await replaceLibraryBookSource(book,source);
  expect(searchSource).toHaveBeenCalledWith(source,'Public',false,undefined,1,undefined);
  expect(loadOnlineBook).toHaveBeenCalledWith(result('https://target.test/book'),source,undefined);
  expect(replacement).toMatchObject({id:'book',sourceUrl:source.bookSourceUrl,url:'https://target.test/book',chapter:0,offset:.4,lastRead:42,finished:true,groups:['group'],canUpdate:false,pinned:true,useReplaceRule:false,note:'keep'});
  expect(replacement.bookmarks[0].chapter).toBe(1);
  expect(replacement.chapters[1].content).toBeUndefined();
});

it('skips no-match and ambiguous matches without loading or changing the old book',async()=>{
  vi.mocked(searchSource).mockResolvedValueOnce([]);
  await expect(replaceLibraryBookSource(book,source)).rejects.toThrow('没有找到书名和作者完全一致');
  vi.mocked(searchSource).mockResolvedValueOnce([result('https://target.test/a'),result('https://target.test/b')]);
  await expect(replaceLibraryBookSource(book,source)).rejects.toThrow('找到多个同名结果');
  expect(loadOnlineBook).not.toHaveBeenCalled();
});

it('rejects disabled sources and non-online books before network requests',async()=>{
  await expect(replaceLibraryBookSource(book,{...source,enabled:false})).rejects.toThrow('已停用');
  await expect(replaceLibraryBookSource({...book,kind:'txt'},source)).rejects.toThrow('仅支持已有网络书籍');
  expect(searchSource).not.toHaveBeenCalled();
});

it('honors cancellation before a matching result can be loaded',async()=>{
  const controller=new AbortController();
  vi.mocked(searchSource).mockImplementationOnce(async()=>{controller.abort();return [result('https://target.test/book')];});
  await expect(replaceLibraryBookSource(book,source,{signal:controller.signal})).rejects.toMatchObject({name:'AbortError'});
  expect(loadOnlineBook).not.toHaveBeenCalled();
});

it('leaves an unknown author, a mismatched detail or an empty catalog untouched',async()=>{
  await expect(replaceLibraryBookSource({...book,author:'未知作者'},source)).rejects.toThrow('缺少作者');
  expect(searchSource).not.toHaveBeenCalled();
  vi.mocked(searchSource).mockResolvedValue([result('https://target.test/book')]);
  vi.mocked(loadOnlineBook).mockResolvedValueOnce({...book,author:'Other'}).mockResolvedValueOnce({...book,chapters:[]});
  await expect(replaceLibraryBookSource(book,source)).rejects.toThrow('不一致');
  await expect(replaceLibraryBookSource(book,source)).rejects.toThrow('没有可用目录');
});

it('skips local and same-source rows and continues after storage failure',async()=>{
  const hit=result('https://target.test/book');
  vi.mocked(searchSource).mockResolvedValue([hit,hit]);
  vi.mocked(loadOnlineBook).mockResolvedValue({...book,sourceUrl:hit.sourceUrl,url:hit.url});
  const save=vi.fn(async()=>{}).mockRejectedValueOnce(Error('空间不足'));
  const rows=[book,{...book,kind:'txt' as const},{...book,sourceUrl:source.bookSourceUrl},{...book,id:'other'}];
  const summary=await changeLibrarySources(rows,source,0,new AbortController().signal,save,vi.fn());
  expect(summary).toMatchObject({changed:1,skipped:2,remaining:0,failures:[{book}]});
  expect(save).toHaveBeenCalledTimes(2);
  expect(searchSource).toHaveBeenCalledTimes(2);
});

it('interrupts a pending delay without starting the next request or losing a completed write',async()=>{
  const controller=new AbortController(),save=vi.fn(async()=>{});
  vi.mocked(searchSource).mockResolvedValue([result('https://target.test/book')]);
  vi.mocked(loadOnlineBook).mockResolvedValue({...book,sourceUrl:source.bookSourceUrl});
  const summary=await changeLibrarySources([book,{...book,id:'next'}],source,9999,controller.signal,save,text=>{
    if(text.includes('等待'))queueMicrotask(()=>controller.abort());
  });
  expect(summary).toEqual({changed:1,skipped:0,remaining:1,failures:[]});
  expect(searchSource).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledTimes(1);
});

it('does not commit a catalog that resolves after stop',async()=>{
  const controller=new AbortController(),save=vi.fn(async()=>{});
  vi.mocked(searchSource).mockResolvedValue([result('https://target.test/book')]);
  vi.mocked(loadOnlineBook).mockImplementation(async()=>{controller.abort();return book;});
  const summary=await changeLibrarySources([book],source,0,controller.signal,save,vi.fn());
  expect(summary.remaining).toBe(1);
  expect(save).not.toHaveBeenCalled();
});
