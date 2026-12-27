import 'fake-indexeddb/auto';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {bookSourceCover,newBook,withEditedCover,type Book,type Source} from './model';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import * as storage from './storage';
import {loadOnlineBook} from './sources';
import {refreshLibraryCatalogs} from './library-catalog-update';

vi.mock('./sources',()=>({loadOnlineBook:vi.fn()}));
const url='https://catalog.test',source:Source={bookSourceUrl:url,bookSourceName:'Public'};
const fixture=(id:string):Book=>({
  ...newBook('Custom','online',[{title:'First',url:url+'/one',content:'Cached'},{title:'Second',url:url+'/two'}],'Author'),
  id,sourceUrl:url,url:url+'/'+id,cover:url+'/old.png',intro:'Old',note:'Keep',groups:['group'],offset:.35,
  bookmarks:[{chapter:1,offset:.6,title:'Remember',created:1}],variables:{edition:'public'}
});
const fresh=(id:string):Book=>({
  ...newBook('From source','online',[{title:'Second',url:url+'/two'},{title:'First renamed',url:url+'/one'},{title:'New',url:url+'/three'}],'Other'),
  url:url+'/'+id,sourceUrl:url,tocUrl:url+'/catalog',intro:'New intro',cover:url+'/fresh.png',category:'Updated',variables:{edition:'latest'}
});
const read=(id:string)=>storage.get<Book>('books',id);
const mockLoad=vi.mocked(loadOnlineBook);
async function run(books:Book[],controller=new AbortController()){
  for(const book of books)await storage.saveBook(book);
  return refreshLibraryCatalogs(books,[source],controller.signal,vi.fn());
}
beforeEach(async()=>{await storage.put('sources',url,source);});
afterEach(async()=>{
  mockLoad.mockReset();
  for(const b of await storage.all<Book>('books'))await storage.remove('books',b.id);
  await storage.remove('sourceState',url);
  await storage.remove('sources',url);
});

it('refreshes unread books and keeps custom identity, both covers and remapped reader data through a ZIP restore',async()=>{
  const request={...withEditedCover(fixture('a'),url+'/my.png'),persistedCoverUrl:'data:image/png;base64,AA=='};
  const local={...newBook('Custom','txt',[{title:'One',content:'Local'}]),id:'b'};
  const disabled={...fixture('c'),canUpdate:false};
  mockLoad.mockResolvedValue(fresh('a'));
  expect(await run([local,request,disabled])).toEqual({updated:1,skipped:2,failures:[],remaining:0});
  expect(mockLoad).toHaveBeenCalledTimes(1);
  expect(mockLoad.mock.calls[0][0]).toMatchObject({url:request.url,cover:url+'/old.png',variables:request.variables});
  const saved=(await read('a'))!;
  expect(saved).toMatchObject({id:'a',name:'Custom',author:'Author',intro:'New intro',category:'Updated',chapter:1,offset:.35,
    note:'Keep',groups:['group'],bookmarks:[{chapter:0,offset:.6}],cover:request.cover,persistedCoverUrl:request.persistedCoverUrl});
  expect(bookSourceCover(saved)).toBe(url+'/fresh.png');
  expect(saved.chapters.map(c=>c.content)).toEqual([undefined,'Cached',undefined]);
  expect(await read('b')).toEqual(local);expect(await read('c')).toEqual(disabled);
  const archive=await createBackupArchive();
  await storage.remove('books','a');
  await storage.restoreData(await readBackupArchive(archive));
  expect(await read('a')).toEqual(saved);
});
it('merges the latest in-flight edits, keeping reading progress and matching cached chapters by address',async()=>{
  const request=fixture('a');
  mockLoad.mockImplementationOnce(async()=>{
    const edited={...withEditedCover(request,url+'/chosen.png'),name:'Revised',author:'New author',intro:'Local edit',
      variables:{edition:'changed'},lastRead:42,chapter:1,offset:.9,note:'New note',groups:['new'],
      chapters:[request.chapters[0],{...request.chapters[1],content:'Edited'}]};
    await storage.saveBook(edited);
    return fresh('a');
  });
  expect((await run([request])).updated).toBe(1);
  expect(await read('a')).toMatchObject({name:'Revised',author:'New author',intro:'Local edit',variables:{edition:'changed'},
    chapter:0,offset:.9,lastRead:42,note:'New note',groups:['new'],cover:url+'/chosen.png',sourceCoverUrl:url+'/fresh.png',
    chapters:[{content:'Edited'},{content:'Cached'},{title:'New'}]});
});

