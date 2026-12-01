import 'fake-indexeddb/auto';
import {beforeEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import {createHash} from 'node:crypto';
import {strToU8,zipSync} from 'fflate';
import {newBook} from './model';
import {importLocalBook,restoreLocalBook} from './local-books';
import {originalBookBytes} from './local-book-file';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';
import * as storage from './storage';
import {RemoteBookClient,remoteBookTarget,strongRemoteEtag,type RemoteBookEntry} from './remote-books';
import {RemoteBookUpload,RemoteBookDelete} from './remote-book-write';
import type {RemoteBookServer} from './remote-books-model';
import type {DavRequest,DavResponse} from './backup-transport';

const server:RemoteBookServer={id:'public',name:'Public',url:'https://books.test/library/',username:'reader',password:'example'};
const bytes=strToU8('\ufeff第一章 开始\r\n公开测试原文\r\n');
const row=(name:string):RemoteBookEntry=>({name,url:server.url+encodeURIComponent(name),directory:false,size:bytes.length,modified:0});
const stat=(url:string,etag:string|null='"one"',directory=false):DavResponse=>({status:207,text:`<multistatus xmlns="DAV:"><response><href>${url}</href><propstat><prop><resourcetype>${directory?'<collection/>':''}</resourcetype>${etag?`<getetag>${etag.replace(/&/g,'&amp;')}</getetag>`:''}<getcontentlength>${bytes.length}</getcontentlength></prop><status>HTTP/1.1 200 OK</status></propstat></response></multistatus>`});
const noop=()=>{};
beforeEach(async()=>{await storage.all('books');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();});

it('retains exact TXT bytes including BOM and CRLF, independently of edited reading text',async()=>{
  const book=await importLocalBook(bytes,'Public.txt',[]);expect(book.rawText).not.toContain('\r');
  expect(book.originalFile?.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
  const edited={...book,rawText:'Edited',chapters:[{title:'Edit',content:'Changed'}]};expect(Array.from(originalBookBytes(edited))).toEqual(Array.from(bytes));
  const restored=await restoreLocalBook({...book,offset:.625,bookmarks:[{chapter:0,offset:.2,title:'Keep',created:1}]},{name:'Restored.txt',bytes:strToU8('新原文')},[]);
  expect(new TextDecoder().decode(originalBookBytes(restored))).toBe('新原文');expect(restored.offset).toBe(.625);expect(restored.bookmarks[0].title).toBe('Keep');
});
it('retains real EPUB bytes and never constructs an EPUB from cached text',async()=>{
  const epub=zipSync({'META-INF/container.xml':strToU8('<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),'book.opf':strToU8('<package><metadata><title>Public EPUB</title></metadata><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>'),'a.xhtml':strToU8('<h1>Public chapter</h1><p>Public text</p>')});
  const book=await importLocalBook(epub,'Public.epub',[]);expect(originalBookBytes(book)).toEqual(epub);
  expect(()=>originalBookBytes(newBook('Old','epub',[{title:'One',content:'Cached'}]))).toThrow('原始文件');
  expect(()=>originalBookBytes(newBook('Online','online',[]))).toThrow('在线书籍');
});
it('round-trips original files in own ZIP and rejects corrupted originals before any restore mutation',async()=>{
  const book=await importLocalBook(bytes,'Public.txt',[]);await storage.put('books',book.id,book);
  const archive=await readBackupArchive(await createBackupArchive(defaultContent));await storage.restore(JSON.stringify(archive));
  const restored=(await storage.all<any>('books'))[0];expect(Array.from(originalBookBytes(restored))).toEqual(Array.from(bytes));
  const before=JSON.parse(await storage.backup());const broken=structuredClone(before);broken.books[0].originalFile.sha256='0'.repeat(64);broken.books[0].name='Corrupted';
  await expect(storage.restore(JSON.stringify(broken))).rejects.toThrow('校验');expect(await storage.all('books')).toEqual(before.books);
  const excluded=await readBackupArchive(await createBackupArchive({...defaultContent,bookshelf:false}));expect(excluded.books).toEqual([]);
});
it('rejects forged bytes and unsafe or type-changing upload paths before requests',async()=>{
  const book=await importLocalBook(bytes,'Public.txt',[]),transport=vi.fn(async()=>({status:201,text:''})),client=new RemoteBookClient(server,transport);
  for(const name of ['../outside.txt','a/b.txt','a\\b.txt','a%252f.txt','Public.epub']){
    expect(()=>new RemoteBookUpload(server,server.url,name,book,client)).toThrow();
  }
  expect(()=>new RemoteBookUpload(server,'https://other.test/','Public.txt',book,client)).toThrow('根目录');
  expect(()=>new RemoteBookUpload(server,server.url,'Public.txt',{...book,originalFile:{...book.originalFile!,base64:'A'.repeat(book.originalFile!.base64.length)}},client)).toThrow();
  expect(transport).not.toHaveBeenCalled();
  expect(remoteBookTarget(server.url,server.url+'%E4%B8%AD%E6%96%87%20%25/','同名 #.txt')).toBe(server.url+'%E4%B8%AD%E6%96%87%20%25/%E5%90%8C%E5%90%8D%20%23.txt');
});
it('creates only after confirmation and sends If-None-Match with the captured server, URL and bytes',async()=>{
  const source={...server};const transport=vi.fn(async(request:DavRequest)=>request.method==='PROPFIND'?{status:404,text:''}:{status:201,text:''});
  const client=new RemoteBookClient(source,transport),book=await importLocalBook(bytes,'Public.txt',[]),upload=new RemoteBookUpload(source,server.url,'新书.txt',book,client);
  source.url='https://elsewhere.test/';source.password='changed';await upload.prepare(noop);expect(upload.snapshot().status).toBe('ready');expect(transport.mock.calls.map(([r])=>r.method)).toEqual(['PROPFIND']);
  await upload.run(noop);expect(upload.snapshot().status).toBe('success');const sent=transport.mock.calls[1][0];expect(sent.url).toBe(server.url+encodeURIComponent('新书.txt'));expect(sent.headers['If-None-Match']).toBe('*');expect(Array.from(sent.body as Uint8Array)).toEqual(Array.from(bytes));expect(atob(sent.headers.Authorization.slice(6))).toBe('reader:example');
  await upload.run(noop);await upload.prepare(noop);expect(transport).toHaveBeenCalledTimes(2);
});
it.each([409,412])('requires a fresh overwrite confirmation after creation or overwrite conflict %s',async status=>{
  let exists=false,version='"v1"',fail=true;const sent:DavRequest[]=[];
  const client=new RemoteBookClient(server,async request=>{sent.push(request);if(request.method==='PROPFIND')return exists?stat(request.url,version):{status:404,text:''};if(fail){exists=true;return {status,text:''};}return {status:204,text:''};});
  const upload=new RemoteBookUpload(server,server.url,'Public.txt',await importLocalBook(bytes,'Public.txt',[]),client);
  await upload.prepare(noop);await upload.run(noop);expect(upload.snapshot().status).toBe('conflict');await upload.run(noop);expect(sent.filter(r=>r.method==='PUT')).toHaveLength(1);
  await upload.prepare(noop);expect(upload.snapshot().existing?.etag).toBe('"v1"');version='"v2"';await upload.run(noop);expect(sent.filter(r=>r.method==='PUT')[1].headers['If-Match']).toBe('"v1"');expect(upload.snapshot().status).toBe('conflict');
  fail=false;await upload.prepare(noop);await upload.run(noop);expect(sent.filter(r=>r.method==='PUT')[2].headers['If-Match']).toBe('"v2"');expect(upload.snapshot().status).toBe('success');
});
it.each([null,'W/"weak"','"line\nfeed"'])('rejects unsafe overwrite/delete when the server has no strong ETag %s',async etag=>{
  const transport=vi.fn(async(request:DavRequest)=>stat(request.url,etag));const client=new RemoteBookClient(server,transport),book=await importLocalBook(bytes,'Public.txt',[]);
  const upload=new RemoteBookUpload(server,server.url,'Public.txt',book,client);await upload.prepare(noop);await upload.run(noop);expect(upload.snapshot().status).toBe('failed');
  const deletion=new RemoteBookDelete(server,[row('Public.txt')],client);await deletion.prepare(noop);await deletion.run(noop);expect(deletion.snapshot()[0].status).toBe('failed');expect(transport.mock.calls.every(([r])=>r.method==='PROPFIND')).toBe(true);expect(strongRemoteEtag(etag)).toBeNull();
});
it('aborts an upload and reads back exact remote bytes when the server already completed it',async()=>{
  let started!:(request:DavRequest)=>void;const waiting=new Promise<DavRequest>(resolve=>{started=resolve;});let exists=false;
  const client=new RemoteBookClient(server,async request=>{
    if(request.method==='PROPFIND')return exists?stat(request.url):{status:404,text:''};
    if(request.method==='GET')return {status:200,text:'',bytes};
    exists=true;started(request);return new Promise<DavResponse>((_,reject)=>request.signal!.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError')),{once:true}));
  });
  const upload=new RemoteBookUpload(server,server.url,'Public.txt',await importLocalBook(bytes,'Public.txt',[]),client);await upload.prepare(noop);const pending=upload.run(noop),request=await waiting;upload.cancel();await pending;expect(request.signal?.aborted).toBe(true);expect(upload.snapshot()).toMatchObject({status:'success'});expect(upload.snapshot().detail).toContain('读取复核');
});
it('keeps ambiguous upload unknown and rechecks rather than duplicating a late completed write',async()=>{
  let mode='missing',puts=0,readFail=false;
  const client=new RemoteBookClient(server,async request=>{
    if(request.method==='PROPFIND'){if(readFail)throw new Error('Offline');return mode==='present'?stat(request.url):{status:404,text:''};}
    if(request.method==='GET')return {status:200,text:'',bytes};puts++;throw new Error('Connection lost');
  });
  const upload=new RemoteBookUpload(server,server.url,'Public.txt',await importLocalBook(bytes,'Public.txt',[]),client);await upload.prepare(noop);await upload.run(noop);expect(upload.snapshot().status).toBe('unknown');
  readFail=true;await upload.prepare(noop);expect(upload.snapshot().status).toBe('failed');readFail=false;mode='present';await upload.prepare(noop);expect(upload.snapshot().status).toBe('success');await upload.run(noop);expect(puts).toBe(1);
});
it('cancels target inspection without sending a write',async()=>{
  let resolve!:(response:DavResponse)=>void;const transport=vi.fn(()=>new Promise<DavResponse>(r=>{resolve=r;}));
  const upload=new RemoteBookUpload(server,server.url,'Public.txt',await importLocalBook(bytes,'Public.txt',[]),new RemoteBookClient(server,transport));const pending=upload.prepare(noop);upload.cancel();resolve({status:404,text:''});await pending;await upload.run(noop);expect(upload.snapshot().status).toBe('cancelled');expect(transport).toHaveBeenCalledTimes(1);
});
it('deletes only confirmed files, handles partial permissions and disappearance, and never changes local payload',async()=>{
  const book={...await importLocalBook(bytes,'Public.txt',[]),offset:.625,bookmarks:[{chapter:0,offset:.25,title:'Protected',created:1}]};await storage.put('books',book.id,book);await storage.put('records','keep',{id:'keep',bookId:book.id,bookName:book.name,started:1,chapter:'One',seconds:17.25});
  const before=JSON.parse(await storage.backup());const gone=new Set(['Missing.txt']),sent:DavRequest[]=[];let forbidden=true;
  const client=new RemoteBookClient(server,async request=>{sent.push(request);const name=decodeURIComponent(new URL(request.url).pathname.split('/').pop()!);if(request.method==='PROPFIND')return gone.has(name)?{status:404,text:''}:stat(request.url);
    if(name==='Forbidden.txt'&&forbidden)return {status:403,text:''};gone.add(name);return {status:name==='Vanish.txt'?404:204,text:''};});
  const deletion=new RemoteBookDelete(server,['Public.txt','Forbidden.txt','Missing.txt','Vanish.txt'].map(row),client);await deletion.run(noop);expect(sent).toHaveLength(0);await deletion.prepare(noop);expect(sent.every(r=>r.method==='PROPFIND')).toBe(true);
  await deletion.run(noop);expect(deletion.snapshot().map(item=>item.status)).toEqual(['success','failed','absent','absent']);expect(sent.filter(r=>r.method==='DELETE').every(r=>r.headers['If-Match']==='"one"')).toBe(true);
  forbidden=false;await deletion.prepare(noop);await deletion.run(noop);expect(sent.filter(r=>r.method==='DELETE').map(r=>r.url)).toEqual(['Public.txt','Forbidden.txt','Vanish.txt','Forbidden.txt'].map(name=>server.url+name));
  const after=JSON.parse(await storage.backup());expect({...after,created:before.created}).toEqual(before);
});
it('does not delete a changed file with a stale confirmation and only retries after another inspection',async()=>{
  let etag='"v1"';const sent:DavRequest[]=[];
  const client=new RemoteBookClient(server,async request=>{sent.push(request);if(request.method==='PROPFIND')return stat(request.url,etag);return {status:request.headers['If-Match']===etag?204:412,text:''};});
  const deletion=new RemoteBookDelete(server,[row('Public.txt')],client);await deletion.prepare(noop);etag='"v2"';await deletion.run(noop);expect(deletion.snapshot()[0].status).toBe('conflict');await deletion.run(noop);expect(sent.filter(r=>r.method==='DELETE')).toHaveLength(1);
  await deletion.prepare(noop);await deletion.run(noop);expect(deletion.snapshot()[0].status).toBe('success');expect(sent.at(-1)?.headers['If-Match']).toBe('"v2"');
});
it('cancels a delete in flight, verifies absence and stops later items without retrying completed ones',async()=>{
  let ready!:(r:DavRequest)=>void;const waiting=new Promise<DavRequest>(resolve=>{ready=resolve;}),gone=new Set<string>(),sent:DavRequest[]=[];let slow=true;
  const client=new RemoteBookClient(server,async request=>{
    sent.push(request);if(request.method==='PROPFIND')return gone.has(request.url)?{status:404,text:''}:stat(request.url);
    gone.add(request.url);if(!slow)return {status:204,text:''};ready(request);return new Promise<DavResponse>((_,reject)=>request.signal!.addEventListener('abort',()=>reject(new Error('Disconnected')),{once:true}));
  });
  const deletion=new RemoteBookDelete(server,[row('First.txt'),row('Next.txt')],client);await deletion.prepare(noop);const pending=deletion.run(noop),request=await waiting;deletion.cancel();await pending;expect(request.signal?.aborted).toBe(true);expect(deletion.snapshot().map(item=>item.status)).toEqual(['absent','cancelled']);
  slow=false;await deletion.prepare(noop);await deletion.run(noop);expect(deletion.snapshot().map(item=>item.status)).toEqual(['absent','success']);expect(sent.filter(r=>r.method==='DELETE').map(r=>r.url)).toEqual([server.url+'First.txt',server.url+'Next.txt']);
});
it('reports unknown after a delete timeout with the remote still present or unreadable',async()=>{
  let offline=false;
  const client=new RemoteBookClient(server,async request=>{if(request.method==='PROPFIND'){if(offline)throw new Error('Offline');return stat(request.url);}throw new DOMException('Timed out','TimeoutError');});
  const deletion=new RemoteBookDelete(server,[row('Public.txt')],client);await deletion.prepare(noop);await deletion.run(noop);expect(deletion.snapshot()[0].status).toBe('unknown');
  await deletion.prepare(noop);offline=true;await deletion.run(noop);expect(deletion.snapshot()[0].status).toBe('unknown');expect(deletion.snapshot()[0].detail).toContain('无法复核');
});
it('rejects directory, duplicate and off-root deletion before network access and handles a DAV item 404',async()=>{
  const transport=vi.fn(async(request:DavRequest)=>({status:207,text:`<multistatus xmlns="DAV:"><response><href>${request.url}</href><status>HTTP/1.1 404 Not Found</status></response></multistatus>`}));const client=new RemoteBookClient(server,transport);
  for(const entries of [[{...row('Folder'),directory:true}],[row('Public.txt'),row('Public.txt')],[{...row('Public.txt'),url:'https://other.test/secret.txt'}]])expect(()=>new RemoteBookDelete(server,entries,client)).toThrow();expect(transport).not.toHaveBeenCalled();
  const deletion=new RemoteBookDelete(server,[row('Public.txt')],client);await deletion.prepare(noop);expect(deletion.snapshot()[0].status).toBe('absent');await deletion.run(noop);expect(transport).toHaveBeenCalledTimes(1);
});
