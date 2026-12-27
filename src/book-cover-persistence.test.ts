import 'fake-indexeddb/auto';
import {strToU8,zipSync} from 'fflate';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,displayBookCover,newBook,withEditedCover,type Book} from './model';
import * as storage from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {bookShareMetadata} from './book-share';
import {updatedBook} from './book-update';

const download=vi.hoisted(()=>vi.fn());
vi.mock('./cover-network',()=>({downloadCoverImage:download}));
import {updateNetworkCovers} from './book-cover-persistence';

const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMoyV34HwAFXQKCQwXHOAAAAABJRU5ErkJggg==';
const fixture=(id:string,cover='https://covers.example.test/'+id+'.png'):Book=>({...newBook(id,'online',[{title:'正文',content:'Keep'}]),id,cover});

beforeEach(async()=>{const db=await (await import('idb')).openDB('legado-reader');for(const store of db.objectStoreNames)await db.clear(store);db.close();download.mockReset();download.mockResolvedValue(image);});
afterEach(()=>vi.restoreAllMocks());

it('persists only visible selected network covers and keeps the network address',async()=>{
  const first=fixture('first'),second=fixture('second','data:image/png;base64,local');
  await storage.put('books',first.id,first);await storage.put('books',second.id,second);
  const result=await updateNetworkCovers('save',[first,second],DEFAULT_SETTINGS,new AbortController().signal);
  expect(result).toMatchObject({changed:1,skipped:1,failures:[],cancelled:false});
  expect((await storage.get<Book>('books',first.id))?.cover).toBe(first.cover);
  expect((await storage.get<Book>('books',first.id))?.persistedCoverUrl).toBe(image);
  expect(download).toHaveBeenCalledTimes(1);
});

it('uses an untouched legacy custom network cover before its source cover',async()=>{
  const source='https://covers.example.test/source.png',custom='https://covers.example.test/custom.png';
  const book={...fixture('custom',source),legacy:{coverUrl:source,customCoverUrl:custom}};
  await storage.put('books',book.id,book);
  const result=await updateNetworkCovers('save',[book],DEFAULT_SETTINGS,new AbortController().signal);
  expect(result).toMatchObject({changed:1,skipped:0,failures:[],cancelled:false});
  expect(download).toHaveBeenCalledWith(custom,false,null,expect.any(AbortSignal));
  expect((await storage.get<Book>('books',book.id))?.persistedCoverUrl).toBe(image);
});

it('skips an item changed after download instead of overwriting the newer cover',async()=>{
  const book=fixture('race');await storage.put('books',book.id,book);
  download.mockImplementationOnce(async()=>{await storage.put('books',book.id,{...book,cover:'https://covers.example.test/new.png'});return image;});
  const result=await updateNetworkCovers('save',[book],DEFAULT_SETTINGS,new AbortController().signal);
  expect(result).toMatchObject({changed:0,skipped:1,failures:[]});
  expect((await storage.get<Book>('books',book.id))?.cover).toContain('/new.png');
  expect((await storage.get<Book>('books',book.id))?.persistedCoverUrl).toBeUndefined();
});

it('stops after cancellation and keeps completed items',async()=>{
  const first=fixture('first'),second=fixture('second');await storage.put('books',first.id,first);await storage.put('books',second.id,second);
  const controller=new AbortController();download.mockImplementationOnce(async()=>image).mockImplementationOnce(async()=>{controller.abort();throw new DOMException('cancelled','AbortError');});
  const result=await updateNetworkCovers('save',[first,second],DEFAULT_SETTINGS,controller.signal);
  expect(result.cancelled).toBe(true);
  expect(result.changed).toBe(1);
  expect((await storage.get<Book>('books',first.id))?.persistedCoverUrl).toBe(image);
});

it('rejects an atomic update when any expected cover field changed',async()=>{
  const book=fixture('atomic');await storage.put('books',book.id,book);
  const changed={...book,legacy:{customCoverUrl:'https://covers.example.test/custom.png'}};await storage.put('books',book.id,changed);
  expect(await storage.updateBookCoverIfUnchanged(book,{image})).toBeUndefined();
  expect((await storage.get<Book>('books',book.id))?.persistedCoverUrl).toBeUndefined();
});

