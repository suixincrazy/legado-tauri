import 'fake-indexeddb/auto';
import {openDB} from 'idb';
import {beforeEach,expect,it} from 'vitest';
import {newBook} from './model';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import * as storage from './storage';

const book={...newBook('滚动示例','txt',[{title:'样章',content:'样例正文'}]),id:'sample',offset:.6};

beforeEach(async()=>{
  const db=await openDB('legado-reader');
  for(const store of Array.from(db.objectStoreNames))await db.clear(store);
  db.close();
  await storage.put('books',book.id,book);
});

it('restores fast scrolling with the app ZIP, or keeps the local layout when ignored',async()=>{
  await storage.put('settings','reader',{shelfFastScroller:true,shelfGroupStyle:'folder',showShelfStatus:false});
  const snapshot=await readBackupArchive(await createBackupArchive());
  await storage.put('settings','reader',{shelfFastScroller:false,shelfGroupStyle:'tabs',showShelfStatus:true});
  await storage.remove('books',book.id);
  await storage.restoreData(snapshot,['layout']);
  expect(await storage.settings()).toMatchObject({shelfFastScroller:false,shelfGroupStyle:'tabs',showShelfStatus:true});
  expect(await storage.get('books',book.id)).toEqual(book);
  await storage.restoreData(snapshot);
  expect(await storage.settings()).toMatchObject({shelfFastScroller:true,shelfGroupStyle:'folder',showShelfStatus:false});
  expect(await storage.get('books',book.id)).toEqual(book);
});

it('defaults a missing preference to off and rejects a malformed switch before writing',async()=>{
  const snapshot=await storage.backupData();
  await storage.put('settings','reader',{shelfFastScroller:true});
  await expect(storage.restoreData({...snapshot,books:[],settings:{shelfFastScroller:'false'}})).rejects.toThrow('书架快速滚动设置损坏');
  expect(await storage.get('books',book.id)).toEqual(book);
  expect((await storage.settings()).shelfFastScroller).toBe(true);
  await storage.restoreData({...snapshot,settings:{shelfShowRecentReading:true}});
  expect(await storage.settings()).toMatchObject({shelfFastScroller:false,shelfShowRecentReading:true});
});
