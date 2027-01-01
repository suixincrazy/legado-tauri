import 'fake-indexeddb/auto';
import {strToU8,zipSync} from 'fflate';
import {openDB} from 'idb';
import {beforeEach,expect,it} from 'vitest';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {newBook} from './model';
import * as storage from './storage';

const group={id:'stories',name:'游记',show:true,enableRefresh:true,order:0};
const book={...newBook('山行','txt',[{title:'第一章',content:'正文'}]),id:'story',groups:[group.id],offset:.4,note:'笔记',
  bookmarks:[{chapter:0,offset:.25,title:'书签',created:1}]};
const compact={layout:'compact',columns:4,listColumns:2},list={layout:'list',columns:3,listColumns:1};
const layout={layout:'list',shelfCompactDetails:true,shelfListCoverWidth:120,shelfLandscapeLayout:compact,
  shelfFolderLayouts:{portrait:compact,landscape:list},shelfShowIntro:true,shelfShowTags:true};
const archive=(snapshot:unknown)=>readBackupArchive(zipSync({'legado-tauri.json':strToU8(JSON.stringify(snapshot))}));

beforeEach(async()=>{
  const db=await openDB('legado-reader');
  for(const store of Array.from(db.objectStoreNames))await db.clear(store);
  db.close();
  await storage.put('books',book.id,book);
  await storage.put('settings','bookGroups',[group]);
  await storage.put('settings','reader',layout);
});

it('restores compact details with the layout, keeping books and groups when layout is ignored',async()=>{
  const full=await readBackupArchive(await createBackupArchive());
  const other={layout:'compact',shelfCompactDetails:false,shelfListCoverWidth:40,shelfLandscapeLayout:list,shelfFolderLayouts:null};
  await storage.put('settings','reader',other);
  await storage.remove('books',book.id);
  await storage.remove('settings','bookGroups');
  await storage.restoreData(full,['layout']);
  expect(await storage.settings()).toMatchObject(other);
  expect(await storage.get('settings','bookGroups')).toEqual([group]);
  expect(await storage.get('books',book.id)).toEqual(book);
  await storage.restoreData(full);
  expect(await storage.settings()).toMatchObject(layout);
  expect(await storage.get('books',book.id)).toEqual(book);
});

it('keeps the local detail preference without settings and restores it even when excluding cover images',async()=>{
  const partial=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  await storage.restoreData(partial);
  expect(await storage.settings()).toMatchObject(layout);
  const noCovers=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false}));
  await storage.put('settings','reader',{shelfCompactDetails:false,shelfListCoverWidth:null});
  await storage.restoreData(noCovers,['covers']);
  expect(await storage.settings()).toMatchObject(layout);
});

it('defaults missing details to off without changing existing compact layouts or cover width',async()=>{
  const settings={layout:'compact',shelfListCoverWidth:96,shelfLandscapeLayout:list,shelfFolderLayouts:layout.shelfFolderLayouts};
  await storage.restoreData(await archive({...await storage.backupData(),settings}));
  expect(await storage.settings()).toMatchObject({...settings,shelfCompactDetails:false});
});

it('rejects invalid detail switches before replacing the library or its layout',async()=>{
  const before=await storage.backupData();
  for(const shelfCompactDetails of [null,0,1,'false',[],{}]){
    const damaged={...before,books:[],managerPreferences:{bookGroups:[]},settings:{shelfCompactDetails,shelfListCoverWidth:40}};
    await expect(storage.restoreData(await archive(damaged))).rejects.toThrow('精简详情设置损坏');
    expect(await storage.get('books',book.id)).toEqual(book);
    expect(await storage.get('settings','bookGroups')).toEqual([group]);
    expect(await storage.settings()).toMatchObject(layout);
  }
});
