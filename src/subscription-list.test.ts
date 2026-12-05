import 'fake-indexeddb/auto';
import {beforeEach,expect,it} from 'vitest';
import {filterSubscriptions,subscriptionKey,subscriptionSnapshot} from './source-subscriptions';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import {parseRuleSubscriptionImport} from './rule-subscription-import';

const first={id:'9223372036854775806',name:'Public Alpha',url:'https://public.test/Shared',type:3,customOrder:4,extra:{a:1,b:[2,3]}};
const sibling={...first,id:'9223372036854775807',name:'Public Beta',type:19,customOrder:8};
const hidden={id:9,name:'Hidden',url:'https://hidden.test',type:0,customOrder:12,js:'throw Error("never run")'};
const snapshot=async()=>({...await storage.backupData(),created:''});
beforeEach(async()=>{await storage.saveSourceSubscriptions([first,sibling,hidden]);});
it('searches only names and URLs without case sensitivity and keeps stable display order',()=>{
 expect(filterSubscriptions([hidden,sibling,first],' PUBLIC ')).toEqual([first,sibling]);
 expect(filterSubscriptions([hidden,sibling,first],'SHARED')).toEqual([first,sibling]);
 expect(filterSubscriptions([hidden,sibling,first],'alpha')).toEqual([first]);
 expect(filterSubscriptions([hidden,sibling,first],'  ')).toEqual([first,sibling,hidden]);
 expect(filterSubscriptions([first,sibling,hidden],'never run')).toEqual([]);
 expect(filterSubscriptions([first,sibling,hidden],'9223372036854775807')).toEqual([]);
});
it('deletes only exact requested identities inside the visible query and preserves all other data',async()=>{
 const before=await snapshot(),result=await storage.deleteSourceSubscriptions([first,hidden],'public');
 expect(result).toEqual({entries:[sibling,hidden],deletedKeys:[subscriptionKey(first)]});
 const after=await snapshot();expect({...after,managerPreferences:{...after.managerPreferences,sourceSubscriptions:[first,sibling,hidden]}}).toEqual(before);
});
it.each([{name:'Changed'}, {url:'https://changed.test'}, {type:1}, {customOrder:99}, {count:3,update:4}, {extra:{a:2,b:[2,3]}}])('preserves an entry changed after confirmation opened: %j',async patch=>{
 const changed={...first,...patch};await storage.saveSourceSubscriptions([changed,sibling,hidden]);const before=await snapshot();
 expect(await storage.deleteSourceSubscriptions([first])).toEqual({entries:[changed,sibling,hidden],deletedKeys:[]});expect(await snapshot()).toEqual(before);
});
it('counts actual deletion and preserves concurrent inserts, unselected edits and removed targets',async()=>{
 const added={...first,id:10,name:'Public new'},changed={...hidden,name:'Edited hidden'};
 await storage.saveSourceSubscriptions([first,changed,added]);
 expect(await storage.deleteSourceSubscriptions([first,sibling],'public')).toEqual({entries:[changed,added],deletedKeys:[subscriptionKey(first)]});
});
it('does not mistake JSON object key order for changed content but preserves array order',async()=>{
 const reordered={...first,extra:{b:[2,3],a:1}};expect(subscriptionSnapshot(reordered)).toBe(subscriptionSnapshot(first));
 await storage.saveSourceSubscriptions([reordered,sibling]);expect((await storage.deleteSourceSubscriptions([first])).deletedKeys).toEqual([subscriptionKey(first)]);
 await storage.saveSourceSubscriptions([{...first,extra:{a:1,b:[3,2]}},sibling]);expect((await storage.deleteSourceSubscriptions([first])).deletedKeys).toEqual([]);
});
it('keeps ambiguous duplicate identities and missing requests from deleting unrelated records',async()=>{
 const duplicate={...first,name:'Duplicate identity'};await storage.saveSourceSubscriptions([first,duplicate,sibling]);
 expect((await storage.deleteSourceSubscriptions([first])).deletedKeys).toEqual([]);
 expect((await storage.deleteSourceSubscriptions([{...first,id:'missing'}])).deletedKeys).toEqual([]);
 expect(await storage.sourceSubscriptions()).toEqual([first,duplicate,sibling]);
});
it('handles entries without IDs by type and URL while preserving same-URL siblings',async()=>{
 const a={name:'A',url:'https://public.test/shared',type:0},b={...a,name:'B',type:1};await storage.saveSourceSubscriptions([a,b]);
 expect(await storage.deleteSourceSubscriptions([a])).toEqual({entries:[b],deletedKeys:[subscriptionKey(a)]});
});
it('does not materialize migration state on a zero-delete confirmation',async()=>{
 await storage.remove('settings','sourceSubscriptionsVersion');const before=await snapshot();
 expect((await storage.deleteSourceSubscriptions([])).deletedKeys).toEqual([]);
 expect(await storage.preference('sourceSubscriptionsVersion',null)).toBeNull();expect(await snapshot()).toEqual(before);
});
it('serializes overlapping deletion requests without losing unrelated writes',async()=>{
 const results=await Promise.all([storage.deleteSourceSubscriptions([first,sibling]),storage.deleteSourceSubscriptions([sibling])]);
 expect(results.reduce((n,result)=>n+result.deletedKeys.length,0)).toBe(2);expect(await storage.sourceSubscriptions()).toEqual([hidden]);
});
it('rejects a pending import after its subscription was deleted without writing rules or resurrecting it',async()=>{
 await storage.deleteSourceSubscriptions([first]);const before=await snapshot();
 const source={bookSourceUrl:'https://public.test/import',bookSourceName:'New source'};
 await expect(storage.importSubscribedRules(parseRuleSubscriptionImport(JSON.stringify(source),3),new Set([source.bookSourceUrl]),subscriptionKey(first),true,first)).rejects.toThrow('不存在');
 expect(await snapshot()).toEqual(before);
});
it('preserves a subscription whose import committed while deletion confirmation was open',async()=>{
 const source={bookSourceUrl:'https://public.test/import',bookSourceName:'New source'};
 await storage.importSubscribedRules(parseRuleSubscriptionImport(JSON.stringify(source),3),new Set([source.bookSourceUrl]),subscriptionKey(first),true,first);
 const before=await snapshot();expect((await storage.deleteSourceSubscriptions([first])).deletedKeys).toEqual([]);expect(await snapshot()).toEqual(before);
});
it('restores deleted entries and every unrelated collection from the application own ZIP',async()=>{
 const before=await snapshot(),archive=await createBackupArchive();await storage.deleteSourceSubscriptions([first,sibling,hidden]);
 expect(await storage.sourceSubscriptions()).toEqual([]);await storage.restoreData(await readBackupArchive(archive));expect(await snapshot()).toEqual(before);
});
