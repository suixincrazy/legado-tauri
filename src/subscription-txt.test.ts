import 'fake-indexeddb/auto';
import {beforeEach,expect,it} from 'vitest';
import {parseRuleSubscriptionImport} from './rule-subscription-import';
import {subscriptionKey} from './source-subscriptions';
import {defaultTxtRules,parseTxtRules,mergeTxtRuleImport} from './txt-rules-engine';
import * as storage from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {newBook} from './model';

const entry={id:'9223372036854775807',name:'Public auto',url:'https://public.test/txt',type:3,customOrder:8,extra:{kept:true}};
const rule={id:94001,name:'Public TXT',rule:'^Chapter \\d+$',replacement:'',example:'Chapter 1',enable:true,serialNumber:0,remote:{kept:true}};
const old={...rule,rule:'^Old \\d+$',enable:false,serialNumber:91,local:{kept:true}},fresh={...rule,id:94002,name:'New TXT'};
const parse=(value:unknown)=>parseRuleSubscriptionImport(JSON.stringify(value),3);
const snapshot=async()=>({...await storage.backupData(),created:''});
beforeEach(async()=>{await storage.saveSourceSubscriptions([entry]);await storage.put('settings','txtTocRules',[old]);});
it.each([rule,[rule]])('detects TXT objects and arrays while preserving extension fields',value=>{expect(parse(value)).toEqual({type:'txt',items:[rule]});});
it('normalizes chapterRule alias into the new model, including nullable examples',()=>{
 const {rule:pattern,...fields}=rule;
 expect(parse({...fields,chapterRule:pattern,example:null,volumeRule:'^Volume'})).toEqual({type:'txt',items:[{...fields,rule:pattern,example:'',volumeRule:'^Volume'}]});
 expect(parse({...rule,chapterRule:pattern})).toEqual({type:'txt',items:[rule]});
});
it.each([
 [{...rule,sourceUrl:'https://public.test/rss'},'多种类型'],[{...rule,showRule:''},'多种类型'],
 [[rule,{themeName:'Theme'}],'混合类型'],[{...rule,chapterRule:'other'},'不一致'],
 [{...rule,name:' '},'名称'],[{...rule,rule:''},'正则'],[{...rule,rule:'['},'regular expression'],
 [{...rule,id:undefined},'ID'],[{...rule,id:'94001'},'ID'],[{...rule,id:9007199254740992},'ID'],[{...rule,id:1.5},'ID'],
 [{...rule,enable:'false'},'格式'],[{...rule,serialNumber:'1'},'格式'],[{...rule,replacement:3},'格式'],
 [{...rule,example:3},'格式'],[{...rule,volumeRule:3},'格式'],
])('rejects malformed or ambiguous TXT inputs %j',(value,error)=>{expect(()=>parse(value)).toThrow(error);});
it('rejects rounded long IDs before any data can be written',()=>{
 expect(()=>parseRuleSubscriptionImport('{"id":9223372036854775807,"name":"TXT","rule":"^Chapter"}',3)).toThrow('ID');
 expect(parse({...rule,id:-9007199254740991}).items[0]).toMatchObject({id:-9007199254740991});
});
it('deduplicates only equal IDs and retains same-name independent rules',()=>{
 expect(parse([rule,{...fresh,name:rule.name},{...rule,example:'Last'}])).toEqual({type:'txt',items:[{...rule,example:'Last'},{...fresh,name:rule.name}]});
});
it('keeps standalone ID generation and preserves fields through the shared parser',()=>{
 const {id:_id,...fields}=rule;
 expect(parseTxtRules(JSON.stringify(fields))[0]).toEqual({...fields,id:expect.any(Number)});
 expect(parseTxtRules(JSON.stringify(old))).toEqual([old]);
});
it('updates selected IDs atomically and preserves the latest local state and metadata',async()=>{
 const current={...old,serialNumber:99,local:{concurrent:true}},renamed={...entry,name:'Renamed',customOrder:19,extra:{concurrent:true}};
 await storage.put('settings','txtTocRules',[current]);await storage.saveSourceSubscriptions([renamed]);
 const before=await snapshot();
 const entries=await storage.importSubscribedRules(parse([rule,fresh,{...rule,id:94003}]),new Set(['94001','94002']),subscriptionKey(entry),true,entry);
 expect(await storage.preference('txtTocRules',[])).toEqual([{...current,rule:rule.rule},fresh]);
 expect(entries).toEqual([{...renamed,count:2,update:expect.any(Number),updated:expect.any(Number)}]);
 const after=await snapshot();expect({...after,managerPreferences:before.managerPreferences}).toEqual(before);
});
it('allows explicit remote enabled/order values and leaves unselected duplicates alone',()=>{
 const duplicate={...old,name:'Duplicate'};
 expect(mergeTxtRuleImport([old,duplicate],[rule,fresh],true,false)).toEqual({rules:[{...old,...rule},duplicate,fresh],count:2});
});
it('retains built-in rules on the first import and respects explicitly empty lists',async()=>{
 await storage.remove('settings','txtTocRules');
 await storage.importSubscribedRules(parse(fresh),new Set(['94002']),subscriptionKey(entry),true,entry);
 expect(await storage.preference('txtTocRules',[])).toEqual([...defaultTxtRules,fresh]);
 await storage.put('settings','txtTocRules',[]);
 await storage.importSubscribedRules(parse(fresh),new Set(['94002']),subscriptionKey(entry),true,entry);
 expect(await storage.preference('txtTocRules',[])).toEqual([fresh]);
});
it('counts actual selected writes when overwrite is off and rolls back all-skipped imports',async()=>{
 await storage.importSubscribedRules(parse([rule,fresh]),new Set(['94001','94002']),subscriptionKey(entry),true,entry,false);
 expect(await storage.preference('txtTocRules',[])).toEqual([old,fresh]);expect((await storage.sourceSubscriptions())[0].count).toBe(1);
 const before=await snapshot();
 await expect(storage.importSubscribedRules(parse(rule),new Set(['94001']),subscriptionKey(entry),true,entry,false)).rejects.toThrow('没有可导入');
 expect(await snapshot()).toEqual(before);
});
it.each(['deleted','url','type','js'] as const)('rejects stale subscription %s without partial writes',async change=>{
 await storage.saveSourceSubscriptions(change==='deleted'?[]:[{...entry,...change==='url'?{url:'https://public.test/changed'}:change==='type'?{type:1}:{js:'result'}}]);
 const before=await snapshot();await expect(storage.importSubscribedRules(parse(fresh),new Set(['94002']),subscriptionKey(entry),true,entry)).rejects.toThrow(change==='deleted'?'不存在':'变化');expect(await snapshot()).toEqual(before);
});
it('round-trips TXT rule state, fields and AUTO identity through the application ZIP',async()=>{
 await storage.importSubscribedRules(parse([rule,fresh]),new Set(['94001','94002']),subscriptionKey(entry),true,entry);
 const before=await snapshot(),archive=await createBackupArchive();await storage.put('settings','txtTocRules',[]);await storage.saveSourceSubscriptions([]);
 await storage.restoreData(await readBackupArchive(archive));expect(await snapshot()).toEqual(before);
});
it('restores all built-in rules including the empty-pattern fallback through the application ZIP',async()=>{
 await storage.put('settings','txtTocRules',defaultTxtRules);
 await storage.importSubscribedRules(parse(fresh),new Set(['94002']),subscriptionKey(entry),true,entry);
 const before=await snapshot(),archive=await createBackupArchive();await storage.put('settings','txtTocRules',[]);
 await storage.restoreData(await readBackupArchive(archive));expect(await snapshot()).toEqual(before);
 expect((await storage.preference('txtTocRules',defaultTxtRules)).find(rule=>rule.id===-100)?.rule).toBe('');
});

