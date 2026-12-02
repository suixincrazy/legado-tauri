import 'fake-indexeddb/auto';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import {strToU8,zipSync} from 'fflate';
import {newBook} from './model';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';
import {remoteBookRoot,remoteBookUrl,validateRemoteBooksConfig,type RemoteBookServer} from './remote-books-model';
import {RemoteBookClient,parseRemoteBookList,visibleRemoteBooks,remoteBookSupported,remoteBookTarget,type RemoteBookEntry} from './remote-books';
import {parseDavList} from './webdav';
import type {DavRequest,DavResponse} from './backup-transport';

const server:RemoteBookServer={id:'a',name:'Public library',url:'https://books.test/library/',username:'读者',password:'公开密码'};
const root=server.url;
const document=(body:string)=>`<d:multistatus xmlns:d="DAV:">${body}</d:multistatus>`;
const response=(href:string,props='',status='200 OK')=>`<d:response><d:href>${href}</d:href><d:propstat><d:prop><d:resourcetype/>${props}</d:prop><d:status>HTTP/1.1 ${status}</d:status></d:propstat></d:response>`;
const entry=(name='Public.txt'):RemoteBookEntry=>({name,url:root+encodeURIComponent(name),directory:false,size:20,modified:0});
const bookBytes=strToU8('第一章 开始\n这是公开测试文字。');
beforeEach(async()=>{await storage.all('books');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();});
afterEach(()=>vi.unstubAllGlobals());

