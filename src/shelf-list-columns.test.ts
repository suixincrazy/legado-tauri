import 'fake-indexeddb/auto';
import {strToU8,zipSync} from 'fflate';
import {openDB} from 'idb';
import {beforeEach,expect,it} from 'vitest';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {shelfFolderLayoutFor,shelfLayoutFor} from './bookshelf-model';
import {newBook} from './model';
import * as storage from './storage';

const book={...newBook('示例书','txt',[{title:'第一章',content:'正文'}]),id:'sample',offset:.4,groups:['group'],
  bookmarks:[{chapter:0,offset:.25,title:'第一章',created:123}]};
const portrait={layout:'list',columns:4},landscape={layout:'compact',columns:6};
const local={
  layout:'compact',shelfColumns:3,shelfListColumns:2,shelfListCoverWidth:40,shelfListCoverCenter:false,shelfShowDivider:false,shelfShowGroupBookCount:false,shelfShowUnreadNew:false,shelfShowWaitUpCount:true,shelfUpdateLimit:100,shelfUpdateTime:true,
  shelfCardColor:'#302416',shelfCardColorDark:'#804F20EA',
  shelfGridSizing:'adaptive',shelfGridCoverWidth:40,shelfGridImmersive:true,shelfCoverShadow:true,shelfName:'overlay',shelfTitleSmallFont:true,shelfTitleCenter:false,shelfTitleMaxLines:5,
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

it('keeps local columns, cover sizes, title size, alignment and line limits when excluding settings or ignoring layout',async()=>{
  const full=await readBackupArchive(await createBackupArchive());
  const partial=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  expect(partial.settings).toEqual({});
  const other={layout:'list',shelfColumns:5,shelfListColumns:3,shelfLandscapeLayout:null,shelfFolderLayouts:null,shelfUpdateTime:false,
    shelfListCoverWidth:120,shelfListCoverCenter:true,shelfShowDivider:true,shelfShowGroupBookCount:true,shelfShowUnreadNew:true,shelfShowWaitUpCount:false,shelfUpdateLimit:1,shelfCardColor:null,shelfCardColorDark:'#C4C4C4',shelfGridSizing:'fill',shelfGridCoverWidth:150,shelfGridImmersive:false,shelfCoverShadow:false,shelfName:'show',shelfTitleSmallFont:false,shelfTitleCenter:true,shelfTitleMaxLines:1};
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
  expect(prefs.shelfUpdateTime).toBe(false);
  expect(prefs).toMatchObject({...snapshot.settings,shelfListColumns:1,shelfListCoverWidth:null,shelfListCoverCenter:true,shelfShowDivider:true,shelfShowGroupBookCount:true,shelfShowUnreadNew:true,shelfShowWaitUpCount:false,shelfUpdateLimit:0,shelfCardColor:null,shelfCardColorDark:null,shelfGridSizing:'fixed',shelfGridCoverWidth:120,shelfGridImmersive:false,shelfCoverShadow:false,shelfTitleSmallFont:false,shelfTitleCenter:true,shelfTitleMaxLines:2});
  for(const orientation of ['portrait','landscape'] as const){
    const expected=orientation==='portrait'?portrait:landscape;
    expect(shelfLayoutFor(prefs,orientation)).toEqual({...expected,listColumns:1});
    expect(shelfFolderLayoutFor(prefs,orientation)).toEqual({...expected,listColumns:1});
  }
});

it('restores list and grid widths when grid covers fill the cell and cover images are excluded',async()=>{
  const grid={...local,shelfCardColor:'#AA7788',shelfCardColorDark:null,shelfListCoverWidth:96,shelfListCoverCenter:true,shelfShowDivider:true,shelfShowGroupBookCount:true,shelfShowWaitUpCount:false,layout:'grid',shelfGridSizing:'fill',shelfGridCoverWidth:150,shelfCoverShadow:false,shelfTitleSmallFont:false,shelfTitleCenter:true,shelfTitleMaxLines:3};
  await storage.put('settings','reader',grid);
  const snapshot=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false}));
  await storage.put('settings','reader',local);
  const localBook={...book,cover:'https://example.test/current.png'};
  await storage.put('books',book.id,localBook);
  await storage.restoreData(snapshot,['covers']);
  expect(await storage.settings()).toMatchObject(grid);
  expect(await storage.get('books',book.id)).toEqual(localBook);
});

