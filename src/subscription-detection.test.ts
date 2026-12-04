import 'fake-indexeddb/auto';
import {beforeEach,expect,it} from 'vitest';
import {parseRuleSubscriptionImport} from './rule-subscription-import';
import {canUpdateSubscription,subscriptionKey} from './source-subscriptions';
import * as storage from './storage';

const subscription={id:'9223372036854775807',name:'Auto',url:'https://public.test/subscription',type:3,customOrder:8,future:{kept:true}};
const book={bookSourceName:'Public book',bookSourceUrl:'https://public.test/book',ruleSearch:{bookList:'.book'},future:{kept:true}};
const rss={sourceName:'Public RSS',sourceUrl:'https://public.test/rss',future:{kept:true}};
const replacement={id:500,name:'Public replacement',pattern:'a',replacement:'b',isRegex:false,future:{kept:true}};
beforeEach(async()=>{await storage.saveSourceSubscriptions([subscription]);});

it.each([[0,book],[1,rss],[2,replacement]] as const)('detects type %s for both object and array inputs, preserving unknown fields',(type,item)=>{
  for(const value of [item,[item]]){
    const parsed=parseRuleSubscriptionImport(JSON.stringify(value),3);
    expect(parsed.type).toBe(type);expect(parsed.items).toHaveLength(1);expect(parsed.items[0]).toMatchObject(item);
  }
});
it.each([
  [[], '空列表'], [[book,rss],'混合类型'], [[rss,replacement],'混合类型'],
  [{...book,...rss},'多种类型'], [{...rss,...replacement},'多种类型'],
  [{unknownName:'Unknown'},'未识别'], [[book,{name:'Unknown'}],'未识别'],
  [[null],'JSON'], [['https://public.test/rss'],'JSON'],
])('rejects unsupported, ambiguous or mixed auto content %j',(value,message)=>{
  expect(()=>parseRuleSubscriptionImport(JSON.stringify(value),3)).toThrow(message);
});
it('validates the detected type and replacement IDs instead of accepting marker presence alone',()=>{
  for(const value of [{bookSourceUrl:'x'},{sourceUrl:7},{name:'Rule',pattern:'a'},{...replacement,id:'9223372036854775807'}])expect(()=>parseRuleSubscriptionImport(JSON.stringify(value),3)).toThrow();
  expect(()=>parseRuleSubscriptionImport('{',3)).toThrow();
});
it('deduplicates a homogeneous payload by identity while keeping first position and last data',()=>{
  expect(parseRuleSubscriptionImport(JSON.stringify([rss,{...rss,sourceUrl:'other'}, {...rss,sourceName:'Latest'}]),3)).toEqual({type:1,items:[{...rss,sourceName:'Latest'},{...rss,sourceUrl:'other'}]});
});
it('enables HTTP auto subscriptions without enabling scripted or unknown variants',()=>{
  expect(canUpdateSubscription(subscription)).toBe(true);
  expect(canUpdateSubscription({...subscription,js:'result'})).toBe(false);
  expect(canUpdateSubscription({...subscription,url:'@js:result'})).toBe(false);
  expect(canUpdateSubscription({...subscription,type:18})).toBe(false);
});
it('commits selected book sources and the actual import count atomically, retaining AUTO and concurrent metadata',async()=>{
  const old={...book,enabled:false,enabledExplore:false,bookSourceGroup:'Local',customOrder:91};
  await storage.saveSources([old]);
  const sibling={...subscription,id:12,type:1},renamed={...subscription,name:'Local name',customOrder:19,future:{kept:true,extra:true}};
  await storage.saveSourceSubscriptions([sibling,renamed]);
  const incoming=parseRuleSubscriptionImport(JSON.stringify([{...book,enabled:true,customOrder:0},{...book,bookSourceUrl:'https://public.test/new'}]),3);
  const entries=await storage.importSubscribedRules(incoming,new Set([book.bookSourceUrl,'https://public.test/new']),subscriptionKey(subscription),true,subscription,false);
  expect(entries[0]).toEqual(sibling);expect(entries[1]).toMatchObject({...renamed,type:3,count:1,updated:expect.any(Number)});
  expect((await storage.all('sources')).find((v:any)=>v.bookSourceUrl===book.bookSourceUrl)).toEqual(old);
  expect((await storage.all('sources')).find((v:any)=>v.bookSourceUrl==='https://public.test/new')).toMatchObject({...book,bookSourceUrl:'https://public.test/new'});
});
it('preserves existing book enable states, groups and order during explicit updates',async()=>{
  const old={...book,enabled:false,enabledExplore:false,bookSourceGroup:'Local',customOrder:91};await storage.saveSources([old]);
  await storage.importSubscribedRules(parseRuleSubscriptionImport(JSON.stringify({...book,enabled:true,bookSourceGroup:'Remote',customOrder:0,searchUrl:'/new'}),3),new Set([book.bookSourceUrl]),subscriptionKey(subscription),true,subscription);
  expect((await storage.all('sources')).find((v:any)=>v.bookSourceUrl===book.bookSourceUrl)).toMatchObject({...old,searchUrl:'/new'});
  expect((await storage.sourceSubscriptions())[0]).toMatchObject({...subscription,type:3,count:1});
});
it.each(['deleted','url','type','js'] as const)('rejects changed subscription %s before writing any rules or dates',async change=>{
  const edited=change==='deleted'?[]:[{...subscription,...change==='url'?{url:'https://public.test/changed'}:change==='type'?{type:1}:{js:'result'}}];
  await storage.saveSourceSubscriptions(edited);const before=await storage.backupData();
  await expect(storage.importSubscribedRules(parseRuleSubscriptionImport(JSON.stringify(rss),3),new Set([rss.sourceUrl]),subscriptionKey(subscription),true,subscription)).rejects.toThrow(change==='deleted'?'不存在':'变化');
  const after=await storage.backupData();expect({...after,created:''}).toEqual({...before,created:''});
});
it('does not record a successful import when all selections are skipped',async()=>{
  await storage.saveSources([book]);const before=await storage.backupData();
  await expect(storage.importSubscribedRules(parseRuleSubscriptionImport(JSON.stringify(book),3),new Set([book.bookSourceUrl]),subscriptionKey(subscription),true,subscription,false)).rejects.toThrow('没有可导入');
  const after=await storage.backupData();expect({...after,created:''}).toEqual({...before,created:''});
});