it('reads DAV namespaces, split successful properties, encoded names and only immediate children once',()=>{
  const xml=document(response(root)+response('中文%20空格%25/', '<d:getlastmodified>Tue, 01 Dec 2026 00:00:00 GMT</d:getlastmodified>').replace('<d:resourcetype/>','<d:resourcetype><d:collection/></d:resourcetype>')+
    response('A%20B.txt','<d:getcontentlength>12</d:getcontentlength>')+response('A B.txt')+response('unknown.epub')+response('bad.txt','','404 Not Found')+
    response('deep/nested.txt')+response('../outside.txt')+response('/library-other/fake.txt')+response('https://other.test/library/evil.txt')+
    '<d:response><d:href>split.txt</d:href><d:propstat><d:prop><d:getcontentlength>666</d:getcontentlength></d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat><d:propstat><d:prop><d:resourcetype/></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat><d:propstat><d:prop><d:getcontentlength>42</d:getcontentlength></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>');
  expect(parseRemoteBookList(xml,root)).toEqual([
    {name:'中文 空格%',url:root+'%E4%B8%AD%E6%96%87%20%E7%A9%BA%E6%A0%BC%25/',directory:true,size:null,modified:1796083200000},
    {...entry('A B.txt'),size:12},{...entry('unknown.epub'),size:null},{...entry('split.txt'),size:42}
  ]);
  const unprefixed='<multistatus xmlns="DAV:"><response><href>one.txt</href><propstat><prop><resourcetype/></prop><status>HTTP/2 200 OK</status></propstat></response></multistatus>';
  expect(parseRemoteBookList(unprefixed,root)[0].name).toBe('one.txt');
});
it('rejects malformed XML and non-DAV documents without changing backup-only list behavior',()=>{
  for(const xml of ['<html/>','<multistatus/>','<d:multistatus xmlns:d="DAV:"><broken>'])expect(()=>parseRemoteBookList(xml,root)).toThrow('有效');
  const xml=document(response('Public.txt')+response('backup-public.zip'));
  expect(parseRemoteBookList(xml,root)).toHaveLength(2);expect(parseDavList(xml,root).map(item=>item.name)).toEqual(['backup-public.zip']);
});
it.each(['https://other.test/library/a.txt','/elsewhere.txt','../outside.txt','/library-other/a.txt','//other.test/library/a.txt','https://u:p@books.test/library/a.txt','a.txt?download=1','a.txt#hash','a%2fb.txt','a%5cb.txt','%252e%252e/a.txt','a%00.txt','bad%.txt'])('rejects unsafe remote href %s',href=>{
  expect(()=>remoteBookUrl(root,href)).toThrow();expect(parseRemoteBookList(document(response(href)),root)).toEqual([]);
});
it('normalizes valid unicode and percent roots and keeps navigation within the selected root',()=>{
  const url=remoteBookRoot(' https://books.test/中文 空格%25 ');expect(url).toBe('https://books.test/%E4%B8%AD%E6%96%87%20%E7%A9%BA%E6%A0%BC%25/');
  expect(remoteBookUrl(root,'../Book.txt',root+'folder/')).toBe(root+'Book.txt');
  for(const value of ['file:///books','https://u:p@books.test/','https://books.test/?x=1','https://books.test/#x'])expect(()=>remoteBookRoot(value)).toThrow();
});
it('filters literal names and groups folders ahead of deterministic name or date sorting',()=>{
  const rows=[{...entry('a2.txt'),modified:10},{...entry('A10.txt'),modified:30},{...entry('Folder'),directory:true,modified:1},{...entry('literal[.txt'),modified:20}];
  expect(visibleRemoteBooks(rows,' a ','newest').map(item=>item.name)).toEqual(['A10.txt','literal[.txt','a2.txt']);
  expect(visibleRemoteBooks(rows,'[','name').map(item=>item.name)).toEqual(['literal[.txt']);
  expect(visibleRemoteBooks(rows,'','oldest').map(item=>item.name)).toEqual(['Folder','a2.txt','literal[.txt','A10.txt']);expect(rows[0].name).toBe('a2.txt');
});
it('only sends PROPFIND and GET with UTF-8 auth and uses the actual path filename',async()=>{
  const requests:DavRequest[]=[];const client=new RemoteBookClient(server,async request=>{requests.push(request);return request.method==='PROPFIND'?{status:207,text:document(response('Public.txt'))}:{status:200,text:'',bytes:bookBytes};});
  const list=await client.list();const book=await client.book({...list[0],name:'fake.zip'},[]);
  expect(book).toMatchObject({name:'Public',kind:'txt',localFileName:'Public.txt',chapter:0,offset:0});
  expect(requests.map(request=>request.method)).toEqual(['PROPFIND','GET']);expect(requests[0].headers.Depth).toBe('1');
  expect(new TextDecoder().decode(Uint8Array.from(atob(requests[0].headers.Authorization.slice(6)),c=>c.charCodeAt(0)))).toBe('读者:公开密码');
  expect(await storage.all('books')).toEqual([]);
});
it('imports text EPUB with the common importer and rejects ordinary archives or ZIP disguised as TXT',async()=>{
  const epub=zipSync({'META-INF/container.xml':strToU8('<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),'book.opf':strToU8('<package><metadata><title>Public EPUB</title></metadata><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>'),'a.xhtml':strToU8('<h1>Public chapter</h1><p>Readable public text</p>')});
  const transport=vi.fn(async()=>({status:200,text:'',bytes:epub}));const client=new RemoteBookClient(server,transport);
  const book=await client.book(entry('Public.epub'),[]);expect(book.kind).toBe('epub');expect(book.chapters[0].content).toContain('Readable public text');
  await expect(client.book(entry('archive.zip'),[])).rejects.toThrow('仅支持');expect(transport).toHaveBeenCalledTimes(1);
  await expect(client.book(entry('fake.txt'),[])).rejects.toThrow('压缩包');
  transport.mockResolvedValue({status:200,text:'',bytes:zipSync({'readme.txt':bookBytes})});await expect(client.book(entry('fake.epub'),[])).rejects.toThrow('EPUB');
});
it.each([401,403,404,302,500])('reports HTTP %s and never imports a partial result',async status=>{
  const client=new RemoteBookClient(server,async()=>({status,text:''}));await expect(client.list()).rejects.toThrow();await expect(client.book(entry(),[])).rejects.toThrow();expect(await storage.all('books')).toEqual([]);
});
it('rejects empty and oversized files and checks bounds before sending credentials',async()=>{
  const transport=vi.fn(async()=>({status:200,text:'',bytes:new Uint8Array()}));const client=new RemoteBookClient(server,transport);
  await expect(client.book(entry(),[])).rejects.toThrow('为空');
  await expect(client.book({...entry(),size:50*1024*1024+1},[])).rejects.toThrow('50 MB');
  await expect(client.book({...entry(),url:'https://other.test/secret.txt'},[])).rejects.toThrow('根目录');expect(transport).toHaveBeenCalledTimes(1);
  transport.mockResolvedValue({status:200,text:'',bytes:new Uint8Array(50*1024*1024+1)});await expect(client.book({...entry(),size:null},[])).rejects.toThrow('50 MB');
});
it('discards late transport and importer results after cancellation',async()=>{
  let finish!:(value:DavResponse)=>void;const client=new RemoteBookClient(server,()=>new Promise(resolve=>{finish=resolve;}));const controller=new AbortController();
  const pending=client.book(entry(),[],controller.signal);controller.abort();finish({status:200,text:'',bytes:bookBytes});await expect(pending).rejects.toMatchObject({name:'AbortError'});
  const stopped=new AbortController();stopped.abort();await expect(client.list(root,stopped.signal)).rejects.toMatchObject({name:'AbortError'});
});
it('downloads ZIP through an isolated bounded operation using the immutable server and actual URL name',async()=>{
  const config={...server},bytes=zipSync({'Public.txt':bookBytes}),transport=vi.fn(async(request:DavRequest)=>{request.onProgress?.({received:bytes.length,total:bytes.length});return{status:200,text:'',bytes};}),progress=vi.fn();
  const client=new RemoteBookClient(config,transport);config.username='Changed';config.password='Changed';
  expect(await client.zip({...entry('Archive %.zip'),name:'Misleading.txt'},undefined,progress)).toEqual({name:'Archive %.zip',bytes});
  const request=transport.mock.calls[0][0];expect(request.maxBytes).toBe(50*1024*1024);expect(request.method).toBe('GET');expect(progress).toHaveBeenCalledOnce();
  expect(new TextDecoder().decode(Uint8Array.from(atob(request.headers.Authorization.slice(6)),c=>c.charCodeAt(0)))).toBe('读者:公开密码');
  expect(remoteBookSupported('Archive.zip')).toBe(false);expect(()=>remoteBookTarget(root,root,'Archive.zip')).toThrow();await expect(client.book(entry('Archive.zip'),[])).rejects.toThrow('仅支持');
  expect(transport).toHaveBeenCalledOnce();expect(await storage.all('books')).toEqual([]);
});
it('rejects unsafe ZIP requests before credentials and checks HTTP and actual size without writes',async()=>{
  const transport=vi.fn(async()=>({status:200,text:'',bytes:new Uint8Array()})),client=new RemoteBookClient(server,transport);
  for(const row of [{...entry('A.zip'),directory:true},entry('fake.txt'),{...entry('A.zip'),size:50*1024*1024+1},{...entry('A.zip'),url:'https://other.test/A.zip'}])await expect(client.zip(row)).rejects.toThrow();
  expect(transport).not.toHaveBeenCalled();await expect(client.zip(entry('A.zip'))).rejects.toThrow('不能为空');
  transport.mockResolvedValue({status:200,text:'',bytes:new Uint8Array(50*1024*1024+1)});await expect(client.zip(entry('A.zip'))).rejects.toThrow('50 MB');
  for(const status of [206,302,401,403,404,500]){transport.mockResolvedValue({status,text:'',bytes:bookBytes});await expect(client.zip(entry('A.zip'))).rejects.toThrow();}
  expect(await storage.all('books')).toEqual([]);
});
it('discards ZIP bytes after cancellation even when the transport ignores abort',async()=>{
  let finish!:(value:DavResponse)=>void;const controller=new AbortController(),client=new RemoteBookClient(server,()=>new Promise(resolve=>{finish=resolve;}));
  const pending=client.zip(entry('A.zip'),controller.signal);controller.abort();finish({status:200,text:'',bytes:bookBytes});await expect(pending).rejects.toMatchObject({name:'AbortError'});
});
it('adds an independent copy without touching existing progress, records or detached bookmarks, and rejects ID collisions',async()=>{
  const existing={...newBook('Public','txt',[{title:'One',content:'Original body'}]),offset:.65,note:'Protected',bookmarks:[{chapter:0,offset:.3,title:'Saved mark',created:1}]};
  await storage.put('books',existing.id,existing);await storage.put('records','record',{id:'record',bookId:existing.id,bookName:existing.name,chapter:'One',started:1,seconds:12.5});
  const before=JSON.parse(await storage.backup());const book=await new RemoteBookClient(server,async()=>({status:200,text:'',bytes:bookBytes})).book(entry(),[]);
  await storage.addBookCopy(book,new AbortController().signal);const after=JSON.parse(await storage.backup());
  expect(after.books.find((b:any)=>b.id===existing.id)).toEqual(existing);expect(after.books).toHaveLength(2);expect(after.records).toEqual(before.records);expect(after.managerPreferences).toEqual(before.managerPreferences);
  await expect(storage.addBookCopy({...book,name:'Overwrite'},new AbortController().signal)).rejects.toThrow();expect((await storage.all<any>('books')).find(b=>b.id===book.id)).toEqual(book);
  const cancelled=new AbortController();cancelled.abort();await expect(storage.addBookCopy({...book,id:'cancelled'},cancelled.signal)).rejects.toMatchObject({name:'AbortError'});expect(await storage.all('books')).toHaveLength(2);
});
it('round-trips separate servers and selection in own backup, excludes them with settings and rolls back malformed configuration',async()=>{
  const config={servers:[server,{...server,id:'b',name:'Other',url:'https://other.test/public/',username:'',password:''}],selectedId:'b'};
  await storage.put('settings','remoteBooks',config);await storage.put('settings','backupConfig',{url:'https://backups.test/',username:'backup',password:'test',directory:'snapshots'});
  const before=JSON.parse(await storage.backup());const archive=await readBackupArchive(await createBackupArchive(defaultContent));expect(archive.managerPreferences.remoteBooks).toEqual(config);
  await storage.put('settings','remoteBooks',{servers:[],selectedId:''});await storage.restore(JSON.stringify(archive));expect(await storage.preference('remoteBooks',null)).toEqual(config);expect(await storage.preference('backupConfig',null)).toEqual(before.managerPreferences.backupConfig);
  const excluded=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));expect(excluded.managerPreferences.remoteBooks).toBeUndefined();
  const baseline=JSON.parse(await storage.backup());
  for(const invalid of [{servers:[server,server],selectedId:'a'},{servers:[server],selectedId:'missing'},{servers:[{...server,url:'file:///x'}],selectedId:'a'},{servers:[{...server,password:null}],selectedId:'a'}]){
    expect(()=>validateRemoteBooksConfig(invalid)).toThrow();await expect(storage.restore(JSON.stringify({...baseline,books:[],managerPreferences:{...baseline.managerPreferences,remoteBooks:invalid}}))).rejects.toThrow();
    const current=JSON.parse(await storage.backup());expect({...current,created:baseline.created}).toEqual(baseline);
  }
});