it('round trips local covers through ZIP, preserving current media for both exclusion options',async()=>{
  const book={...fixture('backup'),persistedCoverUrl:image,offset:.7,legacy:{customCoverUrl:'https://covers.example.test/custom.png'}};
  await storage.put('books',book.id,book);
  const full=await readBackupArchive(await createBackupArchive());
  const omitted=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false}));
  expect(JSON.stringify(omitted.books)).not.toContain(image);
  await storage.remove('books',book.id);
  await storage.restoreData(full);
  expect(await storage.get<Book>('books',book.id)).toEqual(book);
  const current={...fixture('backup','https://covers.example.test/current.png'),persistedCoverUrl:'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'};
  for(const [archive,ignore] of [[full,['covers']],[omitted,[]]] as const){
    await storage.put('books',book.id,current);
    await storage.restoreData(archive,[...ignore]);
    const restored=(await storage.get<Book>('books',book.id))!;
    expect(restored).toMatchObject({cover:current.cover,persistedCoverUrl:current.persistedCoverUrl,offset:book.offset});
    expect(restored.legacy?.customCoverUrl).toBeUndefined();
    expect(displayBookCover(restored)).toBe(current.persistedCoverUrl);
  }
});

it('falls back from missing files, honors edited covers and continues past a failed download',async()=>{
  const first={...fixture('file'),legacy:{coverUrl:fixture('file').cover,customCoverUrl:'/old/covers/missing.png'},persistedCoverUrl:image};
  const second={...fixture('edited'),legacy:{coverUrl:fixture('old').cover,customCoverUrl:fixture('custom').cover}};
  for(const book of [first,second])await storage.put('books',book.id,book);
  download.mockRejectedValueOnce(new Error('offline'));
  const result=await updateNetworkCovers('save',[first,second],DEFAULT_SETTINGS,new AbortController().signal);
  expect(download.mock.calls.map(([url])=>url)).toEqual([first.cover,second.cover]);
  expect(result.changed).toBe(1);expect(result.failures.map(row=>row.book.id)).toEqual([first.id]);
  expect(await storage.get<Book>('books',first.id)).toEqual(first);
  expect(displayBookCover({...second,cover:''})).toBe('');
});

it('restores the custom network address, retaining newer progress and removing saved references from sharing and ZIP',async()=>{
  const source=fixture('imported'),custom=fixture('custom').cover!;
  const book={...source,persistedCoverUrl:image,legacy:{coverUrl:source.cover,customCoverUrl:custom,persistedCoverUrl:'covers/old.png'}};
  const newer={...book,offset:.8,note:'稍后读',groups:['one'],bookmarks:[{title:'标记',chapter:0,offset:.6,created:1}]};
  await storage.put('books',book.id,newer);
  const before=await readBackupArchive(await createBackupArchive());
  const result=await updateNetworkCovers('restore',[book],DEFAULT_SETTINGS,new AbortController().signal);
  expect(result).toMatchObject({changed:1,skipped:0,failures:[],cancelled:false});
  const restored=(await storage.get<Book>('books',book.id))!;
  expect(restored).toEqual({...newer,persistedCoverUrl:undefined,legacy:{coverUrl:source.cover,customCoverUrl:custom}});
  expect(displayBookCover(restored)).toBe(custom);
  expect(bookShareMetadata(restored,[])).not.toHaveProperty('persistedCoverUrl');
  expect(download).not.toHaveBeenCalled();
  const after=await readBackupArchive(await createBackupArchive());
  await storage.restoreData(before,['covers']);
  expect(displayBookCover((await storage.get<Book>('books',book.id))!)).toBe(custom);
  await storage.restoreData(before);
  expect(displayBookCover((await storage.get<Book>('books',book.id))!)).toBe(image);
  await storage.restoreData(after);
  expect(await storage.get<Book>('books',book.id)).toEqual(restored);
});

it('skips new local copies, changed addresses, deleted books and books without a copy',async()=>{
  const selected=['fresh','edited','new-source','new-custom','missing','plain'].map(id=>({...fixture(id),persistedCoverUrl:id==='plain'?undefined:image}));
  const latest=[{...selected[0],persistedCoverUrl:image+'A'},{...selected[1],cover:fixture('edit').cover},
    {...selected[2],sourceUrl:'https://changed.test/'},{...selected[3],legacy:{customCoverUrl:fixture('edit').cover}},selected[5]];
  for(const book of latest)await storage.put('books',book.id,book);
  const result=await updateNetworkCovers('restore',selected,DEFAULT_SETTINGS,new AbortController().signal);
  expect(result).toMatchObject({changed:0,skipped:6,failures:[]});
  expect(await storage.all<Book>('books')).toEqual(expect.arrayContaining(latest));
  expect(await storage.get('books','missing')).toBeUndefined();
});

