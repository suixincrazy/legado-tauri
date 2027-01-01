import 'fake-indexeddb/auto';
import {strToU8,zipSync} from 'fflate';
import {openDB} from 'idb';
import {beforeEach,expect,it} from 'vitest';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {newBook} from './model';
import * as storage from './storage';

const group={id:'stories',name:'游记',show:true,enableRefresh:true,order:0};
const book={...newBook('山行','txt',[{title:'出发',content:'第一章正文'},{title:'登高',content:'第二章正文'}]),
  id:'story',groups:[group.id],chapter:1,offset:.4,note:'笔记',bookmarks:[{chapter:1,offset:.25,title:'书签',created:1}]};
const details={layout:'list',shelfShowLatestChapter:false,shelfUpdateTime:true,shelfShowIntro:true,shelfIntroLines:4,
  shelfShowTags:true,shelfCompactDetails:true,shelfListCoverWidth:96};
const hidden={...details,shelfShowMoreInfo:false};
const visible={layout:'list',shelfShowMoreInfo:true,shelfShowLatestChapter:true,shelfUpdateTime:false,
  shelfShowIntro:false,shelfIntroLines:2,shelfShowTags:false,shelfCompactDetails:false,shelfListCoverWidth:60};
const archive=(snapshot:unknown)=>readBackupArchive(zipSync({'legado-tauri.json':strToU8(JSON.stringify(snapshot))}));

beforeEach(async()=>{
  const db=await openDB('legado-reader');
  for(const store of Array.from(db.objectStoreNames))await db.clear(store);
  db.close();
  await storage.put('books',book.id,book);
  await storage.put('settings','bookGroups',[group]);
  await storage.put('settings','reader',hidden);
});

it('restores the list switch and its saved options unless keeping the local layout',async()=>{
  const full=await readBackupArchive(await createBackupArchive());
  await storage.put('settings','reader',visible);
  await storage.remove('books',book.id);
  await storage.remove('settings','bookGroups');
  await storage.restoreData(full,['layout']);
  expect(await storage.settings()).toMatchObject(visible);
  expect(await storage.get('settings','bookGroups')).toEqual([group]);
  expect(await storage.get('books',book.id)).toEqual(book);
  await storage.restoreData(full);
  expect(await storage.settings()).toMatchObject(hidden);
  expect(await storage.get('books',book.id)).toEqual(book);
});

it('keeps the local switch and options when settings are excluded',async()=>{
  await storage.put('settings','reader',visible);
  const partial=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  await storage.put('settings','reader',hidden);
  await storage.restoreData(partial);
  expect(await storage.settings()).toMatchObject(hidden);
});

it('keeps more information visible for existing installations and older app ZIPs',async()=>{
  await storage.put('settings','reader',details);
  expect(await storage.settings()).toMatchObject({...details,shelfShowMoreInfo:true});
  const old={...await storage.backupData(),settings:details};
  await storage.put('settings','reader',hidden);
  await storage.restoreData(await archive(old));
  expect(await storage.settings()).toMatchObject({...details,shelfShowMoreInfo:true});
});

it('rejects malformed switches before replacing books, groups or settings',async()=>{
  const before=await storage.backupData();
  for(const shelfShowMoreInfo of [null,0,1,'false',[],{}]){
    const damaged={...before,books:[{...book,chapter:0,offset:0,note:'',bookmarks:[]}],
      managerPreferences:{bookGroups:[]},settings:{...visible,shelfShowMoreInfo}};
    await expect(storage.restoreData(await archive(damaged))).rejects.toThrow('显示更多信息设置损坏');
    expect(await storage.get('books',book.id)).toEqual(book);
    expect(await storage.get('settings','bookGroups')).toEqual([group]);
    expect(await storage.settings()).toMatchObject(hidden);
  }
});
