import 'fake-indexeddb/auto';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import {strToU8,zipSync} from 'fflate';
import {LocalFolderBatch} from './local-folder-batch';
import {type LocalFolder,type LocalFolderEntry} from './local-folder';
import {newBook} from './model';
import * as storage from './storage';
import {originalBookBytes} from './local-book-file';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';

const body=strToU8('\uFEFF第一章 开始\r\nPublic original text.');
const epub=zipSync({'META-INF/container.xml':strToU8('<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),'book.opf':strToU8('<package><metadata/><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>'),'a.xhtml':strToU8('<h1>Public chapter</h1><p>Public directory EPUB</p>')});
const entry=(name:string,size=body.length):LocalFolderEntry=>({name:name.split('/').pop()!,path:name.split('/'),size,modified:1000,directory:false});
const folder=(read:LocalFolder['read']):LocalFolder=>({name:'中文 空格%',note:'Public fixture',read,list:async()=>[],close:async()=>{}});
const backup=async()=>{const value=JSON.parse(await storage.backup());delete value.created;return value;};
beforeEach(async()=>{await storage.all('books');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();await storage.put('settings','txtTocRules',[]);});
afterEach(()=>vi.restoreAllMocks());

it('continues after read/parse failures and keeps same names as independent original-byte copies',async()=>{
  const stages:string[]=[];const batch=new LocalFolderBatch(folder(async item=>{if(item.name==='denied.txt')throw new Error('读取权限失效');return item.name==='book.epub'?epub:body;}),[entry('A/Same.txt'),entry('denied.txt'),entry('bad.epub'),entry('book.epub',epub.length),entry('B/Same.txt')]);
  await batch.run('pending',items=>stages.push(items.map(i=>i.status).join(',')));
  expect(batch.snapshot().map(i=>i.status)).toEqual(['success','failed','failed','success','success']);expect(stages).toContain('parsing,pending,pending,pending,pending');expect(stages).toContain('saving,pending,pending,pending,pending');
  const books=await storage.all<any>('books');expect(books).toHaveLength(3);expect(books.filter(b=>b.name==='Same')).toHaveLength(2);expect(new Set(books.map(b=>b.id)).size).toBe(3);
  for(const book of books)expect(Array.from(originalBookBytes(book))).toEqual(Array.from(book.kind==='epub'?epub:body));
  expect(books.filter(b=>b.name==='Same').map(b=>b.localOrigin.path.join('/')).sort()).toEqual(['A/Same.txt','B/Same.txt']);
});
it('retries only failed files and preserves already committed IDs and book data',async()=>{
  let fail=true;const calls:string[]=[];const batch=new LocalFolderBatch(folder(async item=>{calls.push(item.name);if(fail&&item.name==='b.txt')throw new Error('权限失效');return body;}),[entry('a.txt'),entry('b.txt')]);
  await batch.run('pending',()=>{});const first=batch.snapshot()[0];fail=false;await batch.run('failed',()=>{});await batch.run('pending',()=>{});await batch.run('failed',()=>{});
  expect(calls).toEqual(['a.txt','b.txt','b.txt']);expect(batch.snapshot()[0]).toEqual(first);expect(await storage.all('books')).toHaveLength(2);
});
it('cancels an in-flight read, ignores late bytes, stops scheduling and explicitly continues cancelled items',async()=>{
  let delayed=true,finish!:(value:Uint8Array)=>void,signal:AbortSignal|undefined;const calls:string[]=[];
  const batch=new LocalFolderBatch(folder(async(item,current)=>{calls.push(item.name);if(delayed&&item.name==='b.txt'){signal=current;return new Promise(resolve=>{finish=resolve;});}return body;}),['a.txt','b.txt','c.txt'].map(name=>entry(name)));
  const work=batch.run('pending',()=>{});await vi.waitFor(()=>expect(finish).toBeDefined());const first=batch.snapshot()[0];batch.cancel();expect(signal?.aborted).toBe(true);finish(body);await work;
  expect(batch.snapshot().map(i=>i.status)).toEqual(['success','cancelled','cancelled']);expect(await storage.all('books')).toHaveLength(1);delayed=false;await batch.run('cancelled',()=>{});
  expect(batch.snapshot()[0]).toEqual(first);expect(calls).toEqual(['a.txt','b.txt','b.txt','c.txt']);expect(await storage.all('books')).toHaveLength(3);
});
it('cancels before parse/save without creating copies and keeps post-commit cancellation successful',async()=>{
  for(const stage of ['parsing','saving']){const batch=new LocalFolderBatch(folder(async()=>body),[entry(stage+'.txt')]);await batch.run('pending',items=>{if(items[0].status===stage)batch.cancel();});expect(batch.snapshot()[0].status).toBe('cancelled');}
  expect(await storage.all('books')).toHaveLength(0);
  const batch=new LocalFolderBatch(folder(async()=>body),[entry('a.txt'),entry('b.txt')]);await batch.run('pending',items=>{if(items[0].status==='success')batch.cancel();});expect(batch.snapshot().map(i=>i.status)).toEqual(['success','cancelled']);expect(await storage.all('books')).toHaveLength(1);
});
it('rejects empty/changed/disguised files, oversize entries and unsupported or repeated selections',async()=>{
  for(const items of [[],[entry('a.txt'),entry('a.txt')],[entry('a.zip')],[{...entry('a.txt'),directory:true}],[entry('a.txt',50*1024*1024+1)]])expect(()=>new LocalFolderBatch(folder(async()=>body),items)).toThrow();
  const batch=new LocalFolderBatch(folder(async item=>item.name==='empty.txt'?new Uint8Array():item.name==='changed.txt'?strToU8('Changed'):epub),[entry('empty.txt',0),entry('changed.txt'),entry('archive.txt',epub.length)]);await batch.run('pending',()=>{});expect(batch.snapshot().map(i=>i.status)).toEqual(['failed','failed','failed']);expect(await storage.all('books')).toEqual([]);
});
it('snapshots entry paths, ignores concurrent starts, and continues after a storage failure',async()=>{
  const source=folder(vi.fn(async()=>body)),item=entry('a.txt');const batch=new LocalFolderBatch(source,[item,entry('b.txt')]);item.path[0]='else.txt';batch.snapshot()[0].entry.path[0]='tampered.txt';
  const original=storage.addBookCopy;vi.spyOn(storage,'addBookCopy').mockRejectedValueOnce(new Error('Quota fixture')).mockImplementation(original);
  const first=batch.run('pending',()=>{});await batch.run('pending',()=>{});await first;expect(batch.snapshot().map(i=>i.status)).toEqual(['failed','success']);expect(batch.snapshot()[0].entry.path).toEqual(['a.txt']);expect(source.read).toHaveBeenCalledTimes(2);
});
it('retains old progress, bookmarks, records and originals through the new backup ZIP and restore',async()=>{
  const kept={...newBook('Same','txt',[{title:'Kept',content:'Protected'}]),offset:.625,bookmarks:[{chapter:0,offset:.2,title:'Saved mark',created:1}]};await storage.put('books',kept.id,kept);await storage.put('records','kept',{id:'kept',bookId:kept.id,bookName:'Same',chapter:'Kept',started:1,seconds:17.25});await storage.put('settings','bookAutoUpload',true);const before=await backup();
  const batch=new LocalFolderBatch(folder(async()=>body),[entry('A/Same.txt'),entry('B/Same.txt')]);await batch.run('pending',()=>{});const after=await backup();expect(after.books.find((b:any)=>b.id===kept.id)).toEqual(kept);expect(after.records).toEqual(before.records);expect(after.managerPreferences).toEqual(before.managerPreferences);
  const archive=await readBackupArchive(await createBackupArchive(defaultContent));await storage.remove('books',batch.snapshot()[0].bookId!);await storage.restore(JSON.stringify(archive));expect(await backup()).toEqual(after);expect(JSON.stringify(archive)).not.toContain('requestId');
});
