import 'fake-indexeddb/auto';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import {strToU8} from 'fflate';
import {LocalFolderBatch} from './local-folder-batch';
import {type LocalFolder,type LocalFolderEntry} from './local-folder';
import {newBook,type Book,type BookGroup} from './model';
import * as storage from './storage';
import {originalBookBytes} from './local-book-file';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';

const body=strToU8('\uFEFF第一章 开始\r\nPublic directory group fixture.');
const entry=(name:string):LocalFolderEntry=>({name,path:['Child 中文%',name],size:body.length,modified:1000,directory:false});
const folder=(read:LocalFolder['read']=async()=>body):LocalFolder=>({name:'Root',note:'Public fixture',read,list:async()=>[],close:async()=>{}});
const batch=(read?:LocalFolder['read'])=>new LocalFolderBatch(folder(read),['Same.txt','Retry.txt'].map(entry),'Child 中文%');
const groups=()=>storage.preference<BookGroup[]>('bookGroups',[]);
const books=()=>storage.all<Book>('books');
const group=(id:string,name:string,order=0):BookGroup=>({id,name,order,show:true,enableRefresh:true});
const backup=async()=>{const value=JSON.parse(await storage.backup());delete value.created;return value;};
beforeEach(async()=>{await books();const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();await storage.put('settings','txtTocRules',[]);});
afterEach(()=>vi.restoreAllMocks());