it('rejects damaged list cover widths before replacing settings, books or bookmarks',async()=>{
  const before=await storage.backupData();
  for(const shelfListCoverWidth of [39,121,90.5,'84',false,{},[80]]){
    const damaged={...before,books:[],settings:{...before.settings,shelfListCoverWidth}};
    const zip=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
    await expect(storage.restoreData(await readBackupArchive(zip))).rejects.toThrow('书架列表封面宽度');
    expect(await storage.get('books',book.id)).toEqual(book);
    expect(await storage.settings()).toMatchObject(local);
  }
});

it('rejects a damaged list cover alignment before replacing books, bookmarks or layout',async()=>{
  const before=await storage.backupData();
  for(const shelfListCoverCenter of [null,0,'false',{},[]]){
    const damaged={...before,books:[],settings:{...before.settings,shelfListCoverCenter}};
    const zip=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
    await expect(storage.restoreData(await readBackupArchive(zip))).rejects.toThrow('列表封面垂直居中');
    expect(await storage.get('books',book.id)).toEqual(book);
    expect(await storage.settings()).toMatchObject(local);
  }
});

it('restores per-book updates independently from the layout switch',async()=>{
  const updated={...book,kind:'online',hasNewChapters:true,latestChapterTime:1735729200000,chapters:[...book.chapters,{title:'第二章'}]};
  await storage.put('books',book.id,updated);
  const full=await readBackupArchive(await createBackupArchive());
  const settingsOnly=await readBackupArchive(await createBackupArchive({...defaultContent,bookshelf:false,annotations:false}));
  await storage.put('books',book.id,book);
  await storage.restoreData(settingsOnly);
  expect(await storage.get('books',book.id)).toEqual(book);
  await storage.put('settings','reader',{shelfShowUnreadNew:true,shelfUpdateTime:false});
  await storage.restoreData(full,['layout']);
  expect(await storage.get('books',book.id)).toEqual(updated);
  expect(await storage.settings()).toMatchObject({shelfShowUnreadNew:true,shelfUpdateTime:false});
  await storage.restoreData(full);
  expect(await storage.get('books',book.id)).toEqual(updated);
  expect(await storage.settings()).toMatchObject({shelfShowUnreadNew:false,shelfUpdateTime:true});
});

it('accepts a missing or zero time and rejects damaged update times or switches before restore',async()=>{
  const before=await storage.backupData(),untimed={...book,kind:'online',latestChapterTime:0};
  await storage.restoreData({...before,books:[untimed]});
  expect(await storage.get('books',book.id)).toEqual(untimed);
  for(const damaged of [
    ...[null,'123',false,-1,0.5,8_640_000_000_000_001,{}].map(latestChapterTime=>({...before,books:[{...book,latestChapterTime}]})),
    ...[null,'false',1,{},[]].map(shelfUpdateTime=>({...before,settings:{...before.settings,shelfUpdateTime}})),
  ]){
    const zip=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
    await expect(storage.restoreData(await readBackupArchive(zip))).rejects.toThrow('上次更新时间');
    expect(await storage.get('books',book.id)).toEqual(untimed);
    expect(await storage.settings()).toMatchObject(local);
  }
});

it('rejects invalid update marks and switches before overwriting books or settings',async()=>{
  const before=await storage.backupData();
  for(const value of [null,'true',1,{},[]]){
    for(const damaged of [{...before,books:[{...book,hasNewChapters:value}]},
      {...before,books:[],settings:{...before.settings,shelfShowUnreadNew:value}}]){
      const zip=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
      await expect(storage.restoreData(await readBackupArchive(zip))).rejects.toThrow('新章节');
      expect(await storage.get('books',book.id)).toEqual(book);
      expect(await storage.settings()).toMatchObject(local);
    }
  }
});

it('rejects invalid shelf update limits before replacing books and settings',async()=>{
  const before=await storage.backupData();
  for(const shelfUpdateLimit of [-1,101,2.5,'3',false,null,{},[1]]){
    const damaged={...before,books:[],settings:{...before.settings,shelfUpdateLimit}};
    const zip=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
    await expect(storage.restoreData(await readBackupArchive(zip))).rejects.toThrow('书架更新数量限制');
    expect(await storage.get('books',book.id)).toEqual(book);
    expect(await storage.settings()).toMatchObject(local);
  }
});

it('rejects non-boolean update counters before replacing local books or settings',async()=>{
  const data=await storage.backupData();
  for(const shelfShowWaitUpCount of [0,1,null,'true',{},[]]){
    const changed={...data,books:[],settings:{...data.settings,shelfShowWaitUpCount}};
    const zip=zipSync({'legado-tauri.json':strToU8(JSON.stringify(changed))});
    await expect(storage.restoreData(await readBackupArchive(zip))).rejects.toThrow('等待更新数量');
    expect(await storage.get('books',book.id)).toEqual(book);
    expect(await storage.settings()).toMatchObject(local);
  }
});

