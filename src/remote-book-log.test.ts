import 'fake-indexeddb/auto';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import * as storage from './storage';
import {newBook} from './model';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import {RemoteBookClient,RemoteBookHttpError,type RemoteBookEntry} from './remote-books';
import {RemoteBookBatch} from './remote-book-batch';
import {RemoteBookUpload,RemoteBookDelete} from './remote-book-write';
import {importLocalBook} from './local-books';
import {recordRemoteBookEvent,remoteBookLog,clearRemoteBookLog,remoteBookLogText,remoteLogError,remoteLogLabel,remoteLogTarget,subscribeRemoteBookLog,remoteBookLogIssue} from './remote-book-log';

const server={id:'public',name:'Public library',url:'https://books.test/library/',username:'account-fixture',password:'Secret-秘密'};
const entry:RemoteBookEntry={url:server.url+'Public.txt',name:'Public.txt',size:null,modified:0,directory:false};
const bytes=new TextEncoder().encode('Public body that must never enter logs');
const stat={status:207,text:'<multistatus xmlns="DAV:"><response><href>/library/Public.txt</href><propstat><prop><resourcetype/><getetag>"one"</getetag></prop><status>HTTP/1.1 200 OK</status></propstat></response></multistatus>'};
beforeEach(async()=>{await remoteBookLog();const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();await clearRemoteBookLog();await storage.put('settings','txtTocRules',[]);});
afterEach(async()=>{await remoteBookLog();vi.restoreAllMocks();});
it('serializes simultaneous events, persists the newest 200 and keeps distinct ids',async()=>{
  await Promise.all(Array.from({length:207},(_,i)=>recordRemoteBookEvent('directory','success',server,String(i),'读取目录')));
  const rows=await remoteBookLog();expect(rows).toHaveLength(200);expect(rows[0].target).toBe('206');expect(rows[199].target).toBe('7');expect(new Set(rows.map(row=>row.id)).size).toBe(200);
  const db=await openDB('legado-reader');expect(await db.get('settings','remoteBookLog')).toEqual(rows);db.close();
});
it('redacts credentials, encoded credentials, authorization, URLs and control characters in labels',async()=>{
  await recordRemoteBookEvent('import','error',{...server,name:'Public '+server.username},`x\n${server.password} ${encodeURIComponent(server.password)} https://user:pass@example.test/private?token=fixture#key`,'Bearer PublicBearer token=PrivateToken',new Error('parser leaked-body-secret'));
  const text=remoteBookLogText(await remoteBookLog());for(const value of [server.username,server.password,encodeURIComponent(server.password),'example.test','PublicBearer','PrivateToken','leaked-body-secret'])expect(text).not.toContain(value);
  expect(remoteLogLabel('A\nB')).toBe('A B');expect(remoteLogTarget('https://user:secret@example.test/a/%E4%B8%AD.txt?token=xx')).toBe('中.txt');
});
it('classifies errors without saving arbitrary parser, script, response or stack text',()=>{
  expect(remoteLogError(new RemoteBookHttpError(401))).toContain('HTTP 401');expect(remoteLogError(new RemoteBookHttpError(503))).toContain('HTTP 503');expect(remoteLogError(new RemoteBookHttpError(503).message)).toContain('HTTP 503');
  expect(remoteLogError(new SyntaxError('private body'))).toContain('格式');expect(remoteLogError(new Error('无法解析 EPUB：private body'))).not.toContain('private body');expect(remoteLogError(new Error('unknown text'))).not.toContain('unknown text');
  expect(remoteLogError(new Error('文件超过 50 MB'))).toContain('限制');expect(remoteLogError(new Error('Failed to fetch https://private.test/secret'))).toContain('连接失败');
});
it('notifies subscribers only after persistence and serializes clear between pending writes',async()=>{
  const events:number[]=[],stop=subscribeRemoteBookLog(()=>events.push(1));
  const first=recordRemoteBookEvent('directory','success'),clear=clearRemoteBookLog(),last=recordRemoteBookEvent('import','success');await Promise.all([first,clear,last]);
  expect((await remoteBookLog()).map(row=>row.operation)).toEqual(['import']);expect(events).toHaveLength(3);stop();await clearRemoteBookLog();expect(events).toHaveLength(3);
});
it('contains log write failures, exposes them to the log page and recovers on a later write',async()=>{
  const put=vi.spyOn(storage,'put').mockRejectedValueOnce(new DOMException('Full','QuotaExceededError'));
  expect(await recordRemoteBookEvent('directory','success')).toBe(false);expect(remoteBookLogIssue()).toContain('未能保存');
  expect(await recordRemoteBookEvent('directory','success')).toBe(true);expect(remoteBookLogIssue()).toBe('');expect(await remoteBookLog()).toHaveLength(1);put.mockRestore();
});
it('reports clear failures and keeps existing logs instead of claiming success',async()=>{
  await recordRemoteBookEvent('import','success');const remove=vi.spyOn(storage,'remove').mockRejectedValueOnce(new Error('public storage failure'));
  await expect(clearRemoteBookLog()).rejects.toThrow('storage failure');expect(await remoteBookLog()).toHaveLength(1);remove.mockRestore();await clearRemoteBookLog();expect(await remoteBookLog()).toEqual([]);
});
it('keeps local help and logs out of JSON and ZIP backups and ignores incoming copies on restore',async()=>{
  const book=newBook('Kept','txt',[{title:'One',content:'Protected body'}]);book.offset=.45;await storage.put('books',book.id,book);await storage.put('settings','remoteBookHelpSeen',true);await recordRemoteBookEvent('directory','success',server,'library','读取 1 项');
  const rows=await remoteBookLog(),before=await storage.backupData(),zip=await readBackupArchive(await createBackupArchive());
  for(const data of [before,zip]){expect(data.managerPreferences.remoteBookLog).toBeUndefined();expect(data.managerPreferences.remoteBookHelpSeen).toBeUndefined();}
  await storage.restoreData({...zip,managerPreferences:{...zip.managerPreferences,remoteBookLog:[{secret:'injected'}],remoteBookHelpSeen:false}});
  expect(await remoteBookLog()).toEqual(rows);expect(await storage.preference('remoteBookHelpSeen',false)).toBe(true);expect(await storage.all('books')).toEqual([book]);
  await clearRemoteBookLog();const after=await storage.backupData();expect({...after,created:before.created}).toEqual(before);
});
it('records each actual batch attempt including failures and retry without duplicating committed successes',async()=>{
  let fail=true;const client=new RemoteBookClient(server,async request=>{if(fail&&request.url.endsWith('Retry.txt'))throw new RemoteBookHttpError(503);return{status:200,text:'',bytes};});
  const batch=new RemoteBookBatch(server,[entry,{...entry,url:server.url+'Retry.txt',name:'Retry.txt'}],client);await batch.run('pending',()=>{});fail=false;await batch.run('failed',()=>{});
  const rows=await remoteBookLog();expect(rows.map(row=>[row.target,row.status])).toEqual([['Retry.txt','success'],['Retry.txt','error'],['Public.txt','success']]);expect(remoteBookLogText(rows)).not.toContain(new TextDecoder().decode(bytes));expect(await storage.all('books')).toHaveLength(2);
});
it('records cancelled batch entries and never saves a late response as success',async()=>{
  let started!:()=>void;const ready=new Promise<void>(resolve=>{started=resolve;});let finish!:(value:any)=>void;
  const client=new RemoteBookClient(server,async()=>{started();return new Promise(resolve=>{finish=resolve;});}),batch=new RemoteBookBatch(server,[entry],client);
  const run=batch.run('pending',()=>{});await ready;batch.cancel();finish({status:200,text:'',bytes});await run;expect((await remoteBookLog())[0].status).toBe('cancelled');expect(await storage.all('books')).toEqual([]);
});
it('logs upload checks, confirmed writes and deletion separately without original bytes',async()=>{
  const book=await importLocalBook(bytes,'Public.txt',[]);let exists=false;
  const client=new RemoteBookClient(server,async request=>request.method==='PROPFIND'?(exists?stat:{status:404,text:''}):request.method==='PUT'?(exists=true,{status:201,text:''}):(exists=false,{status:204,text:''}));
  const upload=new RemoteBookUpload(server,server.url,'Public.txt',book,client);await upload.prepare(()=>{});await upload.run(()=>{});
  const deletion=new RemoteBookDelete(server,[entry],client);await deletion.prepare(()=>{});await deletion.run(()=>{});
  const rows=await remoteBookLog();expect(rows.map(row=>[row.operation,row.status])).toEqual([['delete','success'],['deleteCheck','success'],['upload','success'],['uploadCheck','success']]);expect(remoteBookLogText(rows)).not.toContain(new TextDecoder().decode(bytes));
});
it('distinguishes an upload stop request from its successful remote readback',async()=>{
  const book=await importLocalBook(bytes,'Public.txt',[]);let written=false,started!:()=>void;const ready=new Promise<void>(resolve=>{started=resolve;});
  const client=new RemoteBookClient(server,async request=>{if(request.method==='PUT'){written=true;started();return new Promise((_,reject)=>request.signal!.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}));}if(request.method==='GET')return{status:200,text:'',bytes};return written?stat:{status:404,text:''};});
  const upload=new RemoteBookUpload(server,server.url,'Public.txt',book,client);await upload.prepare(()=>{});const run=upload.run(()=>{});await ready;upload.cancel();await run;
  expect((await remoteBookLog()).filter(row=>row.operation==='upload').map(row=>row.status)).toEqual(['success','cancelled']);
});
