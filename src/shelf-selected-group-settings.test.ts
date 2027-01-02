import 'fake-indexeddb/auto';
import {strToU8,zipSync} from 'fflate';
import {openDB} from 'idb';
import {beforeEach,expect,it} from 'vitest';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {newBook} from './model';
import * as storage from './storage';

const group={id:'travel',name:'游记',show:true,enableRefresh:true,order:0};
const book={...newBook('山行','txt',[{title:'出发',content:'第一章正文'},{title:'登高',content:'第二章正文'}]),
  id:'story',groups:[group.id],chapter:1,offset:.4,note:'笔记',bookmarks:[{chapter:1,offset:.25,title:'书签',created:1}]};
const saved={shelfSelectedGroupId:group.id,shelfSmartGroups:false,fontSize:24};
const local={shelfSelectedGroupId:'未读',shelfSmartGroups:true,fontSize:18};
const archive=(snapshot:unknown)=>readBackupArchive(zipSync({'legado-tauri.json':strToU8(JSON.stringify(snapshot))}));

beforeEach(async()=>{
  const db=await openDB('legado-reader');
  for(const store of Array.from(db.objectStoreNames))await db.clear(store);
  db.close();
  await storage.put('books',book.id,book);
  await storage.put('settings','bookGroups',[group]);
  await storage.put('settings','reader',saved);
});

async function expectLibrary(){
  expect(await storage.get('settings','bookGroups')).toEqual([group]);
  expect(await storage.get('books',book.id)).toEqual(book);
}

it.each([
  {mode:'full',ignore:[],expected:saved},
  {mode:'keep layout',ignore:['layout'],expected:{...local,fontSize:saved.fontSize}},
  {mode:'keep reader',ignore:['reader'],expected:{...saved,fontSize:local.fontSize}},
])('restores the selected group as a layout preference and restores the library: $mode',async({ignore,expected})=>{
  const full=await readBackupArchive(await createBackupArchive());
  await storage.put('settings','reader',local);
  await storage.remove('books',book.id);
  await storage.remove('settings','bookGroups');
  await storage.restoreData(full,ignore);
  expect(await storage.settings()).toMatchObject(expected);
  await expectLibrary();
});

it('excludes the selected group with settings while restoring the groups and books',async()=>{
  const partial=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  expect(partial.settings).not.toHaveProperty('shelfSelectedGroupId');
  await storage.put('settings','reader',local);
  await storage.remove('books',book.id);
  await storage.remove('settings','bookGroups');
  await storage.restoreData(partial);
  expect(await storage.settings()).toMatchObject(local);
  await expectLibrary();
});

it('defaults to all books for existing installations and earlier app ZIPs without a selection',async()=>{
  const previous={shelfSmartGroups:true};
  await storage.put('settings','reader',previous);
  expect(await storage.settings()).toMatchObject({...previous,shelfSelectedGroupId:'全部'});
  const older={...await storage.backupData(),settings:previous};
  await storage.put('settings','reader',saved);
  await storage.restoreData(await archive(older));
  expect(await storage.settings()).toMatchObject({...previous,shelfSelectedGroupId:'全部'});
  await expectLibrary();
});

it('preserves an unavailable group ID so the shelf can resolve visibility after loading',async()=>{
  const stale={...saved,shelfSelectedGroupId:'removed-group'};
  await storage.put('settings','reader',stale);
  const full=await readBackupArchive(await createBackupArchive());
  await storage.put('settings','reader',local);
  await storage.restoreData(full);
  expect(await storage.settings()).toMatchObject(stale);
  await expectLibrary();
});

it('rejects malformed selections before replacing settings, groups or reading data',async()=>{
  const before=await storage.backupData();
  for(const shelfSelectedGroupId of [null,false,0,1,[],{},'',' \t\n　']){
    const damaged={...before,books:[{...book,chapter:0,offset:0,note:'',bookmarks:[]}],
      managerPreferences:{bookGroups:[]},settings:{...local,shelfSelectedGroupId}};
    await expect(storage.restoreData(await archive(damaged))).rejects.toThrow('书架选中分组设置损坏');
    expect(await storage.get('settings','reader')).toEqual(saved);
    await expectLibrary();
  }
});
