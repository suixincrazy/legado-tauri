import 'fake-indexeddb/auto';
import {beforeEach,expect,it} from 'vitest';
import * as storage from './storage';
import {newBook,type Book,type Source} from './model';
const source:Source={bookSourceName:'Public speech source',bookSourceUrl:'https://speech.example.com'};
const makeBook=()=>({...newBook('Public speech','online',[{title:'Cached',content:'Keep'},{title:'Next',url:source.bookSourceUrl+'/chapter'}]),sourceUrl:source.bookSourceUrl,url:source.bookSourceUrl+'/book'});
beforeEach(async()=>{for(const book of await storage.all<Book>('books'))await storage.remove('books',book.id);await storage.put('sources',source.bookSourceUrl,source);await storage.remove('sourceState',source.bookSourceUrl);});
async function prepared(){const book=makeBook();await storage.saveBook(book);const [target]=await storage.sourceCheckTargets([source]);return {book,target,signal:new AbortController().signal};}
it('commits the chapter and its session together, retaining concurrent annotations and progress',async()=>{
  const {book,target,signal}=await prepared();await storage.saveBook({...book,note:'Concurrent note',offset:.7});
  const result=await storage.commitSpeechChapter(book,1,'Downloaded',target,{}, {token:{value:'Public'}},signal);
  expect(result).toMatchObject({note:'Concurrent note',offset:.7});expect(result.chapters[1].content).toBe('Downloaded');expect(await storage.sourceState(source.bookSourceUrl)).toEqual({token:{value:'Public'}});
});
it.each(['revision','session','book','chapter','removed','aborted'])('rejects stale %s without committing downloaded text or session',async mode=>{
  const {book,target}=await prepared(),controller=new AbortController();
  if(mode==='revision'){await storage.remove('sources',source.bookSourceUrl);await storage.put('sources',source.bookSourceUrl,source);}
  if(mode==='session')await storage.saveSourceState(source.bookSourceUrl,{token:{value:'New login'}});
  if(mode==='book')await storage.saveBook({...book,sourceUrl:'https://another.example.com'});
  if(mode==='chapter')await storage.saveBook({...book,chapters:book.chapters.map((row,i)=>i===1?{...row,content:'Concurrent edit'}:row)});
  if(mode==='removed')await storage.remove('books',book.id);
  if(mode==='aborted')controller.abort();
  const before=await storage.backupData();await expect(storage.commitSpeechChapter(book,1,'Stale',target,{}, {token:{value:'Stale'}},controller.signal)).rejects.toThrow();
  expect({...await storage.backupData(),created:before.created}).toEqual(before);
});
it('keeps an update through caching and cancellation, clearing it only on committed speech progress',async()=>{
  const {book,target,signal}=await prepared();
  await storage.saveBook({...book,hasNewChapters:true});
  const cached=await storage.commitSpeechChapter(book,1,'Downloaded',target,{}, {},signal);
  expect(cached.hasNewChapters).toBe(true);
  const anchor={position:19,indent:2,titleVisible:true};
  await expect(storage.saveSpeechPosition(book,1,anchor,()=>false)).rejects.toThrow('取消');
  expect(await storage.get('books',book.id)).toEqual(cached);
  const saved=await storage.saveSpeechPosition(book,1,anchor);
  expect(saved.hasNewChapters).toBeFalsy();
  expect(await storage.get('books',book.id)).toEqual(saved);
});
it('saves the paragraph anchor and restores its own cached chapter and progress',async()=>{
  const {book,target,signal}=await prepared();await storage.commitSpeechChapter(book,1,'Downloaded',target,{}, {},signal);
  const saved=await storage.saveSpeechPosition(book,1,{position:19,indent:2,titleVisible:true});expect(saved.chapters[1].content).toBe('Downloaded');
  const snapshot=await storage.backupData();await storage.saveBook(book);await storage.restoreData(snapshot);
  expect(await storage.get('books',book.id)).toEqual(saved);
});
