import 'fake-indexeddb/auto';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import {zipSync,strToU8} from 'fflate';
import {RemoteBookBatch,type RemoteImportItem} from './remote-book-batch';
import {RemoteBookClient,type RemoteBookEntry} from './remote-books';
import type {RemoteBookServer} from './remote-books-model';
import type {DavRequest,DavResponse} from './backup-transport';
import {newBook} from './model';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';

const server:RemoteBookServer={id:'public',name:'Public server',url:'https://books.test/public/',username:'reader',password:'example'};
const entry=(name:string):RemoteBookEntry=>({url:server.url+name,name:name.split('/').pop()!,directory:false,size:30,modified:0});
const ok:DavResponse={status:200,text:'',bytes:strToU8('Public batch body. 中文正文。')};
const epub=zipSync({'META-INF/container.xml':strToU8('<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),'book.opf':strToU8('<package><metadata/><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>'),'a.xhtml':strToU8('<h1>Batch chapter</h1><p>Public batch EPUB text</p>')});
beforeEach(async()=>{await storage.all('books');const db=await openDB('legado-reader');for(const n of db.objectStoreNames)await db.clear(n);db.close();await storage.put('settings','txtTocRules',[]);});
afterEach(()=>vi.restoreAllMocks());
const backup=async()=>{const value=JSON.parse(await storage.backup());delete value.created;return value;};
it('imports each item independently, continues after a failed download or parse, and reports actual stage transitions',async()=>{
  const seen:string[]=[];const requests:DavRequest[]=[];
  const client=new RemoteBookClient(server,async request=>{requests.push(request);if(request.url.endsWith('missing.txt'))return{status:404,text:''};if(request.url.endsWith('bad.epub'))return ok;if(request.url.endsWith('good.epub'))return{...ok,bytes:epub};return ok;});
  const batch=new RemoteBookBatch(server,['Same.txt','missing.txt','bad.epub','good.epub','folder/Same.txt'].map(entry),client);
  await batch.run('pending',items=>seen.push(items.map(item=>item.status).join(',')));
  expect(batch.running).toBe(false);expect(batch.snapshot().map(i=>i.status)).toEqual(['success','failed','failed','success','success']);
  expect(seen).toContain('downloading,pending,pending,pending,pending');expect(seen).toContain('parsing,pending,pending,pending,pending');expect(seen).toContain('saving,pending,pending,pending,pending');
  const books=await storage.all<any>('books');expect(books).toHaveLength(3);expect(books.filter(b=>b.name==='Same')).toHaveLength(2);expect(new Set(books.map(b=>b.id)).size).toBe(3);expect(books.find(b=>b.kind==='epub').chapters[0].content).toContain('Public batch EPUB');expect(requests.every(request=>request.method==='GET')).toBe(true);
});
it('retries only failed items, leaves saved IDs untouched and does not replay successful or cancelled items',async()=>{
  let fail=true;const calls:string[]=[];const client=new RemoteBookClient(server,async request=>{calls.push(request.url);return fail&&request.url.endsWith('retry.txt')?{status:404,text:''}:ok;});
  const batch=new RemoteBookBatch(server,['Same.txt','retry.txt'].map(entry),client);await batch.run('pending',()=>{});const first=batch.snapshot()[0];
  fail=false;await batch.run('failed',()=>{});await batch.run('failed',()=>{});await batch.run('pending',()=>{});await batch.run('cancelled',()=>{});
  expect(calls).toEqual([server.url+'Same.txt',server.url+'retry.txt',server.url+'retry.txt']);expect(batch.snapshot()[0]).toEqual(first);expect(await storage.all('books')).toHaveLength(2);
});
it('cancels an in-flight request, stops scheduling, retains committed copies and can continue only cancelled items',async()=>{
  let finish!:(response:DavResponse)=>void,slow!:DavRequest;let delay=true;const calls:string[]=[];
  const client=new RemoteBookClient(server,async request=>{calls.push(request.url);if(delay&&request.url.endsWith('slow.txt')){slow=request;return await new Promise(resolve=>{finish=resolve;});}return ok;});
  const batch=new RemoteBookBatch(server,['first.txt','slow.txt','last.txt'].map(entry),client);
  const work=batch.run('pending',()=>{});await vi.waitFor(()=>expect(slow).toBeDefined());const saved=batch.snapshot()[0];batch.cancel();expect(slow.signal?.aborted).toBe(true);expect(batch.cancelling).toBe(true);
  finish(ok);await work;expect(batch.snapshot().map(i=>i.status)).toEqual(['success','cancelled','cancelled']);expect(await storage.all('books')).toHaveLength(1);expect(calls).toHaveLength(2);
  delay=false;await batch.run('cancelled',()=>{});expect(batch.snapshot()[0]).toEqual(saved);expect(await storage.all('books')).toHaveLength(3);expect(calls).toEqual(['first.txt','slow.txt','slow.txt','last.txt'].map(name=>server.url+name));
});
it('cancellation immediately after a successful transaction still reports that saved copy as successful',async()=>{
  const batch=new RemoteBookBatch(server,['one.txt','two.txt'].map(entry),new RemoteBookClient(server,async()=>ok));
  await batch.run('pending',items=>{if(items[0].status==='success')batch.cancel();});
  expect(batch.snapshot().map(item=>item.status)).toEqual(['success','cancelled']);expect(await storage.all('books')).toHaveLength(1);
});
it('cancellation before parsing or saving writes no partial copy',async()=>{
  for(const stage of ['parsing','saving']){
    const batch=new RemoteBookBatch(server,[entry(stage+'.txt')],new RemoteBookClient(server,async()=>ok));
    await batch.run('pending',items=>{if(items[0].status===stage)batch.cancel();});expect(batch.snapshot()[0].status).toBe('cancelled');
  }
  expect(await storage.all('books')).toEqual([]);
});
it('rejects duplicate URLs, folders, unsupported extensions and out-of-root entries before any request',()=>{
  for(const entries of [[],[entry('Same.txt'),entry('Same.txt')],[{...entry('folder'),directory:true}],[entry('archive.zip')],[{...entry('same.txt'),url:'https://other.test/same.txt'}]])expect(()=>new RemoteBookBatch(server,entries)).toThrow();
});
it('captures server and entry values and gives observers independent snapshots',async()=>{
  const mutableServer={...server},mutable=entry('captured.txt');const client=new RemoteBookClient({...mutableServer},async()=>ok);const batch=new RemoteBookBatch(mutableServer,[mutable],client);
  mutableServer.name='Changed';mutable.name='Changed';mutable.url='https://other.test/wrong.txt';const exposed=batch.snapshot();exposed[0].entry.name='Tampered';exposed[0].status='success';
  expect(batch.server.name).toBe('Public server');expect(batch.snapshot()[0]).toMatchObject({entry:{name:'captured.txt',url:server.url+'captured.txt'},status:'pending'});
  await batch.run('pending',()=>{});expect((await storage.all<any>('books'))[0].name).toBe('captured');
});
it('ignores a concurrent second start until the first import has settled',async()=>{
  let finish!:(response:DavResponse)=>void;const transport=vi.fn(()=>new Promise<DavResponse>(resolve=>{finish=resolve;}));const batch=new RemoteBookBatch(server,[entry('one.txt')],new RemoteBookClient(server,transport));
  const first=batch.run('pending',()=>{});await vi.waitFor(()=>expect(transport).toHaveBeenCalledOnce());await batch.run('pending',()=>{});finish(ok);await first;expect(transport).toHaveBeenCalledOnce();expect(await storage.all('books')).toHaveLength(1);
});
it('reports a storage failure for that item and continues without treating a saved copy as failed',async()=>{
  const original=storage.addBookCopy;const spy=vi.spyOn(storage,'addBookCopy').mockRejectedValueOnce(new Error('Public quota fixture')).mockImplementation(original);
  const batch=new RemoteBookBatch(server,['failed.txt','saved.txt'].map(entry),new RemoteBookClient(server,async()=>ok));await batch.run('pending',()=>{});
  expect(batch.snapshot().map(i=>i.status)).toEqual(['failed','success']);expect(batch.snapshot()[0].error).toContain('quota');expect(await storage.all('books')).toHaveLength(1);expect(spy).toHaveBeenCalledTimes(2);
});
it('preserves all existing data and restores multiple same-name copies in a complete own ZIP',async()=>{
  const original={...newBook('Same','txt',[{title:'Saved',content:'Protected original'}]),id:'protected',offset:.625,bookmarks:[{chapter:0,offset:.2,title:'Protected',created:1}],localFileName:'Same.txt'};
  await storage.put('books',original.id,original);await storage.put('records','kept',{id:'kept',bookId:original.id,bookName:'Same',chapter:'Saved',started:1,seconds:17.25});const before=await backup();
  const batch=new RemoteBookBatch(server,['Same.txt','folder/Same.txt'].map(entry),new RemoteBookClient(server,async()=>ok));await batch.run('pending',()=>{});const after=await backup();expect(after.books).toHaveLength(3);expect(after.books.find((b:any)=>b.id==='protected')).toEqual(original);expect(after.records).toEqual(before.records);expect(after.managerPreferences).toEqual(before.managerPreferences);
  const zip=await readBackupArchive(await createBackupArchive(defaultContent));await storage.remove('books',batch.snapshot()[0].bookId!);await storage.restore(JSON.stringify(zip));expect(await backup()).toEqual(after);expect(JSON.stringify(zip)).not.toContain('downloading');
});