it('keeps failed and cancelled copies, continues after a write failure and can save a restored cover again',async()=>{
  const books=['failed','restored','cancelled'].map(id=>({...fixture(id),persistedCoverUrl:image}));
  for(const book of books)await storage.put('books',book.id,book);
  vi.spyOn(storage,'updateBookCoverIfUnchanged').mockRejectedValueOnce(new Error('写入失败'));
  const controller=new AbortController();
  const result=await updateNetworkCovers('restore',books,DEFAULT_SETTINGS,controller.signal,index=>{if(index===3)controller.abort();});
  expect(result).toMatchObject({changed:1,skipped:0,cancelled:true,failures:[{book:books[0]}]});
  for(const book of [books[0],books[2]])expect(await storage.get('books',book.id)).toEqual(book);
  const current=(await storage.get<Book>('books',books[1].id))!;
  expect(displayBookCover(current)).toBe(current.cover);
  expect(download).not.toHaveBeenCalled();
  const saved=await updateNetworkCovers('save',[current],DEFAULT_SETTINGS,new AbortController().signal);
  expect(saved.changed).toBe(1);
  expect(await storage.get('books',current.id)).toEqual(books[1]);
});

const restoreSource=(books:Book[])=>updateNetworkCovers('restore-source',books,DEFAULT_SETTINGS,new AbortController().signal);
const savedBook=async(id:string)=>(await storage.get<Book>('books',id))!;

it('keeps the source through repeated edits, saving and both distinct restore actions',async()=>{
  const source=fixture('edited'),first=withEditedCover(source,fixture('first').cover!);
  const second=withEditedCover(first,fixture('second').cover!);
  await storage.saveBook(second);
  await updateNetworkCovers('save',[second],DEFAULT_SETTINGS,new AbortController().signal);
  const saved=await savedBook(source.id);
  expect(download).toHaveBeenCalledWith(second.cover,false,null,expect.any(AbortSignal));
  expect(bookShareMetadata(saved,[])).toMatchObject({coverUrl:source.cover,customCoverUrl:second.cover,persistedCoverUrl:image});
  await updateNetworkCovers('restore',[saved],DEFAULT_SETTINGS,new AbortController().signal);
  const network=await savedBook(source.id);
  expect(displayBookCover(network)).toBe(second.cover);
  expect(await restoreSource([network])).toMatchObject({changed:1,failures:[]});
  const restored=await savedBook(source.id);
  expect(restored).toEqual(source);
  expect(bookShareMetadata(restored,[])).not.toHaveProperty('customCoverUrl');
  expect(await restoreSource([restored])).toMatchObject({changed:0,skipped:1});
  expect(download).toHaveBeenCalledTimes(1);
});

it('restores the latest source after refresh or switching sources without reusing a former source image',async()=>{
  const first={...fixture('title'),sourceUrl:'https://old.test'};
  const customized=withEditedCover(first,fixture('user').cover!);
  const refreshed=updatedBook(customized,{...fixture('refresh'),sourceUrl:first.sourceUrl});
  const changed=updatedBook(refreshed,{...fixture('new'),sourceUrl:'https://new.test'});
  const missing=updatedBook(changed,{...fixture('absent'),sourceUrl:'https://other.test',cover:undefined});
  for(const [book,expected] of [[refreshed,fixture('refresh').cover],[changed,fixture('new').cover],[missing,'']] as const){
    expect(displayBookCover(book)).toBe(customized.cover);
    await storage.put('books',book.id,book);
    expect((await restoreSource([book])).changed).toBe(1);
    expect(displayBookCover(await savedBook(book.id))).toBe(expected);
  }
  expect(download).not.toHaveBeenCalled();
});

