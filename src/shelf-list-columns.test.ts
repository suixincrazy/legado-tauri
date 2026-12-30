import 'fake-indexeddb/auto';
import {strToU8,zipSync} from 'fflate';
import {openDB} from 'idb';
import {beforeEach,expect,it} from 'vitest';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {shelfFolderLayoutFor,shelfLayoutFor} from './bookshelf-model';
import {newBook} from './model';
import * as storage from './storage';

const book={...newBook('示例书','txt',[{title:'第一章',content:'正文'}]),id:'sample',offset:.4,groups:['group']};
const portrait={layout:'list',columns:4},landscape={layout:'compact',columns:6};
const local={
  layout:'compact',shelfColumns:3,shelfListColumns:2,
  shelfGridSizing:'adaptive',shelfGridCoverWidth:40,
  shelfLandscapeLayout:{...landscape,listColumns:5},
  shelfFolderLayouts:{portrait:{...portrait,listColumns:1},landscape:{...landscape,listColumns:4}},
};

beforeEach(async()=>{
  const db=await openDB('legado-reader');
  for(const name of Array.from(db.objectStoreNames))await db.clear(name);
  db.close();
  await storage.put('books',book.id,book);
  await storage.put('settings','reader',local);
});

it('keeps local shelf and folder columns when excluding settings or ignoring layout',async()=>{
  const full=await readBackupArchive(await createBackupArchive());
  const partial=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  expect(partial.settings).toEqual({});
  const other={layout:'list',shelfColumns:5,shelfListColumns:3,shelfLandscapeLayout:null,shelfFolderLayouts:null,
    shelfGridSizing:'fill',shelfGridCoverWidth:150};
  await storage.put('settings','reader',other);
  await storage.remove('books',book.id);
  await storage.restoreData(partial);
  expect(await storage.settings()).toMatchObject(other);
  expect(await storage.get('books',book.id)).toEqual(book);
  await storage.restoreData(full,['layout']);
  expect(await storage.settings()).toMatchObject(other);
  await storage.restoreData(full);
  expect(await storage.settings()).toMatchObject(local);
});

it('opens a previous app ZIP with single-column lists and keeps the saved grid sizes',async()=>{
  const snapshot={...await storage.backupData(),settings:{
    layout:'list',shelfColumns:4,shelfLandscapeLayout:landscape,shelfFolderLayouts:{portrait,landscape},
  }};
  await storage.restoreData(await readBackupArchive(zipSync({'legado-tauri.json':strToU8(JSON.stringify(snapshot))})));
  const prefs=await storage.settings();
  expect(prefs).toMatchObject({...snapshot.settings,shelfListColumns:1,shelfGridSizing:'fixed',shelfGridCoverWidth:120});
  for(const orientation of ['portrait','landscape'] as const){
    const expected=orientation==='portrait'?portrait:landscape;
    expect(shelfLayoutFor(prefs,orientation)).toEqual({...expected,listColumns:1});
    expect(shelfFolderLayoutFor(prefs,orientation)).toEqual({...expected,listColumns:1});
  }
});

it('restores the saved grid width even when covers fill the cell and cover images are excluded',async()=>{
  const grid={...local,layout:'grid',shelfGridSizing:'fill',shelfGridCoverWidth:150};
  await storage.put('settings','reader',grid);
  const snapshot=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false}));
  await storage.put('settings','reader',local);
  const localBook={...book,cover:'https://example.test/current.png'};
  await storage.put('books',book.id,localBook);
  await storage.restoreData(snapshot,['covers']);
  expect(await storage.settings()).toMatchObject(grid);
  expect(await storage.get('books',book.id)).toEqual(localBook);
});

it('rejects invalid grid sizes before overwriting the library or settings',async()=>{
  const before=await storage.backupData();
  for(const invalid of [{shelfGridSizing:'both-off'},{shelfGridSizing:null},
    ...[39,151,'120',80.5,null].map(shelfGridCoverWidth=>({shelfGridCoverWidth}))]){
    const damaged={...before,books:[],settings:{...before.settings,...invalid}};
    const zip=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
    await expect(storage.restoreData(await readBackupArchive(zip))).rejects.toThrow('书架网格尺寸');
    expect(await storage.get('books',book.id)).toEqual(book);
    expect(await storage.settings()).toMatchObject(local);
  }
});

it('rejects invalid list counts before overwriting the library or settings',async()=>{
  const snapshot=await storage.backupData();
  const books=[{...book,offset:0,name:'不应覆盖'}];
  for(const [settings,error] of [
    [{shelfListColumns:0},'书架列表列数'],
    [{shelfListColumns:'2'},'书架列表列数'],
    [{shelfLandscapeLayout:{...landscape,listColumns:6}},'横屏书架布局'],
    [{shelfFolderLayouts:{portrait:{...portrait,listColumns:1.5},landscape}},'文件夹布局'],
    [{shelfFolderLayouts:{portrait,landscape:{...landscape,listColumns:null}}},'文件夹布局'],
  ] as const){
    await expect(storage.restoreData({...snapshot,books,settings})).rejects.toThrow(error);
    expect(await storage.get('books',book.id)).toEqual(book);
    expect(await storage.settings()).toMatchObject(local);
  }
});
