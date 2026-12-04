import 'fake-indexeddb/auto';
import {beforeEach,expect,it} from 'vitest';
import {parseRuleSubscriptionImport} from './rule-subscription-import';
import {subscriptionKey} from './source-subscriptions';
import {dayTheme,defaultThemes,mergeThemeImport,themeImportChanged} from './theme-model';
import * as storage from './storage';
import {createBackupArchive,readBackupArchive} from './backup-archive';

const entry={id:'9223372036854775807',name:'Public auto',url:'https://public.test/themes',type:3,customOrder:8,extra:{kept:true}};
const old={...dayTheme,themeName:'Public theme',extra:{kept:true}},theme={...dayTheme,themeName:old.themeName,primaryColor:'#123456',future:{remote:true}},fresh={...theme,themeName:'New theme'};
const parse=(v:unknown)=>parseRuleSubscriptionImport(JSON.stringify(v),3);
const snapshot=async()=>({...await storage.backupData(),created:''});
beforeEach(async()=>{await storage.saveSourceSubscriptions([entry]);await storage.put('settings','themeConfigs',[old]);});
it.each([theme,[theme]])('detects complete theme objects and arrays, preserving extension fields',value=>{expect(parse(value)).toEqual({type:'theme',items:[theme]});});
it.each([
 [{...theme,sourceUrl:'https://public.test/rss'},'多种类型'],[{...theme,showRule:''},'多种类型'],[{...theme,pattern:'x'},'多种类型'],
 [[theme,{sourceUrl:'https://public.test/rss'}],'混合类型'],[{...theme,themeName:''},'名称'],[{themeName:'Name only'},'颜色'],
 [{...theme,primaryColor:'red'},'颜色'],[{...theme,isNightTheme:'false'},'开关'],[{...theme,transparentNavBar:1},'开关'],
 [{...theme,backgroundImgPath:3},'背景'],[{...theme,backgroundImgBlur:26},'背景'],[{...theme,backgroundImgBlur:-1},'背景'],
])('rejects malformed and ambiguous theme content %j',(value,error)=>{expect(()=>parse(value)).toThrow(error);});
it('deduplicates by exact theme name at the first position with last content',()=>{
 expect(parse([theme,fresh,{...theme,primaryColor:'#654321'}])).toEqual({type:'theme',items:[{...theme,primaryColor:'#654321'},fresh]});
});
it('compares merged themes without key-order noise or dropping local extension fields',()=>{
 expect(themeImportChanged(old,{...dayTheme,themeName:old.themeName})).toBe(false);
 const ordered={...old,extra:{a:1,b:2}},reordered={...old,extra:{b:2,a:1}},array={...old,extra:[1,2]},reversed={...old,extra:[2,1]};
 expect(themeImportChanged(ordered,reordered)).toBe(false);
 expect(themeImportChanged(array,reversed)).toBe(true);
 expect(themeImportChanged(old,theme)).toBe(true);
});
it('keeps existing positions and counts only actual selected changes',()=>{
 const second={...old,themeName:'Second'};
 expect(mergeThemeImport([old,second],[theme,fresh])).toEqual({themes:[{...old,...theme},second,fresh],count:2});
 expect(mergeThemeImport([old,second],[theme,fresh],false)).toEqual({themes:[old,second,fresh],count:1});
 expect(mergeThemeImport([old],[{...dayTheme,themeName:old.themeName}])).toEqual({themes:[old],count:0});
});
it('atomically imports selected themes without activating them and preserves concurrent metadata',async()=>{
 const concurrent={...old,localExtra:{recent:true}},renamed={...entry,name:'Renamed',customOrder:19,extra:{concurrent:true}};
 await storage.put('settings','themeConfigs',[concurrent]);await storage.saveSourceSubscriptions([renamed]);
 const before=await snapshot();
 const entries=await storage.importSubscribedRules(parse([theme,fresh,{...theme,themeName:'Unselected'}]),new Set([theme.themeName,fresh.themeName]),subscriptionKey(entry),true,entry);
 expect(await storage.preference('themeConfigs',[])).toEqual([{...concurrent,...theme},fresh]);
 expect(entries).toEqual([{...renamed,count:2,update:expect.any(Number),updated:expect.any(Number)}]);
 const after=await snapshot();expect({...after,managerPreferences:before.managerPreferences}).toEqual(before);
});
it('retains all built-in themes when first saving a subscription and respects intentionally empty lists',async()=>{
 await storage.remove('settings','themeConfigs');await storage.importSubscribedRules(parse(fresh),new Set([fresh.themeName]),subscriptionKey(entry),true,entry);
 expect(await storage.preference('themeConfigs',[])).toEqual([...defaultThemes,fresh]);
 await storage.put('settings','themeConfigs',[]);await storage.importSubscribedRules(parse(fresh),new Set([fresh.themeName]),subscriptionKey(entry),true,entry);
 expect(await storage.preference('themeConfigs',[])).toEqual([fresh]);
});
it('skips same-name themes when overwrite is off and rolls back zero-change confirmations',async()=>{
 await storage.importSubscribedRules(parse([theme,fresh]),new Set([theme.themeName,fresh.themeName]),subscriptionKey(entry),true,entry,false);
 expect(await storage.preference('themeConfigs',[])).toEqual([old,fresh]);expect((await storage.sourceSubscriptions())[0].count).toBe(1);
 const before=await snapshot();await expect(storage.importSubscribedRules(parse(old),new Set([old.themeName]),subscriptionKey(entry),true,entry)).rejects.toThrow('没有可导入');expect(await snapshot()).toEqual(before);
});
it.each(['deleted','url','type','js'] as const)('rejects stale subscription %s and preserves the full snapshot',async change=>{
 await storage.saveSourceSubscriptions(change==='deleted'?[]:[{...entry,...change==='url'?{url:'https://public.test/changed'}:change==='type'?{type:1}:{js:'result'}}]);
 const before=await snapshot();await expect(storage.importSubscribedRules(parse(fresh),new Set([fresh.themeName]),subscriptionKey(entry),true,entry)).rejects.toThrow(change==='deleted'?'不存在':'变化');expect(await snapshot()).toEqual(before);
});
it('round-trips themes and stable AUTO identity through the application ZIP without activating a theme',async()=>{
 await storage.importSubscribedRules(parse([theme,fresh]),new Set([theme.themeName,fresh.themeName]),subscriptionKey(entry),true,entry);
 const before=await snapshot(),archive=await createBackupArchive();await storage.put('settings','themeConfigs',[]);await storage.saveSourceSubscriptions([]);
 await storage.restoreData(await readBackupArchive(archive));expect(await snapshot()).toEqual(before);
});
