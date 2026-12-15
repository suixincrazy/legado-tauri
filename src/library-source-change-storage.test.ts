import 'fake-indexeddb/auto';
import {expect,it} from 'vitest';
import {DEFAULT_SETTINGS,newBook,type Book} from './model';
import {changeLibrarySources} from './library-source-change';
import {get,put,remove,restoreData,saveBook,saveSources,settings} from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

const source={bookSourceUrl:'https://target.test',bookSourceName:'公开源',mainJs:`
  function search(){return [{name:'公开书',author:'甲',bookUrl:'/new'}]}
  function getBookInfo(){return {tocUrl:'/toc/list'}}
  function getChapters(){return [{title:'第二章',url:'2'},{title:'第一章',url:'1'}]}`};
const previous={...newBook('公开书','online',[{title:'第一章',content:'旧正文'},{title:'第二章'}],'甲'),
  sourceUrl:'https://old.test',url:'https://old.test/old',chapter:1,offset:.35,groups:['fiction'],
  note:'备注',bookmarks:[{chapter:0,offset:.3,created:123,title:'书签'}]};
const signal=new AbortController().signal;

it('rejects stale or cancelled source changes without overwriting a newer edit or reviving a deleted book',async()=>{
  const replacement={...previous,sourceUrl:source.bookSourceUrl};
  const change={previous,source,signal};
  await saveSources([source]);
  await saveBook({...previous,note:'新备注'});
  await expect(saveBook(replacement,change)).rejects.toThrow('书籍已变化');
  expect((await get<Book>('books',previous.id))?.note).toBe('新备注');
  await saveBook(previous);
  await saveSources([{...source,enabled:false}]);
  await expect(saveBook(replacement,change)).rejects.toThrow('目标书源已变化');
  await saveSources([source]);
  const stop=new AbortController();
  const pending=saveBook(replacement,{...change,signal:stop.signal});
  stop.abort();
  await expect(pending).rejects.toMatchObject({name:'AbortError'});
  expect(await get('books',previous.id)).toEqual(previous);
  await remove('books',previous.id);
  await expect(saveBook(replacement,change)).rejects.toThrow('书籍已变化');
  expect(await get('books',previous.id)).toBeUndefined();
});

it('round-trips the replaced catalog, reader positions and delay through the current ZIP format',async()=>{
  await saveBook(previous);await saveSources([source]);
  const result=await changeLibrarySources([previous],source,0,signal,async(book,change)=>{await saveBook(book,change);},()=>{});
  expect(result).toEqual({changed:1,skipped:0,failures:[],remaining:0});
  await put('settings','reader',{...DEFAULT_SETTINGS,batchChangeSourceDelay:9999});
  const archive=await readBackupArchive(await createBackupArchive(defaultContent));
  await saveBook(previous);await put('settings','reader',DEFAULT_SETTINGS);
  await restoreData(archive);
  const book=await get<Book>('books',previous.id);
  expect(book).toMatchObject({chapter:0,offset:.35,sourceUrl:source.bookSourceUrl,url:'https://target.test/new',
    tocUrl:'https://target.test/toc/list',groups:['fiction'],note:'备注',bookmarks:[{chapter:1,offset:.3,title:'书签'}]});
  expect(book?.chapters[1].url).toBe('https://target.test/toc/1');
  expect(book?.chapters[1].content).toBeUndefined();
  expect((await settings()).batchChangeSourceDelay).toBe(9999);
  const older={...archive.settings};delete older.batchChangeSourceDelay;
  await restoreData({...archive,settings:older});
  await expect(restoreData({...archive,settings:{...archive.settings,batchChangeSourceDelay:-1}})).rejects.toThrow('换源间隔');
  expect((await settings()).batchChangeSourceDelay).toBe(9999);
});