it.each(['remove','switch','disable','move'])('skips books after a concurrent %s without committing temporary script state',async action=>{
  const request=fixture('a');
  const next=action==='remove'?undefined:{...request,...(action==='switch'?{sourceUrl:'https://other.test'}:
    action==='move'?{url:url+'/replacement'}:{canUpdate:false})};
  mockLoad.mockImplementationOnce(async(_book,_source,task)=>{
    task!.session!.state!.visited={value:'changed'};
    if(next)await storage.saveBook(next);else await storage.remove('books','a');
    return fresh('a');
  });
  expect(await run([request])).toEqual({updated:0,skipped:1,remaining:0,failures:[]});
  expect(await read('a')).toEqual(next);expect(await storage.sourceState(url)).toEqual({});
});

it('does not commit an obsolete source revision even if the new configuration looks identical',async()=>{
  const book=fixture('a');
  mockLoad.mockImplementationOnce(async()=>{
    await storage.remove('sources',url);await storage.put('sources',url,source);
    return fresh('a');
  });
  const results=await run([book]);
  expect(results.failures).toHaveLength(1);expect(String(results.failures[0].error)).toContain('书源已变化');
  expect(await read('a')).toEqual(book);
});

it('isolates missing or failing sources and empty catalogs, then updates the next book and its source state',async()=>{
  const missing={...fixture('missing'),sourceUrl:'https://missing.test'},empty=fixture('empty'),bad=fixture('bad');
  mockLoad.mockResolvedValueOnce({...fresh('empty'),chapters:[]}).mockRejectedValueOnce(new Error('offline'))
    .mockImplementationOnce(async(_book,_source,task)=>{
      task!.session!.state!.saved={value:'done'};return fresh('ok');
    });
  const summary=await run([missing,empty,bad,{...fixture('ok'),name:'',author:' '}]);
  expect(summary).toMatchObject({updated:1,skipped:0,remaining:0});
  expect(summary.failures.map(f=>f.book.id)).toEqual(['missing','empty','bad']);
  for(const row of [missing,empty,bad])expect(await read(row.id)).toEqual(row);
  expect(await read('ok')).toMatchObject({name:'From source',author:'Other',intro:'New intro'});
  expect(await storage.sourceState(url)).toEqual({saved:{value:'done'}});
});
it('counts a late response as unprocessed and stops the queue without rolling back a completed book',async()=>{
  const controller=new AbortController(),second=fixture('second'),last=fixture('last');
  mockLoad.mockResolvedValueOnce(fresh('first')).mockImplementationOnce(async(_book,_source,task)=>{
    expect(task?.signal).toBe(controller.signal);
    task!.session!.state!.temporary={value:'discard'};
    controller.abort();
    return fresh('second');
  });
  const summary=await run([fixture('first'),second,last,{...fixture('disabled'),canUpdate:false}],controller);
  expect(summary).toEqual({updated:1,skipped:1,failures:[],remaining:2});
  expect(mockLoad).toHaveBeenCalledTimes(2);
  expect(await read('first')).toMatchObject({intro:'New intro'});
  expect(await read('second')).toEqual(second);expect(await read('last')).toEqual(last);
  expect(await storage.sourceState(url)).toEqual({});
});

it('does not overwrite script data changed by another operation during the request',async()=>{
  const request=fixture('a');
  mockLoad.mockImplementationOnce(async(_book,_source,task)=>{
    task!.session!.state!.edition={value:'from request'};
    await storage.saveSourceState(url,{edition:{value:'more recent'}});
    return fresh('a');
  });
  const result=await run([request]);
  expect(result.failures).toHaveLength(1);
  expect(await storage.sourceState(url)).toEqual({edition:{value:'more recent'}});
  expect(await read('a')).toEqual(request);
});
