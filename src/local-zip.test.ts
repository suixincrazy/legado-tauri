import 'fake-indexeddb/auto';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import {strToU8,zipSync} from 'fflate';
import {openLocalZip,visibleZipMembers} from './local-zip';
import {LocalFolderBatch} from './local-folder-batch';
import {originalBookBytes,bookFileSha256} from './local-book-file';
import {newBook} from './model';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';

const body=strToU8('\uFEFF第一章 开始\r\nPublic ZIP text.'),epub=zipSync({'META-INF/container.xml':strToU8('<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),'book.opf':strToU8('<package><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Embedded title</dc:title><dc:creator>Embedded author</dc:creator></metadata><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>'),'a.xhtml':strToU8('<h1>Public</h1><p>Text EPUB.</p>')});
const bytes=()=>zipSync({'A/Same.txt':body,'B/Same.txt':body,'Book.epub':epub,'Bad.epub':body,'Empty.txt':new Uint8Array(),'Nested.zip':epub,'No.pdf':body,'../outside.txt':body});
const backup=async()=>{const b=JSON.parse(await storage.backup());delete b.created;return b;};
beforeEach(async()=>{await storage.all('books');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();await storage.put('settings','txtTocRules',[]);});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

it('lists unsupported reasons and filters by literal path/type without extracting or saving',async()=>{
  const archive=await openLocalZip('Public %.zip',bytes());expect(archive.members).toHaveLength(8);expect(archive.members.filter(m=>m.blocked)).toHaveLength(3);expect(visibleZipMembers(archive.members,'B/','txt','name')).toHaveLength(1);expect(visibleZipMembers(archive.members,'','epub','size')).toHaveLength(2);expect(await storage.all('books')).toEqual([]);await archive.close();
});
it('imports independent original-byte copies with archive metadata, keeps embedded EPUB fields and isolates failures',async()=>{
  const raw=bytes(),unchanged=raw.slice(),archive=await openLocalZip('Public %.zip',raw),items=archive.members.filter(m=>!m.blocked);raw.fill(0);
  const batch=new LocalFolderBatch(archive,items,'Ignored group');expect(batch.archive).toBe(true);expect(batch.suggestedGroupName).toBeUndefined();await batch.run('pending',()=>{});
  expect(batch.snapshot().map(i=>i.status)).toEqual(['success','success','success','failed','failed']);const books=await storage.all<any>('books');expect(books).toHaveLength(3);expect(new Set(books.map(b=>b.id)).size).toBe(3);
  for(const book of books){expect(Array.from(originalBookBytes(book))).toEqual(Array.from(book.kind==='txt'?body:epub));expect(book.archiveOrigin).toEqual({name:'Public %.zip',size:unchanged.length,sha256:bookFileSha256(unchanged),path:book.kind==='epub'?['Book.epub']:[expect.stringMatching(/^[AB]$/),'Same.txt']});expect(book.localOrigin).toBeUndefined();}
  expect(books.find(b=>b.kind==='epub')).toMatchObject({name:'Embedded title',author:'Embedded author',localFileName:'Book.epub'});await archive.close();
});
it('retries only a failed transaction with the current filename rule and retains already committed IDs',async()=>{
  const archive=await openLocalZip('Retry.zip',zipSync({'A.txt':body,'B.txt':body})),batch=new LocalFolderBatch(archive,archive.members),save=storage.addBookCopy;
  vi.spyOn(storage,'addBookCopy').mockRejectedValueOnce(new Error('Storage fixture')).mockImplementation(save);await batch.run('pending',()=>{});const completed=batch.snapshot()[1];
  await storage.put('settings','localFilenameRule','name = "Rule " + src; author = "Writer"');await batch.run('failed',()=>{});await batch.run('pending',()=>{});
  expect(batch.snapshot()[1]).toEqual(completed);expect(await storage.all('books')).toHaveLength(2);expect(batch.snapshot()[0].bookName).toBe('Rule A');await archive.close();
});
it('cancels an in-flight member, ignores late output and continues without duplicating the successful copy',async()=>{
  const archive=await openLocalZip('Cancel.zip',zipSync({'A.txt':body,'B.txt':body,'C.txt':body})),read=archive.archive.read;let finish!:(value:any)=>void,signal:AbortSignal|undefined;
  archive.archive.read=vi.fn<typeof read>(async(entry,current)=>{if(entry.name==='B.txt'){signal=current;return new Promise<Awaited<ReturnType<typeof read>>>(resolve=>{finish=resolve;});}return read(entry,current);});
  const batch=new LocalFolderBatch(archive,archive.members),work=batch.run('pending',()=>{});await vi.waitFor(()=>expect(finish).toBeDefined());const completed=batch.snapshot()[0];batch.cancel();expect(signal?.aborted).toBe(true);finish({bytes:body});await work;
  expect(batch.snapshot().map(i=>i.status)).toEqual(['success','cancelled','cancelled']);archive.archive.read=read;await batch.run('cancelled',()=>{});expect(batch.snapshot()[0]).toEqual(completed);expect(await storage.all('books')).toHaveLength(3);await archive.close();
});
it('rejects forged member selections and closed or cancelled sessions',async()=>{
  const archive=await openLocalZip('Bound.zip',zipSync({'A.txt':body})),entry=archive.members[0];await expect(archive.read({...entry,path:['Other.txt']})).rejects.toThrow('不属于');await expect(archive.read({...entry,size:1})).rejects.toThrow('不属于');
  const controller=new AbortController();controller.abort();await expect(archive.read(entry,controller.signal)).rejects.toMatchObject({name:'AbortError'});await archive.close();await expect(archive.read(entry)).rejects.toThrow('已关闭');await expect(openLocalZip('Invalid/name.zip',bytes())).rejects.toThrow('来源');
});
it('preserves original books, progress, bookmarks, records, archive provenance and raw bytes through its own ZIP',async()=>{
  const kept={...newBook('Same','txt',[{title:'Protected',content:'Protected body'}]),offset:.625,bookmarks:[{chapter:0,offset:.2,title:'Kept mark',created:1}]};await storage.put('books',kept.id,kept);await storage.put('records','kept',{id:'kept',bookId:kept.id,seconds:17.25});const before=await backup();
  const archive=await openLocalZip('Backup.zip',zipSync({'A/Same.txt':body,'Book.epub':epub})),batch=new LocalFolderBatch(archive,archive.members);await batch.run('pending',()=>{});const after=await backup();expect(after.books.find((b:any)=>b.id===kept.id)).toEqual(kept);expect(after.records).toEqual(before.records);
  const payload=await readBackupArchive(await createBackupArchive(defaultContent));await storage.remove('books',batch.snapshot()[0].bookId!);await storage.restore(JSON.stringify(payload));expect(await backup()).toEqual(after);
  const corrupt=structuredClone(payload);corrupt.books.find((b:any)=>b.archiveOrigin).archiveOrigin.path=['..','escape.txt'];await expect(storage.restore(JSON.stringify(corrupt))).rejects.toThrow('路径');expect(await backup()).toEqual(after);await archive.close();
});
it('terminates the worker lifecycle on abort and timeout without accepting late output',async()=>{
  const workers:any[]=[];class FakeWorker{onmessage:any;onerror:any;terminate=vi.fn();postMessage=vi.fn();constructor(){workers.push(this);}}
  vi.stubGlobal('Worker',FakeWorker);const controller=new AbortController(),pending=openLocalZip('Slow.zip',bytes(),controller.signal);expect(workers).toHaveLength(1);controller.abort();await expect(pending).rejects.toMatchObject({name:'AbortError'});expect(workers[0].terminate).toHaveBeenCalledOnce();
  workers[0].onmessage({data:{value:{entries:[],sha256:'a'.repeat(64)}}});expect(await storage.all('books')).toEqual([]);
  vi.useFakeTimers();try{const timeout=openLocalZip('Timeout.zip',bytes()),check=expect(timeout).rejects.toThrow('超时');await vi.advanceTimersByTimeAsync(30000);await check;expect(workers[1].terminate).toHaveBeenCalledOnce();}finally{vi.useRealTimers();}
});