it('refuses invalid folder count switches before replacing books, bookmarks or layout',async()=>{
  const before=await storage.backupData();
  for(const shelfShowGroupBookCount of [null,0,1,'false',{},[]]){
    const damaged={...before,books:[],settings:{...before.settings,shelfShowGroupBookCount}};
    const zip=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
    await expect(storage.restoreData(await readBackupArchive(zip))).rejects.toThrow('分组书籍数量');
    expect(await storage.settings()).toMatchObject(local);
    expect(await storage.get('books',book.id)).toEqual(book);
  }
});

it('rejects invalid list dividers before replacing books, bookmarks or layout',async()=>{
  const before=await storage.backupData();
  for(const shelfShowDivider of [null,0,'false',{},[]]){
    const damaged={...before,books:[],settings:{...before.settings,shelfShowDivider}};
    const zip=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
    await expect(storage.restoreData(await readBackupArchive(zip))).rejects.toThrow('书架列表分隔线');
    expect(await storage.settings()).toMatchObject(local);
    expect(await storage.get('books',book.id)).toEqual(book);
  }
});

it('rejects damaged day and night card colors before changing books, bookmarks or settings',async()=>{
  const before=await storage.backupData();
  for(const field of ['shelfCardColor','shelfCardColorDark']){
    for(const value of [0,false,'','#FFF','ABCDEF','#1234567','#FFHH0000',{},['#ABCDEF']]){
      const damaged={...before,books:[],settings:{...before.settings,[field]:value}};
      const zip=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
      await expect(storage.restoreData(await readBackupArchive(zip))).rejects.toThrow('书架卡片背景颜色');
      expect(await storage.settings()).toMatchObject(local);
      expect(await storage.get('books',book.id)).toEqual(book);
    }
  }
});

it('rejects a damaged shelf shadow setting before replacing books, bookmarks or layout',async()=>{
  const before=await storage.backupData();
  for(const shelfCoverShadow of [null,0,'false',{},[]]){
    const damaged={...before,books:[],settings:{...before.settings,shelfCoverShadow}};
    const zip=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
    await expect(storage.restoreData(await readBackupArchive(zip))).rejects.toThrow('书架封面阴影');
    expect(await storage.get('books',book.id)).toEqual(book);
    expect(await storage.settings()).toMatchObject(local);
  }
});

it('rejects invalid small grid titles before replacing the library, bookmarks or settings',async()=>{
  const before=await storage.backupData();
  for(const shelfTitleSmallFont of [null,1,'false',{},[]]){
    const damaged={...before,books:[],settings:{...before.settings,shelfTitleSmallFont}};
    const archive=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
    await expect(storage.restoreData(await readBackupArchive(archive))).rejects.toThrow('网格小号标题');
    expect(await storage.settings()).toMatchObject(local);
    expect(await storage.get('books',book.id)).toEqual(book);
  }
});

it('refuses a non-boolean grid title alignment before restoring a ZIP over the library',async()=>{
  const before=await storage.backupData();
  for(const shelfTitleCenter of [null,0,'false',{},[]]){
    const damaged={...before,books:[],settings:{...before.settings,shelfTitleCenter}};
    const archive=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
    await expect(storage.restoreData(await readBackupArchive(archive))).rejects.toThrow('网格标题居中');
    expect(await storage.settings()).toMatchObject(local);
    expect(await storage.get('books',book.id)).toEqual(book);
  }
});

it('rejects damaged title limits in a ZIP before replacing books, bookmarks or layout',async()=>{
  const before=await storage.backupData();
  for(const shelfTitleMaxLines of [0,6,2.5,'2',null,false,[]]){
    const damaged={...before,books:[],settings:{...before.settings,shelfTitleMaxLines}};
    const archive=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
    await expect(storage.restoreData(await readBackupArchive(archive))).rejects.toThrow('标题最大行数');
    expect(await storage.get('books',book.id)).toEqual(book);
    expect(await storage.settings()).toMatchObject(local);
  }
});

it('rejects a non-boolean immersive grid preference before changing books, bookmarks or settings',async()=>{
  const before=await storage.backupData();
  for(const shelfGridImmersive of [null,1,'false',{},[]]){
    const damaged={...before,books:[],settings:{...before.settings,shelfGridImmersive}};
    const archive=zipSync({'legado-tauri.json':strToU8(JSON.stringify(damaged))});
    await expect(storage.restoreData(await readBackupArchive(archive))).rejects.toThrow('沉浸网格');
    expect(await storage.settings()).toMatchObject(local);
    expect(await storage.get('books',book.id)).toEqual(book);
  }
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
