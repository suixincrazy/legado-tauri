import 'fake-indexeddb/auto';
import {strToU8,zipSync} from 'fflate';
import {openDB} from 'idb';
import {beforeEach,expect,it} from 'vitest';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {newBook} from './model';
import * as storage from './storage';

const book={...newBook('筛选示例','txt',[{title:'样章',content:'正文'}]),id:'sample',offset:.4,note:'笔记'};
const local={shelfSearchFirst:false,showShelfStatus:false};

beforeEach(async()=>{
  const db=await openDB('legado-reader');
  for(const store of Array.from(db.objectStoreNames))await db.clear(store);
  db.close();
  await storage.put('books',book.id,book);
  await storage.put('settings','reader',local);
});

it('restores the search button with the shelf layout, independently of the status row',async()=>{
  const full=await readBackupArchive(await createBackupArchive());
  const other={shelfSearchFirst:true,showShelfStatus:false};
  await storage.put('settings','reader',other);
  await storage.remove('books',book.id);
  await storage.restoreData(full,['layout']);
  expect(await storage.settings()).toMatchObject(other);
  expect(await storage.get('books',book.id)).toEqual(book);
  await storage.restoreData(full);
  expect(await storage.settings()).toMatchObject(local);
});

it('keeps the local choice without settings and defaults an older app ZIP to search first',async()=>{
  const partial=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  await storage.remove('books',book.id);
  await storage.restoreData(partial);
  expect(await storage.settings()).toMatchObject(local);
  expect(await storage.get('books',book.id)).toEqual(book);
  const old={...await storage.backupData(),settings:{showShelfStatus:true}};
  await storage.restoreData(await readBackupArchive(zipSync({'legado-tauri.json':strToU8(JSON.stringify(old))})));
  expect(await storage.settings()).toMatchObject({shelfSearchFirst:true,showShelfStatus:true});
});

it('rejects malformed button preferences before replacing books or settings',async()=>{
  const before=await storage.backupData();
  for(const shelfSearchFirst of [null,'false',0,[],{}]){
    const damaged={...before,books:[{...book,offset:0,note:''}],settings:{shelfSearchFirst,showShelfStatus:true}};
    const zip=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
    await expect(storage.restoreData(await readBackupArchive(zip))).rejects.toThrow('书架搜索按钮设置损坏');
    expect(await storage.get('books',book.id)).toEqual(book);
    expect(await storage.settings()).toMatchObject(local);
  }
});
