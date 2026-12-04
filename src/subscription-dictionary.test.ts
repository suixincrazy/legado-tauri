import 'fake-indexeddb/auto';
import {beforeEach,expect,it} from 'vitest';
import {parseRuleSubscriptionImport} from './rule-subscription-import';
import {subscriptionKey} from './source-subscriptions';
import {parseDictRules} from './dictionary';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive} from './backup-archive';

const entry={id:'9223372036854775807',name:'Public auto',url:'https://public.test/dictionaries',type:3,customOrder:8,extra:{kept:true}};
const rule={name:'Public dictionary',urlRule:'https://public.test/query?word={{key}}',showRule:'p@text',enabled:true,sortNumber:1,future:{remote:true}};
const old={...rule,urlRule:'https://public.test/old',enabled:false,sortNumber:91,localExtra:{kept:true}};
const fresh={...rule,name:'New dictionary'};
const parse=(value:unknown)=>parseRuleSubscriptionImport(JSON.stringify(value),3);
const snapshot=async()=>({...await storage.backupData(),created:''});
beforeEach(async()=>{await storage.saveSourceSubscriptions([entry]);await storage.put('settings','dictRules',[old]);});
it.each([rule,[rule]])('detects dictionary objects and homogeneous arrays with unknown fields',value=>{expect(parse(value)).toEqual({type:'dictionary',items:[rule]});});
it.each([
  [{...rule,sourceUrl:'https://public.test/rss'},'多种类型'],
  [{...rule,bookSourceUrl:'https://public.test/book'},'多种类型'],
  [{...rule,pattern:'x'},'多种类型'],
  [[rule,{sourceUrl:'https://public.test/rss'}],'混合类型'],
  [[rule,{name:'Unknown'}],'未识别'],
  [{...rule,name:''},'格式错误'],[{...rule,urlRule:0},'格式错误'],
  [{...rule,showRule:null},'格式错误'],[{...rule,enabled:'false'},'格式错误'],[{...rule,sortNumber:'1'},'格式错误'],
])('rejects invalid or ambiguous dictionary data %j',(value,error)=>{expect(()=>parse(value)).toThrow(error);});
it('deduplicates trimmed names at first position with the final data and supports empty display rules',()=>{
  expect(parse([{...rule,name:' Public dictionary '},fresh,{...rule,showRule:'',urlRule:'https://public.test/latest'}])).toEqual({type:'dictionary',items:[{...rule,showRule:'',urlRule:'https://public.test/latest'},fresh]});
});
it('retains optional dictionary defaults and unknown fields through the shared parser',()=>{
  expect(parseDictRules(JSON.stringify({name:'Public',urlRule:'https://public.test',future:{kept:true}}))).toEqual([{name:'Public',urlRule:'https://public.test',showRule:'',enabled:true,sortNumber:0,future:{kept:true}}]);
});
it('updates selected rules atomically, preserving latest local state and unrelated metadata',async()=>{
  const current={...old,sortNumber:99,localExtra:{concurrent:true}},renamed={...entry,name:'Renamed',customOrder:19,extra:{concurrent:true}};
  await storage.put('settings','dictRules',[current]);await storage.saveSourceSubscriptions([renamed]);
  const before=await snapshot();
  const entries=await storage.importSubscribedRules(parse([rule,fresh,{...rule,name:'Unselected'}]),new Set([rule.name,fresh.name]),subscriptionKey(entry),true,entry);
  expect(entries).toEqual([{...renamed,count:2,update:expect.any(Number),updated:expect.any(Number)}]);
  const dictionaries=await storage.preference('dictRules',[]);
  expect(dictionaries).toEqual([fresh,{...current,urlRule:rule.urlRule}]);
  const after=await snapshot();expect({...after,managerPreferences:before.managerPreferences}).toEqual(before);
});
it('allows explicit remote enabled/order values while retaining unknown local fields',async()=>{
  await storage.importSubscribedRules(parse(rule),new Set([rule.name]),subscriptionKey(entry),false,entry);
  expect(await storage.preference('dictRules',[])).toEqual([{...old,...rule}]);
});
it('skips existing names, records only actual writes, and rejects an empty update without changing dates',async()=>{
  const incoming=parse([rule,fresh]);await storage.importSubscribedRules(incoming,new Set([rule.name,fresh.name]),subscriptionKey(entry),true,entry,false);
  expect(await storage.preference('dictRules',[])).toEqual([fresh,old]);expect((await storage.sourceSubscriptions())[0].count).toBe(1);
  const before=await snapshot();await expect(storage.importSubscribedRules(incoming,new Set([rule.name]),subscriptionKey(entry),true,entry,false)).rejects.toThrow('没有可导入');expect(await snapshot()).toEqual(before);
});
it.each(['deleted','url','type','js'] as const)('rejects stale subscription %s and rolls back dictionaries',async change=>{
  await storage.saveSourceSubscriptions(change==='deleted'?[]:[{...entry,...change==='url'?{url:'https://public.test/changed'}:change==='type'?{type:1}:{js:'result'}}]);
  const before=await snapshot();await expect(storage.importSubscribedRules(parse(fresh),new Set([fresh.name]),subscriptionKey(entry),true,entry)).rejects.toThrow(change==='deleted'?'不存在':'变化');expect(await snapshot()).toEqual(before);
});
it('round-trips dictionary metadata, local state and stable AUTO identity through the application ZIP',async()=>{
  await storage.importSubscribedRules(parse([rule,fresh]),new Set([rule.name,fresh.name]),subscriptionKey(entry),true,entry);
  const before=await snapshot(),archive=await createBackupArchive();
  await storage.put('settings','dictRules',[]);await storage.saveSourceSubscriptions([]);
  await storage.restoreData(await readBackupArchive(archive));expect(await snapshot()).toEqual(before);
});
