import 'fake-indexeddb/auto';
import {strToU8,zipSync} from 'fflate';
import {beforeEach,expect,it} from 'vitest';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {newBook} from './model';
import * as storage from './storage';

const defaults={underlineMode:'off',underlineWidth:1,underlineDistance:4,underlineBodyEnabled:true,underlineTitleEnabled:true,underlineColor:''};
const custom={underlineMode:'double-dashed',underlineWidth:2.5,underlineDistance:7.5,underlineBodyEnabled:true,underlineTitleEnabled:false,underlineColor:'#3aBfC0'};
const local={underlineMode:'wavy',underlineWidth:0,underlineDistance:30,underlineBodyEnabled:false,underlineTitleEnabled:true,underlineColor:''};
const book={...newBook('山行','txt',[{title:'出发',content:'清晨登山。'},{title:'登高',content:'远处青山。'}],'示例作者'),
  id:'story',chapter:1,offset:.45,note:'读书笔记',bookmarks:[{chapter:1,offset:.25,title:'登高',created:1}],
  highlights:[{time:2,bookUrl:'story',chapterUrl:'chapter-2',bookName:'山行',bookAuthor:'示例作者',chapterIndex:1,
    chapterName:'登高',layoutTitleLength:3,chapterPos:5,chapterPosEnd:7,bookText:'青山',note:'局部高亮',
    style:JSON.stringify({underline:{kind:'WAVY',width:2,distance:0,color:0xff335577}})}]};
const archive=(snapshot:unknown)=>readBackupArchive(zipSync({'legado-tauri.json':strToU8(JSON.stringify(snapshot))}));

beforeEach(async()=>{
  await storage.put('books',book.id,book);
  await storage.put('settings','reader',custom);
});

it('defaults old installations and older app ZIPs to no underline without losing existing data',async()=>{
  const previous={fontSize:24,titleAlign:'center'};
  await storage.put('settings','reader',previous);
  expect(await storage.settings()).toMatchObject({...previous,...defaults});
  const old=await archive({...await storage.backupData(),settings:previous});
  await storage.put('settings','reader',custom);
  await storage.restoreData(old);
  expect(await storage.settings()).toMatchObject({...previous,...defaults});
  expect(await storage.get('books',book.id)).toEqual(book);
});

it('round-trips reader underlines independently of bookmarks, progress and local highlight strokes',async()=>{
  const full=await readBackupArchive(await createBackupArchive());
  expect(full.settings).toMatchObject(custom);
  await storage.put('settings','reader',local);
  await storage.remove('books',book.id);
  await storage.restoreData(full,['reader']);
  expect(await storage.settings()).toMatchObject(local);
  expect(await storage.get('books',book.id)).toEqual(book);
  await storage.restoreData(full);
  expect(await storage.get('settings','reader')).toMatchObject(custom);
  expect(await storage.get('books',book.id)).toEqual(book);
});

it('keeps excluded reading settings and restores underlines when annotations are excluded',async()=>{
  const noSettings=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  const noMarks=await readBackupArchive(await createBackupArchive({...defaultContent,annotations:false}));
  expect(noSettings.settings).not.toHaveProperty('underlineMode');
  await storage.put('settings','reader',local);
  await storage.restoreData(noSettings);
  expect(await storage.settings()).toMatchObject(local);
  await storage.restoreData(noMarks);
  expect(await storage.settings()).toMatchObject(custom);
  expect(await storage.get('books',book.id)).toEqual(book);
});

it('retains every line style, both range endpoints, zero width and following text color',async()=>{
  const snapshot=await storage.backupData();
  for(const [index,underlineMode] of ['off','solid','dashed','dotted','double','wavy','double-dashed'].entries()){
    const settings={...local,underlineMode,underlineWidth:index%2?10:0,underlineDistance:index%2?0:30};
    await storage.restoreData({...snapshot,settings});
    expect(await storage.settings()).toMatchObject(settings);
  }
});

it('recovers only invalid local fields and exports a restorable ZIP',async()=>{
  await storage.put('settings','reader',{...custom,underlineWidth:NaN,underlineDistance:Infinity,underlineColor:'red',underlineBodyEnabled:0});
  const valid={...defaults,underlineMode:custom.underlineMode,underlineTitleEnabled:false};
  expect(await storage.settings()).toMatchObject(valid);
  const saved=await readBackupArchive(await createBackupArchive());
  expect(saved.settings).toMatchObject(valid);
  await storage.restoreData(saved);
  expect(await storage.get('settings','reader')).toMatchObject(valid);
});

it('rejects malformed ZIP settings before replacing preferences, annotations or books',async()=>{
  const snapshot=await storage.backupData();
  const invalid={underlineMode:[null,1,'unknown'],underlineWidth:[-0.5,10.5,'1'],underlineDistance:[-1,31,null],
    underlineBodyEnabled:[1,'false'],underlineTitleEnabled:[null,0],underlineColor:[null,'#123','#abcdef00','ABCDEF','#xyz123',['#123456']]};
  for(const [key,values] of Object.entries(invalid))for(const value of values){
    const damaged={...snapshot,settings:{...local,[key]:value},books:[{...book,chapter:0,offset:0,note:'',highlights:[],bookmarks:[]}]};
    await expect(storage.restoreData(await archive(damaged))).rejects.toThrow('下划线设置损坏');
    expect(await storage.get('settings','reader')).toEqual(custom);
    expect(await storage.get('books',book.id)).toEqual(book);
  }
});