const volumeRule={...rule,rule:'^(?:Volume|Chapter) \\d+$',volumeRule:'^Volume'};
it('round-trips the volume pattern and readable chapter data through the app ZIP, with rules optional',async()=>{
 const entryBook={...newBook('Public volume','txt',[
   {title:'Volume 1',content:'',isVolume:true},{title:'Volume 1',content:'卷首文字'},{title:'Chapter 1',content:'正文'},
 ]),id:'public-volume',txtTocRuleId:volumeRule.id,rawText:'Volume 1\n卷首文字\nChapter 1\n正文',chapter:2,offset:.75,
   bookmarks:[{chapter:1,offset:.25,created:42,title:'卷首书签',bookText:'卷首文字'}],note:'笔记'};
 await storage.saveBook(entryBook);
 await storage.importSubscribedRules(parse(volumeRule),new Set([String(volumeRule.id)]),subscriptionKey(entry),true,entry);
 const rules=await storage.preference('txtTocRules',[]);
 expect(rules).toEqual([{...old,...volumeRule,enable:false,serialNumber:91}]);
 const full=await createBackupArchive(),withoutRules=await createBackupArchive({...defaultContent,rules:false});
 await storage.remove('books',entryBook.id);
 await storage.put('settings','txtTocRules',[fresh]);
 await storage.restoreData(await readBackupArchive(withoutRules));
 expect(await storage.get('books',entryBook.id)).toEqual(entryBook);
 expect(await storage.preference('txtTocRules',[])).toEqual([fresh]);
 await storage.remove('books',entryBook.id);
 await storage.restoreData(await readBackupArchive(full));
 expect(await storage.preference('txtTocRules',[])).toEqual(rules);
 expect(await storage.get('books',entryBook.id)).toEqual(entryBook);
});
it('rejects invalid volume data before replacing the current book or its rules',async()=>{
 const previous=await snapshot();
 const book=newBook('Public replacement','txt',[{title:'首章',content:'正文'}]);
 const next={...previous,books:[book],managerPreferences:{...previous.managerPreferences,txtTocRules:[{...volumeRule,volumeRule:'['}]}};
 await expect(storage.restoreData(next)).rejects.toThrow('分卷正则');
 expect(await snapshot()).toEqual(previous);
 await expect(storage.restoreData({...previous,books:[{...book,chapters:[{title:'卷',isVolume:'false'}]}]})).rejects.toThrow('分卷标记');
 expect(await snapshot()).toEqual(previous);
});
