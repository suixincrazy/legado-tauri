import 'fake-indexeddb/auto';
import {strToU8,zipSync} from 'fflate';
import {openDB} from 'idb';
import {beforeEach,expect,it} from 'vitest';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {newBook} from './model';
import * as storage from './storage';

const group={id:'sample',name:'示例分组',show:false,enableRefresh:true,order:0};
const book={...newBook('青山','txt',[{title:'样章',content:'正文'}]),id:'book',groups:[group.id],offset:.4,note:'笔记',
  bookmarks:[{chapter:0,offset:.25,title:'样章',created:1}]};
const local={shelfGroupStyle:'tabs',shelfShowGroupMenu:true,shelfHideEmptyGroups:true};

beforeEach(async()=>{
  const db=await openDB('legado-reader');
  for(const store of Array.from(db.objectStoreNames))await db.clear(store);
  db.close();
  await storage.put('books',book.id,book);
  await storage.put('settings','bookGroups',[group]);
  await storage.put('settings','reader',local);
});

it('restores groups and books even when keeping the local group menu and style',async()=>{
  const full=await readBackupArchive(await createBackupArchive());
  const other={shelfGroupStyle:'folder',shelfShowGroupMenu:false,shelfHideEmptyGroups:false};
  await storage.put('settings','reader',other);
  await storage.remove('books',book.id);
  await storage.remove('settings','bookGroups');
  await storage.restoreData(full,['layout']);
  expect(await storage.settings()).toMatchObject(other);
  expect(await storage.get('settings','bookGroups')).toEqual([group]);
  expect(await storage.get('books',book.id)).toEqual(book);
  await storage.restoreData(full);
  expect(await storage.settings()).toMatchObject(local);
  expect(await storage.get('books',book.id)).toEqual(book);
});

it('keeps the menu when settings are omitted but defaults an older app ZIP to off',async()=>{
  const partial=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  await storage.restoreData(partial);
  expect(await storage.settings()).toMatchObject(local);
  const old={...await storage.backupData(),settings:{shelfGroupStyle:'tabs',shelfSearchFirst:false}};
  await storage.restoreData(await readBackupArchive(zipSync({'legado-tauri.json':strToU8(JSON.stringify(old))})));
  expect(await storage.settings()).toMatchObject({...old.settings,shelfShowGroupMenu:false});
});

it('rejects a damaged group menu preference before replacing groups, books or settings',async()=>{
  const before=await storage.backupData();
  for(const shelfShowGroupMenu of [null,0,1,'false',[],{}]){
    const damaged={...before,books:[{...book,offset:0,note:''}],managerPreferences:{bookGroups:[]},
      settings:{shelfShowGroupMenu,shelfGroupStyle:'folder'}};
    const zip=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
    await expect(storage.restoreData(await readBackupArchive(zip))).rejects.toThrow('更多分组按钮设置损坏');
    expect(await storage.get('settings','bookGroups')).toEqual([group]);
    expect(await storage.get('books',book.id)).toEqual(book);
    expect(await storage.settings()).toMatchObject(local);
  }
});
