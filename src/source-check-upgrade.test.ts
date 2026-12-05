import 'fake-indexeddb/auto';
import {openDB} from 'idb';
import {expect,it} from 'vitest';

it('upgrades the existing database without replacing source state or the history index',async()=>{
  const old=await openDB('legado-reader',5,{upgrade(db){for(const name of ['books','sources','settings','records','feeds','sourceState','backups','rssFavorites'])db.createObjectStore(name);db.createObjectStore('rssHistory').createIndex('readAt','readAt');}});
  const source={bookSourceUrl:'https://public.test',bookSourceName:'Existing',extra:{keep:true}},history={id:'kept',readAt:5},state={'cache:exploreInfo':{value:'{"Order":"New"}'}};
  await old.put('sources',source,source.bookSourceUrl);await old.put('rssHistory',history,history.id);await old.put('sourceState',state,source.bookSourceUrl);old.close();
  const storage=await import('./storage');expect(await storage.all('sources')).toEqual([source]);expect(await storage.sourceState(source.bookSourceUrl)).toEqual(state);
  const db=await openDB('legado-reader');expect(db.version).toBe(6);expect(await db.getAllFromIndex('rssHistory','readAt',5)).toEqual([history]);expect(await db.count('sourceRevisions')).toBe(0);db.close();
  const [target]=await storage.sourceCheckTargets([source]);expect(await storage.saveSourceCheck(target,{respondTime:1,checkResult:{status:'ok',time:1,message:'Passed',stages:[]}})).toBe(true);
});