it('clears both imported overrides atomically while retaining unrelated changes and protecting newer images',async()=>{
  const source=fixture('import'),custom=fixture('user').cover!;
  const both={...source,cover:custom,persistedCoverUrl:image,legacy:{coverUrl:source.cover,customCoverUrl:custom,persistedCoverUrl:'saved.png',tag:'kept'}};
  const newer={...both,note:'最新备注',offset:.6,groups:['a'],bookmarks:[{title:'标记',chapter:0,offset:.5,created:1}]};
  await storage.put('books',source.id,newer);
  const saved={...fixture('saved-only'),persistedCoverUrl:image};
  await storage.put('books',saved.id,saved);
  const plain=fixture('no-changes');
  await storage.put('books',plain.id,plain);
  const deleted={...both,id:'removed'};
  const races=[{cover:'new-image'},{sourceCoverUrl:'new-original'},{persistedCoverUrl:'new-copy'},
    {sourceUrl:'new-source'},{url:'new-address'},{legacy:{...both.legacy,customCoverUrl:'new-custom'}}];
  const original=races.map((_,i)=>({...both,id:'conflict'+i}));
  const changed=original.map((row,i)=>({...row,...races[i]}));
  for(const book of changed)await storage.put('books',book.id,book);
  expect(await restoreSource([both,saved,plain,deleted,...original])).toMatchObject({changed:2,skipped:8,failures:[]});
  const clean=await savedBook(both.id);
  expect(clean).toEqual({...newer,cover:source.cover,persistedCoverUrl:undefined,legacy:{coverUrl:source.cover,tag:'kept'}});
  expect(bookShareMetadata(clean,[])).toMatchObject({coverUrl:source.cover});
  for(const key of ['customCoverUrl','persistedCoverUrl'])expect(bookShareMetadata(clean,[])).not.toHaveProperty(key);
  expect(await savedBook(saved.id)).toEqual({...saved,persistedCoverUrl:undefined});
  expect(await storage.get('books',deleted.id)).toBeUndefined();
  for(const book of [plain,...changed])expect(await savedBook(book.id)).toEqual(book);
  expect(download).not.toHaveBeenCalled();
});

it('round trips both cover states in the new ZIP and isolates excluded cover data',async()=>{
  const source={...fixture('zip',image),kind:'epub' as const};
  const selected={...withEditedCover(source,fixture('user').cover!),persistedCoverUrl:'data:image/png;base64,local'};
  await storage.saveBook(selected);
  const before=await readBackupArchive(await createBackupArchive());
  const omitted=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false}));
  for(const value of [source.cover,selected.cover,selected.persistedCoverUrl])expect(JSON.stringify(omitted.books)).not.toContain(value);
  await restoreSource([selected]);
  const after=await readBackupArchive(await createBackupArchive());
  expect(after.books).toEqual([source]);
  await storage.restoreData(before,['covers']);expect(await savedBook(source.id)).toEqual(source);
  await storage.restoreData(before);expect(await savedBook(source.id)).toEqual(selected);
  await storage.restoreData(omitted);expect(await savedBook(source.id)).toEqual(selected);
  await storage.restoreData(after);expect(await savedBook(source.id)).toEqual(source);
  const corrupt={...before,books:[{...selected,sourceCoverUrl:{}}]};
  await expect(storage.restoreData(corrupt)).rejects.toThrow('书源封面');
  expect(await savedBook(source.id)).toEqual(source);
});

it('keeps failed and unprocessed custom covers on stop, then retries only outstanding books',async()=>{
  const books=['failed','ok','stopped'].map(id=>withEditedCover(fixture(id),fixture('user').cover!));
  for(const book of books)await storage.saveBook(book);
  vi.spyOn(storage,'updateBookCoverIfUnchanged').mockRejectedValueOnce(new Error('无法写入'));
  const controller=new AbortController();
  const result=await updateNetworkCovers('restore-source',books,DEFAULT_SETTINGS,controller.signal,i=>{if(i===3)controller.abort();});
  expect(result).toMatchObject({changed:1,skipped:0,cancelled:true,failures:[{book:books[0]}]});
  expect(await savedBook('ok')).toEqual({...books[1],sourceCoverUrl:undefined,cover:books[1].sourceCoverUrl});
  for(const book of [books[0],books[2]])expect(await savedBook(book.id)).toEqual(book);
  expect(await restoreSource(await storage.all<Book>('books'))).toMatchObject({changed:2,skipped:1,failures:[]});
});

it('keeps an embedded original when an imported custom file is missing or later removed',async()=>{
  const rows=['missing','user'].map(name=>({name,bookUrl:'https://books.example.test/'+name,
    coverUrl:'covers/original.png',customCoverUrl:name==='missing'?'covers/missing.png':'https://covers.example.test/custom.png'}));
  const backup=await readBackupArchive(zipSync({'bookshelf.json':strToU8(JSON.stringify(rows)),
    'covers/original.png':Uint8Array.from(atob(image.split(',')[1]),c=>c.charCodeAt(0))}));
  const [missing,edited]=backup.books;
  expect(displayBookCover(missing)).toBe(image);
  expect(displayBookCover(edited)).toBe(rows[1].customCoverUrl);
  await storage.restoreData(backup);
  expect((await restoreSource(backup.books)).changed).toBe(2);
  for(const {id} of backup.books){
    const clean=await savedBook(id);
    expect(displayBookCover(clean)).toBe(image);
    expect(bookShareMetadata(clean,[])).not.toHaveProperty('customCoverUrl');
  }
});
