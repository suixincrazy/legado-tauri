import 'fake-indexeddb/auto';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {GROUP_COVER_BYTES,prepareGroupCover,validateGroupCover} from './group-cover';
import * as storage from './storage';
import {newBook,type BookGroup} from './model';
import {createBackupArchive,readBackupArchive,defaultContent,selectBackup} from './backup-archive';

const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='),v=>v.charCodeAt(0));
const data='data:image/png;base64,'+btoa(String.fromCharCode(...png));
const group=(id:string,cover?:string):BookGroup=>({id,name:id,order:0,show:true,enableRefresh:true,...(cover!==undefined?{cover}:{})});
function imageResult(width=72,height=96,error=false,hang=false){
  class TestImage {
    naturalWidth=width;naturalHeight=height;onload:(()=>void)|null=null;onerror:(()=>void)|null=null;
    set src(value:string){if(value&&!hang)queueMicrotask(()=>error?this.onerror?.():this.onload?.());}
  }
  vi.stubGlobal('Image',TestImage);
}
beforeEach(async()=>{const db=await openDB('legado-reader');for(const store of db.objectStoreNames)await db.clear(store);db.close();});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
it('retains the exact selected PNG bytes after successful decoding',async()=>{
  imageResult();expect(await prepareGroupCover(png)).toBe(data);expect(()=>validateGroupCover(data)).not.toThrow();
});
it('rejects empty, oversized, unsupported and mismatched content',async()=>{
  imageResult();await expect(prepareGroupCover(new Uint8Array())).rejects.toThrow('非空');await expect(prepareGroupCover(new Uint8Array(GROUP_COVER_BYTES+1))).rejects.toThrow('5 MB');
  await expect(prepareGroupCover(new TextEncoder().encode('<svg/>'))).rejects.toThrow('PNG');expect(()=>validateGroupCover(data.replace('image/png','image/jpeg'))).toThrow('不符');
});
it('rejects decode errors and images outside the pixel limit without accepting the file',async()=>{
  imageResult(4097,1);await expect(prepareGroupCover(png)).rejects.toThrow('4096');imageResult(1,4097);await expect(prepareGroupCover(png)).rejects.toThrow('4096');imageResult(0,0);await expect(prepareGroupCover(png)).rejects.toThrow('4096');
  imageResult(72,96,true);await expect(prepareGroupCover(png)).rejects.toThrow('无法读取');
});
it('settles an interrupted decode and clears its timeout',async()=>{
  vi.useFakeTimers();imageResult(72,96,false,true);const controller=new AbortController(),pending=prepareGroupCover(png,controller.signal),assertion=expect(pending).rejects.toMatchObject({name:'AbortError'});controller.abort();await assertion;expect(vi.getTimerCount()).toBe(0);
});
it('times out a decoder that never completes and rejects an already cancelled request',async()=>{
  vi.useFakeTimers();imageResult(72,96,false,true);const pending=prepareGroupCover(png),assertion=expect(pending).rejects.toThrow('超时');await vi.advanceTimersByTimeAsync(15000);await assertion;expect(vi.getTimerCount()).toBe(0);
  const controller=new AbortController();controller.abort();await expect(prepareGroupCover(png,controller.signal)).rejects.toMatchObject({name:'AbortError'});
});
it('does not accept remote URLs, SVG, malformed base64 or arbitrary metadata as a stored cover',()=>{
  for(const value of ['https://example.test/cover.png','data:image/svg+xml;base64,PHN2Zy8+','data:image/png;base64,%%%','data:image/png;base64,abcd=',123,null,{},'x'.repeat(GROUP_COVER_BYTES*2)])expect(()=>validateGroupCover(value)).toThrow();
  expect(()=>validateGroupCover(undefined)).not.toThrow();expect(()=>validateGroupCover('')).not.toThrow();
});
it('round trips own group covers in JSON and ZIP while preserving complete books and records',async()=>{
  const book={...newBook('Protected','txt',[{title:'Keep',content:'Exact public body'}]),offset:.4,groups:['one'],bookmarks:[{chapter:0,offset:.2,title:'Keep',created:1}]},record={id:'public-record',bookId:book.id,bookName:book.name,chapter:'Keep',started:1,seconds:17.25};
  const groups=[{...group('one',data),future:{keep:true}},group('two')];await storage.put('books',book.id,book);await storage.put('records',record.id,record);await storage.put('settings','bookGroups',groups);
  const before=await storage.backupData(),archive=await readBackupArchive(await createBackupArchive());expect(archive.managerPreferences.bookGroups).toEqual(groups);
  await storage.put('settings','bookGroups',[group('one','')]);await storage.restoreData(archive);expect(await storage.preference('bookGroups',[])).toEqual(groups);expect(await storage.all('books')).toEqual([book]);expect(await storage.all('records')).toEqual([record]);
  const after=await storage.backupData();expect({...after,created:before.created}).toEqual(before);
});
it('omits group pictures when covers are excluded without mutating source preferences',async()=>{
  const groups=[group('one',data),group('two','')];await storage.put('settings','bookGroups',groups);const before=await storage.backupData();const selected=selectBackup(before,{...defaultContent,covers:false});
  expect(selected.managerPreferences.bookGroups).toEqual([group('one'),group('two')]);expect(before.managerPreferences.bookGroups).toEqual(groups);expect(await storage.preference('bookGroups',[])).toEqual(groups);
  const archive=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false}));expect(archive.managerPreferences.bookGroups).toEqual([group('one'),group('two')]);
  expect(selectBackup(before,{...defaultContent,bookshelf:false}).managerPreferences.bookGroups).toBeUndefined();
});
it('keeps local covers by id when ignored, without leaking a different group image to a new group',async()=>{
  const groups=[group('one',data),group('empty'),group('two','')];await storage.put('settings','bookGroups',groups);const raw=await storage.backupData();raw.managerPreferences.bookGroups=[{...group('one',''),name:'Renamed',order:4},group('empty',data),group('new',data),group('two',data)];
  await storage.restoreData(raw,['covers']);expect(await storage.preference('bookGroups',[])).toEqual([{...raw.managerPreferences.bookGroups[0],cover:data},group('empty'),group('new'),group('two','')]);expect(raw.managerPreferences.bookGroups[0].cover).toBe('');
});
it('restores group metadata from a cover-excluded ZIP while keeping local covers',async()=>{
  await storage.put('settings','bookGroups',[group('one',data)]);const raw=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false}));await storage.put('settings','bookGroups',[{...group('one',data),name:'Changed'}]);
  await storage.restoreData(raw);expect(await storage.preference('bookGroups',[])).toEqual([group('one',data)]);
});
it('removes a saved cover on a full restore and rejects invalid cover data before any database writes',async()=>{
  const book=newBook('Protected','txt',[]);await storage.put('books',book.id,book);await storage.put('settings','bookGroups',[group('one',data)]);const raw=await storage.backupData();raw.managerPreferences.bookGroups=[group('one','')];await storage.restoreData(raw);expect(await storage.preference<BookGroup[]>('bookGroups',[])).toEqual([group('one','')]);
  const before=await storage.backupData();raw.books[0].name='Must not write';raw.managerPreferences.bookGroups=[group('one','https://fixture.test/image.png')];await expect(storage.restoreData(raw)).rejects.toThrow('封面');const after=await storage.backupData();expect({...after,created:before.created}).toEqual(before);
});