it('defaults to no group and only offers grouping for a named multi-file current directory',async()=>{
  const plain=batch();expect(plain.suggestedGroupName).toBe('Child 中文%');expect(plain.group).toBeNull();await plain.run('pending',()=>{});
  expect(await groups()).toEqual([]);expect((await books()).every(book=>!book.groups?.length)).toBe(true);
  for(const current of [new LocalFolderBatch(folder(),[entry('Only.txt')],'Child'),new LocalFolderBatch(folder(),['a.txt','b.txt'].map(entry)),new LocalFolderBatch(folder(),['a.txt','b.txt'].map(entry),'   ')]){
    expect(current.suggestedGroupName).toBeUndefined();await expect(current.configureGroup('Name')).rejects.toThrow('至少两本');
  }
});
it('validates an empty or conflicting name without writes and allows editing or cancelling the choice',async()=>{
  const existing=group('existing','Taken');await storage.put('settings','bookGroups',[existing]);const current=batch();
  await expect(current.configureGroup('   ')).rejects.toThrow('请输入');await expect(current.configureGroup(' Taken ')).rejects.toThrow('已存在');expect(await books()).toEqual([]);expect(await groups()).toEqual([existing]);
  await current.configureGroup(' New 中文% ');expect(current.group?.name).toBe('New 中文%');expect(await groups()).toEqual([existing]);
  await current.configureGroup(null);await current.run('pending',()=>{});expect(await groups()).toEqual([existing]);expect((await books()).every(book=>!book.groups?.length)).toBe(true);
  await expect(current.configureGroup('Later')).rejects.toThrow('批次已开始');
});
it('creates one independent group after existing order values and keeps old groups, books and source paths',async()=>{
  const existing=[group('one','Earlier',8),group('two','Other',2)];await storage.put('settings','bookGroups',existing);const kept={...newBook('Same','txt',[]),groups:['one'],offset:.625};await storage.put('books',kept.id,kept);
  const current=batch();await current.configureGroup(' New 中文% ');const target=current.group!;expect(target.id).toMatch(/^[a-f0-9]{32}$/);await current.run('pending',()=>{});
  expect(await groups()).toEqual([...existing,{id:target.id,name:'New 中文%',order:9,show:true,enableRefresh:true}]);expect(current.group?.created).toBe(true);
  const imported=(await books()).filter(book=>book.id!==kept.id);expect(imported).toHaveLength(2);expect((await books()).find(book=>book.id===kept.id)).toEqual(kept);
  for(const book of imported){expect(book.groups).toEqual([target.id]);expect(Array.from(originalBookBytes(book))).toEqual(Array.from(body));expect(book.localOrigin?.directory).toBe('Root');expect(book.localOrigin?.path[0]).toBe('Child 中文%');}
});
it('does not inherit the old bitmask limit and preserves a concurrent unrelated group',async()=>{
  const existing=Array.from({length:64},(_,i)=>group('id-'+i,'Group '+i,i));await storage.put('settings','bookGroups',existing);
  const current=batch();await current.configureGroup('New');const added=group('concurrent','Concurrent',99);await storage.put('settings','bookGroups',[...existing,added]);
  await current.run('pending',()=>{});expect(await groups()).toEqual([...existing,added,group(current.group!.id,'New',100)]);
});
it('rechecks a name taken after confirmation and never assigns copies to that existing group',async()=>{
  const current=batch();await current.configureGroup('Conflict');const other=group('other','Conflict');await storage.put('settings','bookGroups',[other]);
  await current.run('pending',()=>{});expect(current.snapshot().map(item=>item.status)).toEqual(['failed','failed']);expect(current.snapshot().every(item=>item.error?.includes('已存在'))).toBe(true);expect(await books()).toEqual([]);expect(await groups()).toEqual([other]);expect(current.group?.created).toBe(false);
  await storage.put('settings','bookGroups',[]);await current.run('failed',()=>{});expect(await groups()).toHaveLength(1);expect((await groups())[0].id).toBe(current.group!.id);expect(await books()).toHaveLength(2);
});
it('serializes competing batches with the same name so only one can create a group',async()=>{
  const first=batch(),second=batch();await first.configureGroup('Name');await second.configureGroup('Name');await Promise.all([first.run('pending',()=>{}),second.run('pending',()=>{})]);
  expect(await groups()).toHaveLength(1);expect(await books()).toHaveLength(2);expect([first,second].map(value=>value.snapshot().filter(item=>item.status==='success').length).sort()).toEqual([0,2]);expect((await books()).every(book=>book.groups?.[0]===(first.group!.created?first:second).group!.id)).toBe(true);
});
it('leaves no empty group when every file fails and creates it once when failed items later succeed',async()=>{
  let fail=true;const current=batch(async()=>{if(fail)throw new Error('Read fixture');return body;});await current.configureGroup('Retry');const id=current.group!.id;
  await current.run('pending',()=>{});expect(await groups()).toEqual([]);expect(await books()).toEqual([]);fail=false;await current.run('failed',()=>{});
  expect(await groups()).toEqual([group(id,'Retry')]);expect(await books()).toHaveLength(2);
});
it('retries only a failed item in the existing batch group without changing committed data',async()=>{
  let fail=true;const calls:string[]=[];const current=batch(async item=>{calls.push(item.name);if(fail&&item.name==='Retry.txt')throw new Error('Read fixture');return body;});await current.configureGroup('Retry');await current.run('pending',()=>{});const saved=await books(),savedGroups=await groups();
  fail=false;await current.run('failed',()=>{});await current.run('pending',()=>{});expect(calls).toEqual(['Same.txt','Retry.txt','Retry.txt']);expect(await groups()).toEqual(savedGroups);expect((await books()).find(book=>book.id===saved[0].id)).toEqual(saved[0]);expect((await books()).every(book=>book.groups?.[0]===current.group!.id)).toBe(true);
});
it.each(['parsing','saving'])('cancels before the first %s commit without leaving a group, then continues once',async stage=>{
  const current=batch();await current.configureGroup('Cancelled');await current.run('pending',items=>{if(items[0].status===stage)current.cancel();});expect(current.snapshot().map(item=>item.status)).toEqual(['cancelled','cancelled']);expect(await groups()).toEqual([]);expect(await books()).toEqual([]);
  await current.run('cancelled',()=>{});expect(await groups()).toHaveLength(1);expect(await books()).toHaveLength(2);
});
it('keeps the committed group on cancellation and discards late bytes before continuing only cancelled items',async()=>{
  let slow=true,finish!:(bytes:Uint8Array)=>void;const current=batch(async item=>{if(slow&&item.name==='Retry.txt')return new Promise(resolve=>{finish=resolve;});return body;});await current.configureGroup('Cancelled');const work=current.run('pending',()=>{});await vi.waitFor(()=>expect(finish).toBeDefined());
  const before=await backup();current.cancel();finish(body);await work;expect(current.snapshot().map(item=>item.status)).toEqual(['success','cancelled']);expect(await backup()).toEqual(before);
  slow=false;await current.run('cancelled',()=>{});expect(await groups()).toEqual(before.managerPreferences.bookGroups);expect(await books()).toHaveLength(2);
});
it.each(['deleted','renamed'])('does not recreate or silently reuse a %s group on retry',async kind=>{
  let fail=true;const current=batch(async item=>{if(fail&&item.name==='Retry.txt')throw new Error('Read fixture');return body;});await current.configureGroup('Original');await current.run('pending',()=>{});const saved=await books(),original=(await groups())[0];
  const changed=kind==='deleted'?[group('replacement','Original')]:[{...original,name:'Renamed',show:false}];await storage.put('settings','bookGroups',changed);fail=false;await current.run('failed',()=>{});
  expect(current.snapshot()[1].status).toBe('failed');expect(current.snapshot()[1].error).toContain(kind==='deleted'?'已删除':'已改名');expect(await groups()).toEqual(changed);expect(await books()).toEqual(saved);
});
it('uses the current group settings and preserves unrelated changes during retry',async()=>{
  let fail=true;const current=batch(async item=>{if(fail&&item.name==='Retry.txt')throw new Error('Read fixture');return body;});await current.configureGroup('Original');await current.run('pending',()=>{});
  const next=[{...(await groups())[0],show:false,order:4,onlyUpdateRead:true},group('other','Other',5)];await storage.put('settings','bookGroups',next);fail=false;await current.run('failed',()=>{});expect(await groups()).toEqual(next);expect(await books()).toHaveLength(2);
});
it('rolls back group creation if a duplicate book ID or cancelled transaction prevents the copy',async()=>{
  const kept=newBook('Kept','txt',[]);await storage.put('books',kept.id,kept);const target={id:'group-id',name:'New',created:false};
  await expect(storage.addBookCopy({...kept,name:'Replacement'},new AbortController().signal,target)).rejects.toThrow();expect(await groups()).toEqual([]);expect(await books()).toEqual([kept]);
  const controller=new AbortController(),original=IDBObjectStore.prototype.add;
  vi.spyOn(IDBObjectStore.prototype,'add').mockImplementation(function(this:IDBObjectStore,...args:Parameters<typeof original>){const result=original.apply(this,args);if(this.name==='books')controller.abort();return result;});
  await expect(storage.addBookCopy(newBook('Cancelled','txt',[]),controller.signal,target)).rejects.toMatchObject({name:'AbortError'});expect(await groups()).toEqual([]);expect(await books()).toEqual([kept]);
});
it('rolls back a new group when book storage rejects cloning and does not mark the batch group committed',async()=>{
  const invalid={...newBook('Uncloneable','txt',[]),fixture:()=>{}};await expect(storage.addBookCopy(invalid,new AbortController().signal,{id:'group-id',name:'New',created:false})).rejects.toThrow();expect(await groups()).toEqual([]);expect(await books()).toEqual([]);
});
it('preserves group references, original files and protected book data through the own ZIP and reopen',async()=>{
  const kept={...newBook('Same','txt',[{title:'Kept',content:'Protected'}]),offset:.625,groups:['kept'],bookmarks:[{chapter:0,offset:.2,title:'Saved mark',created:1}]};await storage.put('books',kept.id,kept);await storage.put('settings','bookGroups',[group('kept','Kept',3)]);await storage.put('records','kept',{id:'kept',bookId:kept.id,bookName:'Same',chapter:'Kept',started:1,seconds:17.25});
  const current=batch();await current.configureGroup('New');await current.run('pending',()=>{});const expected=await backup(),archive=await readBackupArchive(await createBackupArchive(defaultContent));
  await storage.put('settings','bookGroups',[]);for(const book of await books())await storage.remove('books',book.id);await storage.restore(JSON.stringify(archive));expect(await backup()).toEqual(expected);
  const reopened=await openDB('legado-reader');expect(await reopened.get('settings','bookGroups')).toEqual(expected.managerPreferences.bookGroups);expect(await reopened.get('books',kept.id)).toEqual(kept);reopened.close();
});
