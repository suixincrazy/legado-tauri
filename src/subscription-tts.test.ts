import 'fake-indexeddb/auto';
import {beforeEach,expect,it} from 'vitest';
import {parseRuleSubscriptionImport} from './rule-subscription-import';
import {subscriptionKey} from './source-subscriptions';
import {HTTP_TTS_KEY,parseHttpTtsRules,preselectHttpTtsRule,mergeHttpTtsImport} from './http-tts-rules';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive,selectBackup,defaultContent} from './backup-archive';

const entry={id:'9223372036854775807',name:'Public auto',url:'https://public.test/tts',type:3,customOrder:8,extra:{kept:true}};
const rule={id:95001,name:'Public TTS',url:'https://public.test/speak?text={{speakText}}',lastUpdateTime:20,contentType:'audio/mpeg',speed:5,synthesisThreadCount:2,enabledCookieJar:false,remote:{kept:true}};
const old={...rule,url:'https://public.test/old',lastUpdateTime:10,local:{kept:true}},fresh={...rule,id:95002,name:'New TTS'};
const parse=(value:unknown)=>parseRuleSubscriptionImport(JSON.stringify(value),3);
const snapshot=async()=>({...await storage.backupData(),created:''});
beforeEach(async()=>{await storage.saveSourceSubscriptions([entry]);await storage.put('settings',HTTP_TTS_KEY,[old]);});
it.each([rule,[rule]])('detects homogeneous HTTP TTS definitions %j',value=>{expect(parse(value)).toEqual({type:'tts',items:[rule]});});
it('preserves catalog drafts, nullable fields and opaque scripts without executing them',()=>{
 const value={...rule,header:'{"User-Agent":"test"}',loginUi:[{name:'Public'}],jsLib:'throw Error("must not run")',loginUrl:null,loginCheckJs:'result',speed:null,enabledCookieJar:null,speakers:[{id:'voice',emotions:[{name:'calm'}]}],future:{value:[1,2]}};
 expect(parse(value)).toEqual({type:'tts',items:[value]});
});
it.each([
 [{...rule,id:undefined},'ID'],[{...rule,id:'95001'},'ID'],[{...rule,id:1.5},'ID'],[{...rule,id:9007199254740992},'ID'],
 [{...rule,name:' '},'名称'],[{...rule,url:[]},'URL'],[{...rule,url:' '},'URL'],
 [{...rule,lastUpdateTime:-1},'更新时间'],[{...rule,lastUpdateTime:'20'},'更新时间'],[{...rule,lastUpdateTime:1.1},'更新时间'],[{...rule,lastUpdateTime:9007199254740992},'更新时间'],
 [{...rule,speed:81},'语速'],[{...rule,speed:-1},'语速'],[{...rule,speed:'5'},'语速'],[{...rule,synthesisThreadCount:0},'并发'],[{...rule,synthesisThreadCount:9},'并发'],
 [{...rule,header:{}},'可选字段'],[{...rule,loginUi:{}},'可选字段'],[{...rule,enabledCookieJar:'false'},'可选字段'],[{...rule,jsLib:[]},'可选字段'],
 [{...rule,rule:'^Chapter'},'多种类型'],[{...rule,showRule:'p@text'},'多种类型'],[[rule,{sourceUrl:'https://public.test/rss'}],'混合类型'],
])('rejects invalid or ambiguous definitions %j',(value,error)=>{expect(()=>parse(value)).toThrow(error);});
it('defaults missing update time deterministically and rejects rounded long IDs',()=>{
 const {lastUpdateTime:_time,...value}=rule;
 expect(parse(value)).toEqual({type:'tts',items:[{...value,lastUpdateTime:0}]});
 expect(()=>parseRuleSubscriptionImport('{"id":9223372036854775807,"name":"TTS","url":"https://public.test/tts"}',3)).toThrow('ID');
 expect(parse({...rule,id:-9007199254740991}).items[0]).toMatchObject({id:-9007199254740991});
});
it('deduplicates by ID with first position and last content, keeping independent same names',()=>{
 expect(parse([rule,{...fresh,name:rule.name},{...rule,lastUpdateTime:30}])).toEqual({type:'tts',items:[{...rule,lastUpdateTime:30},{...fresh,name:rule.name}]});
});
it('preselects only new IDs or strictly newer timestamps',()=>{
 expect(preselectHttpTtsRule(undefined,rule)).toBe(true);expect(preselectHttpTtsRule(old,rule)).toBe(true);
 expect(preselectHttpTtsRule(rule,{...rule,url:'https://changed.test'})).toBe(false);
 expect(preselectHttpTtsRule(rule,old)).toBe(false);
});
it('atomically preserves live metadata, extension fields, reading state and system speech settings',async()=>{
 const current={...old,local:{concurrent:true}},renamed={...entry,name:'Renamed',customOrder:19,extra:{concurrent:true}};
 await storage.put('settings',HTTP_TTS_KEY,[current]);await storage.saveSourceSubscriptions([renamed]);
 await storage.put('settings','speechSettings',{engine:'system-public',rate:1.5,followSystem:false});
 const before=await snapshot();
 const entries=await storage.importSubscribedRules(parse([rule,fresh,{...rule,id:95003}]),new Set(['95001','95002']),subscriptionKey(entry),true,entry);
 expect(await storage.preference(HTTP_TTS_KEY,[])).toEqual([{...current,...rule},fresh]);
 expect(entries).toEqual([{...renamed,count:2,update:expect.any(Number),updated:expect.any(Number)}]);
 const after=await snapshot();expect({...after,managerPreferences:before.managerPreferences}).toEqual(before);
 expect({...after.managerPreferences,[HTTP_TTS_KEY]:before.managerPreferences[HTTP_TTS_KEY],sourceSubscriptions:before.managerPreferences.sourceSubscriptions}).toEqual(before.managerPreferences);
});
it('counts only actual writes and preserves first position, duplicate local entries and omitted extensions',()=>{
 const duplicate={...old,name:'Local duplicate'};
 expect(mergeHttpTtsImport([old,duplicate],[rule,fresh])).toEqual({rules:[{...old,...rule},duplicate,fresh],count:2});
 expect(mergeHttpTtsImport([{...rule,local:{x:1}}],[rule])).toEqual({rules:[{...rule,local:{x:1}}],count:0});
 expect(mergeHttpTtsImport([{...rule,remote:{a:1,b:2}}],[{...rule,remote:{b:2,a:1}}]).count).toBe(0);
 expect(mergeHttpTtsImport([old],[rule,fresh],false)).toEqual({rules:[old,fresh],count:1});
});
it('accepts explicitly selected older definitions without auto activation',async()=>{
 await storage.put('settings',HTTP_TTS_KEY,[rule]);
 await storage.importSubscribedRules(parse(old),new Set(['95001']),subscriptionKey(entry),true,entry);
 expect(await storage.preference(HTTP_TTS_KEY,[])).toEqual([old]);
});
it('rolls back all-skipped or unchanged confirmations including subscription timestamps',async()=>{
 await storage.importSubscribedRules(parse([rule,fresh]),new Set(['95001','95002']),subscriptionKey(entry),true,entry,false);
 expect(await storage.preference(HTTP_TTS_KEY,[])).toEqual([old,fresh]);expect((await storage.sourceSubscriptions())[0].count).toBe(1);
 const before=await snapshot();
 for(const [value,selected,overwrite] of [[rule,new Set(['95001']),false],[fresh,new Set(['95002']),true],[rule,new Set<string>(),true]] as const){
  await expect(storage.importSubscribedRules(parse(value),selected,subscriptionKey(entry),true,entry,overwrite)).rejects.toThrow('没有可导入');expect(await snapshot()).toEqual(before);
 }
});
it.each(['deleted','url','type','js'] as const)('rejects stale subscription %s without partial writes',async change=>{
 await storage.saveSourceSubscriptions(change==='deleted'?[]:[{...entry,...change==='url'?{url:'https://public.test/changed'}:change==='type'?{type:1}:{js:'result'}}]);
 const before=await snapshot();await expect(storage.importSubscribedRules(parse(fresh),new Set(['95002']),subscriptionKey(entry),true,entry)).rejects.toThrow(change==='deleted'?'不存在':'变化');expect(await snapshot()).toEqual(before);
});
it('restores its own ZIP including extension fields and an explicitly empty rule list',async()=>{
 await storage.importSubscribedRules(parse([rule,fresh]),new Set(['95001','95002']),subscriptionKey(entry),true,entry);
 const before=await snapshot(),archive=await createBackupArchive();await storage.put('settings',HTTP_TTS_KEY,[]);await storage.saveSourceSubscriptions([]);
 await storage.restoreData(await readBackupArchive(archive));expect(await snapshot()).toEqual(before);
 const empty={...await storage.backupData(),managerPreferences:{...before.managerPreferences,[HTTP_TTS_KEY]:[]}};await storage.restoreData(empty);expect(await storage.preference(HTTP_TTS_KEY,[rule])).toEqual([]);
});
it('validates all HTTP TTS backup rows before any collection is restored',async()=>{
 const before=await snapshot(),invalid={...before,managerPreferences:{...before.managerPreferences,[HTTP_TTS_KEY]:[rule,{...fresh,id:'unsafe'}]}};
 await expect(storage.restoreData(invalid)).rejects.toThrow('ID');expect(await snapshot()).toEqual(before);
 expect(parseHttpTtsRules('[]')).toEqual([]);
});
it('includes HTTP definitions in rules-only backups and excludes them when rules are off',async()=>{
 const before=await storage.backupData();
 expect(selectBackup(before,{...defaultContent,settings:false}).managerPreferences[HTTP_TTS_KEY]).toEqual([old]);
 expect(selectBackup(before,{...defaultContent,rules:false}).managerPreferences).not.toHaveProperty(HTTP_TTS_KEY);
});
it('deletes only the selected ID using current storage and preserves concurrent rules and speech',async()=>{
 await storage.put('settings',HTTP_TTS_KEY,[old,fresh]);const before=await snapshot();
 expect(await storage.removeHttpTtsRule(old.id)).toEqual([fresh]);
 const after=await snapshot();expect({...after,managerPreferences:{...after.managerPreferences,[HTTP_TTS_KEY]:[old,fresh]}}).toEqual(before);
});
