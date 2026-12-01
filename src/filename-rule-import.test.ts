import 'fake-indexeddb/auto';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import {strToU8,zipSync} from 'fflate';
import {importLocalBook,restoreLocalBook} from './local-books';
import {FILENAME_RULE_KEY} from './filename-rule';
import {LocalFolderBatch} from './local-folder-batch';
import type {LocalFolder,LocalFolderEntry} from './local-folder';
import {RemoteBookClient,type RemoteBookEntry} from './remote-books';
import {RemoteBookBatch} from './remote-book-batch';
import {originalBookBytes} from './local-book-file';
import {newBook} from './model';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';

const bytes=strToU8('\uFEFFPublic original\r\nBody.');
const script='var name=src.split(" - ")[0];var author=src.split(" - ")[1]||"";';
const file=(path:string):LocalFolderEntry=>({name:path.split('/').pop()!,path:path.split('/'),directory:false,size:bytes.length,modified:123});
const folder=(read:LocalFolder['read']):LocalFolder=>({name:'Public folder',note:'Public fixture',read,list:async()=>[],close:async()=>{}});
const server={id:'public',name:'Public',url:'https://books.test/public/',username:'',password:''};
const remote=(name:string):RemoteBookEntry=>({name,url:server.url+encodeURIComponent(name),directory:false,size:bytes.length,modified:0});
const epub=(metadata:string)=>zipSync({'META-INF/container.xml':strToU8('<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),'book.opf':strToU8(`<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata>${metadata}</metadata><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>`),'a.xhtml':strToU8('<h1>Chapter</h1><p>Public EPUB content.</p>')});
const snapshot=async()=>{const result=JSON.parse(await storage.backup());delete result.created;return result;};
beforeEach(async()=>{await storage.all('books');const db=await openDB('legado-reader');for(const key of db.objectStoreNames)await db.clear(key);db.close();await storage.put('settings','txtTocRules',[]);});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

it('applies naming without changing original bytes, file name, raw text or existing book metadata',async()=>{
  const book=await importLocalBook(bytes,'Public - Writer.txt',[],undefined,{filenameRule:script});expect(book).toMatchObject({name:'Public',author:'Writer',localFileName:'Public - Writer.txt',rawText:'Public original\nBody.'});expect(Array.from(originalBookBytes(book))).toEqual(Array.from(bytes));
  const missing={...book,name:'Protected title',author:'Protected author',chapters:[],offset:.625,bookmarks:[{chapter:0,offset:.25,title:'Protected',created:1}]};const restored=await restoreLocalBook(missing,{name:'Other - Name.txt',bytes},[]);expect(restored).toMatchObject({name:missing.name,author:missing.author,offset:.625,bookmarks:missing.bookmarks});
});
it.each([
  ['<dc:title>Inside title</dc:title><dc:creator>Inside writer</dc:creator>','Inside title','Inside writer'],
  ['<dc:title>Inside title</dc:title>','Inside title','Writer'],
  ['<dc:creator>Inside writer</dc:creator>','Public','Inside writer'],
  ['<dc:title>  </dc:title>','Public','Writer'],
])('keeps each EPUB metadata field ahead of filename rules',async(metadata,name,author)=>{
  const source=epub(metadata),book=await importLocalBook(source,'Public - Writer.epub',[],undefined,{filenameRule:script});expect(book).toMatchObject({name,author,localFileName:'Public - Writer.epub'});expect(Array.from(originalBookBytes(book))).toEqual(Array.from(source));
});
it('imports fallback titles with a visible warning when a saved script throws',async()=>{
  const warnings:string[]=[];const book=await importLocalBook(bytes,'《Public》作者：Writer.txt',[],undefined,{filenameRule:'throw 1',onWarning:warning=>warnings.push(warning)});expect(book).toMatchObject({name:'Public',author:'Writer'});expect(warnings).toEqual([expect.stringContaining('默认解析')]);expect(Array.from(originalBookBytes(book))).toEqual(Array.from(bytes));
});
it('captures one rule per directory run and retries failures without changing successful copies',async()=>{
  await storage.put('settings',FILENAME_RULE_KEY,script);let fail=true;const batch=new LocalFolderBatch(folder(async entry=>{await storage.put('settings',FILENAME_RULE_KEY,'var name="Changed";var author="Later";');if(entry.name.startsWith('Second')&&fail)throw new Error('Public read failure');return bytes;}),[file('A/First - Writer.txt'),file('B/Second - Writer.txt'),file('C/Third - Writer.txt')]);
  await batch.run('pending',()=>{});expect(batch.snapshot().map(item=>item.bookName)).toEqual(['First',undefined,'Third']);const before=batch.snapshot().filter(item=>item.status==='success');fail=false;await batch.run('failed',()=>{});expect(batch.snapshot().filter(item=>before.some(old=>old.bookId===item.bookId))).toEqual(before);expect(batch.snapshot()[1].bookName).toBe('Changed');expect(await storage.all('books')).toHaveLength(3);
  for(const book of await storage.all<any>('books')){expect(Array.from(originalBookBytes(book))).toEqual(Array.from(bytes));expect(book.localOrigin.directory).toBe('Public folder');}
});
it('passes the same rule through direct remote and remote batch imports and only requests GET',async()=>{
  const requests:string[]=[];const client=new RemoteBookClient(server,async request=>{requests.push(request.method);return {status:200,text:'',bytes};});
  const one=await client.book(remote('Public - Writer.txt'),[],undefined,undefined,{filenameRule:script});expect(one).toMatchObject({name:'Public',author:'Writer'});
  await storage.put('settings',FILENAME_RULE_KEY,script);const batch=new RemoteBookBatch(server,[remote('Remote - Author.txt')],client);await batch.run('pending',()=>{});expect(batch.snapshot()[0].bookName).toBe('Remote');expect((await storage.all<any>('books'))[0].author).toBe('Author');expect(requests).toEqual(['GET','GET']);
});
it('keeps protected data and rules through its own ZIP and rejects malformed rules before any restore write',async()=>{
  const kept={...newBook('Protected','txt',[{title:'Saved',content:'Kept'}]),offset:.625,bookmarks:[{chapter:0,offset:.25,title:'Mark',created:1}]};await storage.put('books',kept.id,kept);await storage.put('records','record',{id:'record',bookId:kept.id,bookName:kept.name,chapter:'Saved',started:1,seconds:17.25});await storage.put('settings',FILENAME_RULE_KEY,script);
  const imported=await importLocalBook(bytes,'Public - Writer.txt',[],undefined,{filenameRule:script});await storage.addBookCopy(imported,new AbortController().signal);const before=await snapshot(),archive=await readBackupArchive(await createBackupArchive(defaultContent));await storage.put('settings',FILENAME_RULE_KEY,'');await storage.remove('books',imported.id);await storage.restore(JSON.stringify(archive));expect(await snapshot()).toEqual(before);expect((await storage.all('books')).find(book=>(book as any).id===kept.id)).toEqual(kept);
  archive.managerPreferences[FILENAME_RULE_KEY]={bad:true};archive.books[0].name='Should not persist';await expect(storage.restore(JSON.stringify(archive))).rejects.toThrow('文件名规则');expect(await snapshot()).toEqual(before);
});
it('cancels during script execution without saving a late file',async()=>{
  let worker:BlockedWorker;
  class BlockedWorker {onmessage:(event:any)=>void=()=>{};onerror=()=>{};constructor(){worker=this;}postMessage(){}terminate(){}}
  vi.stubGlobal('Worker',BlockedWorker);await storage.put('settings',FILENAME_RULE_KEY,'while(true){}');const batch=new LocalFolderBatch(folder(async()=>bytes),[file('Public.txt')]);const pending=batch.run('pending',()=>{});await vi.waitFor(()=>expect(worker).toBeDefined());batch.cancel();await pending;expect(batch.snapshot()[0].status).toBe('cancelled');expect(await storage.all('books')).toEqual([]);worker!.onmessage({data:{value:{name:'Late',author:''}}});expect(await storage.all('books')).toEqual([]);
});
