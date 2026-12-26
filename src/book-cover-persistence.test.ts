import 'fake-indexeddb/auto';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,newBook,type Book} from './model';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive} from './backup-archive';

const download=vi.hoisted(()=>vi.fn());
vi.mock('./cover-network',()=>({downloadCoverImage:download}));
import {persistNetworkCovers} from './book-cover-persistence';

const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const fixture=(id:string,cover='https://covers.example.test/'+id+'.png'):Book=>({...newBook(id,'online',[{title:'正文',content:'Keep'}]),id,cover});

beforeEach(async()=>{const db=await (await import('idb')).openDB('legado-reader');for(const store of db.objectStoreNames)await db.clear(store);db.close();download.mockReset();download.mockResolvedValue(image);});
afterEach(()=>vi.restoreAllMocks());

it('persists only visible selected network covers and keeps the network address',async()=>{
  const first=fixture('first'),second=fixture('second','data:image/png;base64,local');
  await storage.put('books',first.id,first);await storage.put('books',second.id,second);
  const result=await persistNetworkCovers([first,second],DEFAULT_SETTINGS,new AbortController().signal);
  expect(result).toMatchObject({saved:1,skipped:1,failures:[],cancelled:false});
  expect((await storage.get<Book>('books',first.id))?.cover).toBe(first.cover);
  expect((await storage.get<Book>('books',first.id))?.persistedCoverUrl).toBe(image);
  expect(download).toHaveBeenCalledTimes(1);
});

it('uses an untouched legacy custom network cover before its source cover',async()=>{
  const source='https://covers.example.test/source.png',custom='https://covers.example.test/custom.png';
  const book={...fixture('custom',source),legacy:{coverUrl:source,customCoverUrl:custom}};
  await storage.put('books',book.id,book);
  const result=await persistNetworkCovers([book],DEFAULT_SETTINGS,new AbortController().signal);
  expect(result).toMatchObject({saved:1,skipped:0,failures:[],cancelled:false});
  expect(download).toHaveBeenCalledWith(custom,false,null,expect.any(AbortSignal));
  expect((await storage.get<Book>('books',book.id))?.persistedCoverUrl).toBe(image);
});

it('skips an item changed after download instead of overwriting the newer cover',async()=>{
  const book=fixture('race');await storage.put('books',book.id,book);
  download.mockImplementationOnce(async()=>{await storage.put('books',book.id,{...book,cover:'https://covers.example.test/new.png'});return image;});
  const result=await persistNetworkCovers([book],DEFAULT_SETTINGS,new AbortController().signal);
  expect(result).toMatchObject({saved:0,skipped:1,failures:[]});
  expect((await storage.get<Book>('books',book.id))?.cover).toContain('/new.png');
  expect((await storage.get<Book>('books',book.id))?.persistedCoverUrl).toBeUndefined();
});

it('stops after cancellation and keeps completed items',async()=>{
  const first=fixture('first'),second=fixture('second');await storage.put('books',first.id,first);await storage.put('books',second.id,second);
  const controller=new AbortController();download.mockImplementationOnce(async()=>image).mockImplementationOnce(async()=>{controller.abort();throw new DOMException('cancelled','AbortError');});
  const result=await persistNetworkCovers([first,second],DEFAULT_SETTINGS,controller.signal);
  expect(result.cancelled).toBe(true);
  expect(result.saved).toBe(1);
  expect((await storage.get<Book>('books',first.id))?.persistedCoverUrl).toBe(image);
});

it('rejects an atomic update when any expected cover field changed',async()=>{
  const book=fixture('atomic');await storage.put('books',book.id,book);
  const changed={...book,legacy:{customCoverUrl:'https://covers.example.test/custom.png'}};await storage.put('books',book.id,changed);
  expect(await storage.updatePersistedCoverUrlIfUnchanged(book.id,{sourceUrl:book.sourceUrl,cover:book.cover,customCoverUrl:undefined,persistedCoverUrl:undefined},image)).toBeUndefined();
  expect((await storage.get<Book>('books',book.id))?.persistedCoverUrl).toBeUndefined();
});

it('keeps persisted covers in the native backup and when cover restore is ignored',async()=>{
  const book={...fixture('backup'),persistedCoverUrl:image};await storage.put('books',book.id,book);
  const archive=await createBackupArchive();
  expect((await readBackupArchive(archive)).books.find((row:Book)=>row.id===book.id)?.persistedCoverUrl).toBe(image);
  const incoming=JSON.parse(await storage.backup());
  incoming.books[0].cover='https://covers.example.test/replaced.png';incoming.books[0].persistedCoverUrl='data:image/png;base64,changed';
  await storage.restore(JSON.stringify(incoming),['covers']);
  expect(await storage.get<Book>('books',book.id)).toMatchObject({cover:book.cover,persistedCoverUrl:image});
});
