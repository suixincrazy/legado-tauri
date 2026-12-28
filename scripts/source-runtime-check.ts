import {SourceRuntime} from '../src/source-runtime';
import {initializeRssRuntime,rssRuntimeSource} from '../src/rss-request';
import {createRssSession} from '../src/rss-session';
import {rssImageUrl} from '../src/rss-presentation';
import {rssRichContent} from '../src/rss-rich-content';
import {parseRuleSubscriptionImport} from '../src/rule-subscription-import';
import {deleteSourceSubscriptions,importBookSourcesWithSubscription,importSubscribedRules,renumberSourceSubscriptions,reorderSourceSubscriptions,saveSourceSubscription,saveSourceSubscriptions,sourceSubscriptions,backupData,all,put,remove,preference,restoreData} from '../src/storage';
import {filterSubscriptions,sortedSubscriptions,SUBSCRIPTION_ERRORS,subscriptionKey} from '../src/source-subscriptions';
import {dayTheme,defaultThemes} from '../src/theme-model';
import {HTTP_TTS_KEY,preselectHttpTtsRule} from '../src/http-tts-rules';
import {defaultTxtRules} from '../src/txt-rules-engine';
import {checkSearchCancellation,checkRuntimeTransportCancellation} from './search-cancellation-check';
import {checkDiscoveryCache} from './discovery-cache-check';
import {checkDiscoveryFastScroll} from './discovery-fast-scroll-check';
import {checkSourceChecks} from './source-check-check';
import {checkSourceDebugger} from './source-debugger-check';
import {checkSourceOptions} from './source-check-options-check';
import {checkSourceKeyword} from './source-keyword-check';
import {checkSourceConcurrency} from './source-concurrency-check';
import {checkSourceQuickMode} from './source-quick-mode-check';
import {checkSourceAnnotations} from './source-check-annotations-check';
import {checkSearchRelevance} from './search-relevance-check';
import {checkSearchIndicators} from './search-indicators-check';
import {checkShelfRecent} from './shelf-recent-check';
import {checkShelfFastScroll} from './shelf-fast-scroll-check';
import {checkShelfTagContent} from './shelf-tag-check';
import {checkLibraryCatalogUpdate,checkLibraryCoverPersistence,checkLibraryCoverRestore,checkLibraryGroupFilter,checkLibraryGroupManager,checkLibrarySourceChange,checkLibraryInterval,checkLibraryTitleDetail} from './library-interval-check';
import {checkSearchSourceResults} from './search-source-results-check';
import {checkSearchHistory} from './search-history-check';
import {checkSearchResultsClear} from './search-results-clear-check';
import {checkSearchSourceLayout} from './search-source-layout-check';
import {checkSearchResultPreview} from './search-result-preview-check';
import {checkSearchPreviewActions} from './search-preview-actions-check';
import {checkSearchEmptyRecovery} from './search-empty-recovery-check';
import {checkSearchScope} from './search-scope-check';

function equal(actual:unknown,expected:unknown){
  const ordered=(value:any):any=>Array.isArray(value)?value.map(ordered):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,ordered(value[key])])):value;
  if(JSON.stringify(ordered(actual))!==JSON.stringify(ordered(expected)))throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}

async function runSourceRuntimeCheck(scenario:string){
  if(scenario==='shelf-recent')return checkShelfRecent();
  if(scenario==='shelf-fast-scroll')return checkShelfFastScroll();
  if(scenario==='shelf-tag-content'||scenario==='shelf-tag-colors')return checkShelfTagContent(scenario);
  if(scenario==='library-interval')return checkLibraryInterval();
  if(scenario==='library-group-filter')return checkLibraryGroupFilter();
  if(scenario==='library-group-manager')return checkLibraryGroupManager();
  if(scenario==='library-catalog-update')return checkLibraryCatalogUpdate();
  if(scenario==='library-source-change')return checkLibrarySourceChange();
  if(scenario==='library-cover-persistence')return checkLibraryCoverPersistence();
  if(scenario==='library-cover-restore')return checkLibraryCoverRestore();
  if(scenario==='library-source-cover-restore')return checkLibraryCoverRestore(true);
  if(scenario==='library-title-detail')return checkLibraryTitleDetail();
  if(scenario==='search-indicators')return checkSearchIndicators();
  if(scenario==='search-source-results')return checkSearchSourceResults();
  if(scenario==='search-history')return checkSearchHistory();
  if(scenario==='search-results-clear')return checkSearchResultsClear();
  if(scenario==='search-source-layout')return checkSearchSourceLayout();
  if(scenario==='search-result-preview')return checkSearchResultPreview();
  if(scenario==='search-preview-actions')return checkSearchPreviewActions();
  if(scenario==='search-empty-recovery')return checkSearchEmptyRecovery();
  if(scenario==='search-scope')return checkSearchScope();
  if(scenario==='search-relevance')return checkSearchRelevance();
  if(scenario==='source-check-annotations')return checkSourceAnnotations();
  if(scenario==='source-quick-mode')return checkSourceQuickMode();
  if(scenario==='source-concurrency')return checkSourceConcurrency();
  if(scenario==='source-keyword')return checkSourceKeyword();
  if(scenario==='source-check-options')return checkSourceOptions();
  if(scenario==='source-debugger')return checkSourceDebugger();
  if(scenario==='source-check')return checkSourceChecks();
  if(scenario==='discovery-cache')return checkDiscoveryCache();
  if(scenario==='discovery-fast-scroll')return checkDiscoveryFastScroll();
  if(scenario==='book-search-cancel')return checkSearchCancellation();
  if(scenario==='book-transport-cancel')return checkRuntimeTransportCancellation();
  if(scenario==='initialization-loop'){
    for(let i=0;i<80;i++){
      const vm=new SourceRuntime({bookSourceUrl:'https://example.com',bookSourceName:'Public fixture'},{ephemeral:{state:{}}});
      let phase='initialize';
      try{await vm.initialize();phase='evaluate';equal(await vm.evaluate('1+1'),2);}
      catch(error){throw new Error(`Runtime ${i} ${phase}: ${String(error)}`);}
      finally{await vm.close();}
    }
    return {scenario,passed:true};
  }
  if(scenario==='subscription-edit')return runSubscriptionEditCheck();
  if(scenario==='subscription-list')return runSubscriptionListCheck();
  if(scenario==='subscription-tts')return runSubscriptionTtsCheck();
  if(scenario==='subscription-txt')return runSubscriptionTxtCheck();
  if(scenario==='subscription-theme')return runSubscriptionThemeCheck();
  if(scenario==='subscription-dictionary')return runSubscriptionDictionaryCheck();
  if(scenario==='subscription-detection')return runSubscriptionDetectionCheck();
  if(scenario==='rss-rich-content')return runRssRichContentCheck();
  if(scenario==='rss-presentation')return runRssPresentationCheck();
  if(scenario.startsWith('rss-session'))return runRssSessionCheck(scenario);
  if(scenario.startsWith('rss-library'))return runRssLibraryCheck(scenario);
  const controller=new AbortController(),requests:string[]=[],events:string[]=[];
  const vm=new SourceRuntime({bookSourceUrl:'https://example.com',bookSourceName:'Public fixture'},
    {ephemeral:{state:{}},timeoutMs:50,trace:{phase:'search',signal:controller.signal,onEvent:event=>events.push(event.type)}},
    async request=>{
      requests.push(request.url);
      if(scenario==='cancel')await new Promise<void>(resolve=>setTimeout(()=>{controller.abort();resolve();},10));
      return {url:request.url,body:'Public response',status:200};
    });
  try{
    await vm.initialize();
    equal(await vm.evaluate('1+1'),2);
    if(scenario==='execution'){
      const request=await vm.makeRequest('/page?number={{page}}');
      equal(request.url,'https://example.com/page?number=1');equal(request.method,'GET');
      equal(await vm.rule('<p>Public text</p>','p@text'),'Public text');
      equal(await vm.evaluate('java.ajax("https://example.com/public")'),'Public response');
      equal(requests,['https://example.com/public']);
      equal(await vm.evaluate('cache.put("probe","session"); cache.get("probe")'),'session');
    }else if(scenario==='timeout'){
      let error='';
      try{await vm.evaluate('while(true){}');}catch(cause){error=String(cause);}
      if(!error.includes('interrupted'))throw new Error('Unbounded script did not time out: '+error);
      equal(await vm.evaluate('6*7'),42);
    }else if(scenario==='cancel'){
      let cancelled=false;
      try{await vm.evaluate('java.ajax("https://example.com/public")');}catch(cause){cancelled=cause instanceof Error&&cause.name==='AbortError';}
      if(!cancelled)throw new Error('Request cancellation did not reject with AbortError');
      equal(requests,['https://example.com/public']);
      equal(events,[]);
    }else throw new Error('Unknown runtime check');
    return {scenario,passed:true};
  }finally{await vm.close();}
}

async function runSubscriptionEditCheck(){
  const original=await backupData();
  try{
    const first={id:'9223372036854775806',name:'Shared Alpha',url:'https://example.com/shared',type:0,customOrder:4,autoUpdate:true,updateInterval:6,silentUpdate:false,js:'result',extra:{kept:true}};
    const second={id:'9223372036854775807',name:'Future Shared',url:'https://example.com/shared',type:19,customOrder:8,autoUpdate:true,updateInterval:12,silentUpdate:true,extra:{unknown:true}};
    const third={id:30,name:'Gamma',url:'https://example.com/gamma',type:2,customOrder:15,autoUpdate:false,updateInterval:0,silentUpdate:false};
    await saveSourceSubscriptions([first,second,third]);
    const beforeNoop=await backupData();
    const noop=await saveSourceSubscription(first,{...first});
    equal(noop.changed,false);
    equal({...await backupData(),created:''},{...beforeNoop,created:''});
    const created=await saveSourceSubscription(null,{name:'Created',url:'https://example.com/created',type:3,autoUpdate:true,updateInterval:24,silentUpdate:true},900);
    equal(created.changed,true);equal(created.entries.length,4);equal(created.entries[3].customOrder,16);
    const concurrentFirst={...first,autoUpdate:true,updateInterval:18,silentUpdate:true},sibling={id:88,name:'Concurrent',url:'https://example.com/concurrent',type:3,customOrder:20};
    await saveSourceSubscriptions([concurrentFirst,second,third,created.entries[3],sibling]);
    const merged=await saveSourceSubscription(first,{...first,name:'Merged Alpha'});
    equal(merged.changed,true);
    equal(merged.entries[0],{...concurrentFirst,name:'Merged Alpha'});
    equal(merged.entries.length,5);
    const afterMerge=await backupData();
    let conflictError='';
    try{await saveSourceSubscription(first,{...first,name:'Conflicting Alpha'});}catch(cause){conflictError=String(cause);}
    if(!conflictError.includes(SUBSCRIPTION_ERRORS.editConflict))throw new Error('Expected editConflict, got: '+conflictError);
    const baseAutoInterval={...merged.entries[0],autoUpdate:true,updateInterval:0,silentUpdate:false};
    await saveSourceSubscriptions([baseAutoInterval,...merged.entries.slice(1)]);
    await saveSourceSubscriptions([{...baseAutoInterval,autoUpdate:false},...merged.entries.slice(1)]);
    let intervalInvariantError='';
    try{await saveSourceSubscription(baseAutoInterval,{...baseAutoInterval,updateInterval:36});}catch(cause){intervalInvariantError=String(cause);}
    if(!intervalInvariantError.includes(SUBSCRIPTION_ERRORS.editConflict))throw new Error('Expected interval invariant editConflict, got: '+intervalInvariantError);
    const baseAutoSilent={...merged.entries[0],autoUpdate:true,updateInterval:6,silentUpdate:false};
    await saveSourceSubscriptions([baseAutoSilent,...merged.entries.slice(1)]);
    await saveSourceSubscriptions([{...baseAutoSilent,silentUpdate:true},...merged.entries.slice(1)]);
    let silentInvariantError='';
    try{await saveSourceSubscription(baseAutoSilent,{...baseAutoSilent,autoUpdate:false,updateInterval:0});}catch(cause){silentInvariantError=String(cause);}
    if(!silentInvariantError.includes(SUBSCRIPTION_ERRORS.editConflict))throw new Error('Expected silent invariant editConflict, got: '+silentInvariantError);
    await saveSourceSubscriptions(afterMerge.managerPreferences.sourceSubscriptions);
    const latestOrder=sortedSubscriptions(await sourceSubscriptions()).map(subscriptionKey);
    const moved=await reorderSourceSubscriptions(subscriptionKey(second),subscriptionKey(third),true,latestOrder);
    equal(moved.changed,true);
    let staleOrderError='';
    try{await reorderSourceSubscriptions(subscriptionKey(third),subscriptionKey(second),true,latestOrder);}catch(cause){staleOrderError=String(cause);}
    if(!staleOrderError.includes(SUBSCRIPTION_ERRORS.orderConflict))throw new Error('Expected orderConflict, got: '+staleOrderError);
    const renumbered=await renumberSourceSubscriptions(sortedSubscriptions(moved.entries).map(subscriptionKey));
    if(renumbered.changedCount<=0)throw new Error('Expected positive renumber count');
    const idempotent=await renumberSourceSubscriptions(sortedSubscriptions(renumbered.entries).map(subscriptionKey));
    equal(idempotent.changedCount,0);
    const imported=await importBookSourcesWithSubscription([{bookSourceUrl:'https://example.com/atomic-src',bookSourceName:'Atomic Source'}],new Set(['https://example.com/atomic-src']),true,true,'https://example.com/atomic-sub','',1234);
    equal(imported.count,1);
    equal((await all<any>('sources')).some(row=>row.bookSourceUrl==='https://example.com/atomic-src'),true);
    equal((await sourceSubscriptions()).some(row=>row.url==='https://example.com/atomic-sub'&&row.count===1),true);
    const roundtrip=await backupData();
    await saveSourceSubscriptions([]);
    await restoreData(roundtrip);
    const restored=await sourceSubscriptions();
    equal(restored.find(row=>row.id==='9223372036854775806')?.extra,{kept:true});
    equal(restored.find(row=>row.id==='9223372036854775807')?.type,19);
    return {scenario:'subscription-edit',passed:true};
  }finally{
    await remove('sources','https://example.com/atomic-src');
    if(original.managerPreferences.sourceSubscriptions===undefined)await remove('settings','sourceSubscriptions');
    if(original.managerPreferences.sourceSubscriptionsVersion===undefined)await remove('settings','sourceSubscriptionsVersion');
    await restoreData(original);
  }
}

async function runSubscriptionListCheck(){
  const first={id:'9223372036854775806',name:'Public Alpha',url:'https://example.com/shared',type:3,customOrder:1,extra:{kept:true}};
  const second={...first,id:'9223372036854775807',name:'Public Beta',customOrder:2},hidden={...first,id:3,name:'Hidden',url:'https://hidden.test',customOrder:3};
  await saveSourceSubscriptions([first,second,hidden]);const original=await backupData();
  equal(filterSubscriptions([hidden,second,first],'PUBLIC'),[first,second]);equal(filterSubscriptions([first,second,hidden],'SHARED'),[first,second]);
  equal((await deleteSourceSubscriptions([])).deletedKeys,[]);equal({...await backupData(),created:''},{...original,created:''});
  const changed={...second,extra:{kept:false}},added={...first,id:4,name:'Public Added'};await saveSourceSubscriptions([first,changed,hidden,added]);
  const before=await backupData(),result=await deleteSourceSubscriptions([first,second,hidden],'Public');equal(result.deletedKeys,[subscriptionKey(first)]);equal(result.entries,[changed,hidden,added]);
  const after=await backupData();equal({...after,created:'',managerPreferences:{...after.managerPreferences,sourceSubscriptions:before.managerPreferences.sourceSubscriptions}},{...before,created:''});
  let rejected=false;const incoming=parseRuleSubscriptionImport('{"name":"Pending dictionary","urlRule":"https://example.com/dict","showRule":"p@text"}',3);
  try{await importSubscribedRules(incoming,new Set(['Pending dictionary']),subscriptionKey(first),true,first);}catch{rejected=true;}
  equal(rejected,true);equal({...await backupData(),created:''},{...after,created:''});
  await saveSourceSubscriptions([]);await restoreData(original);equal({...await backupData(),created:''},{...original,created:''});
  return {scenario:'subscription-list',passed:true};
}

async function runSubscriptionTtsCheck(){
  const entry={id:'9223372036854775807',url:'https://example.com/tts',type:3,extra:{kept:true}};
  const old={id:95001,name:'Public TTS',url:'https://example.com/old',lastUpdateTime:1,local:{kept:true}},incoming={id:95001,name:'Public TTS',url:'https://example.com/speak?text={{speakText}}',lastUpdateTime:2,remote:{kept:true}},fresh={...incoming,id:95002,name:'New TTS'};
  await saveSourceSubscriptions([entry]);await put('settings',HTTP_TTS_KEY,[old]);
  await put('settings','speechSettings',{engine:'system-public',rate:1.5,followSystem:false});
  const original=await backupData(),data=parseRuleSubscriptionImport(JSON.stringify([incoming,fresh]),3);equal(data.type,'tts');
  equal(preselectHttpTtsRule(old,incoming),true);equal(preselectHttpTtsRule(incoming,{...incoming,url:'https://example.com/different'}),false);
  await importSubscribedRules(data,new Set(['95001','95002']),subscriptionKey(entry),true,entry);
  equal(await preference(HTTP_TTS_KEY,[]),[{...old,...incoming},fresh]);equal((await backupData()).settings,original.settings);equal(await preference('speechSettings',{}),original.managerPreferences.speechSettings);
  equal((await sourceSubscriptions())[0].type,3);equal((await sourceSubscriptions())[0].count,2);equal((await sourceSubscriptions())[0].id,entry.id);
  const backup=await backupData(),before={...backup,created:''};await put('settings',HTTP_TTS_KEY,[]);await saveSourceSubscriptions([]);await restoreData(backup);equal({...await backupData(),created:''},before);
  let skipped=false;try{await importSubscribedRules(data,new Set(['95001']),subscriptionKey(entry),true,entry,false);}catch{skipped=true;}
  equal(skipped,true);equal({...await backupData(),created:''},before);
  let rejected=false;try{parseRuleSubscriptionImport('{"id":9223372036854775807,"name":"TTS","url":"https://example.com/speak"}',3);}catch{rejected=true;}
  equal(rejected,true);equal({...await backupData(),created:''},before);
  return {scenario:'subscription-tts',passed:true};
}

async function runSubscriptionTxtCheck(){
  const entry={id:'9223372036854775807',url:'https://example.com/txt',type:3,extra:{kept:true}};
  const old={id:94001,name:'Public TXT',rule:'^Old',replacement:'',example:'',enable:false,serialNumber:91,local:{kept:true}};
  const incoming={...old,rule:'^Chapter',enable:true,serialNumber:0,remote:{kept:true}},fresh={...incoming,id:94002,name:'New TXT'};
  await saveSourceSubscriptions([entry]);await put('settings','txtTocRules',[...defaultTxtRules,old]);
  const beforeSettings=(await backupData()).settings,data=parseRuleSubscriptionImport(JSON.stringify([incoming,fresh]),3);equal(data.type,'txt');
  await importSubscribedRules(data,new Set(['94001','94002']),subscriptionKey(entry),true,entry);
  equal(await preference('txtTocRules',[]),[...defaultTxtRules,{...old,rule:incoming.rule,remote:incoming.remote},fresh]);equal((await backupData()).settings,beforeSettings);
  equal((await sourceSubscriptions())[0].type,3);equal((await sourceSubscriptions())[0].count,2);equal((await sourceSubscriptions())[0].id,entry.id);
  const backup=await backupData(),before={...backup,created:''};
  await put('settings','txtTocRules',[]);await saveSourceSubscriptions([]);await restoreData(backup);equal({...await backupData(),created:''},before);
  let skipped=false;try{await importSubscribedRules(data,new Set(['94001']),subscriptionKey(entry),true,entry,false);}catch{skipped=true;}
  equal(skipped,true);equal({...await backupData(),created:''},before);
  let rejected=false;try{parseRuleSubscriptionImport('{"id":9223372036854775807,"name":"TXT","rule":"^Chapter"}',3);}catch{rejected=true;}
  equal(rejected,true);equal({...await backupData(),created:''},before);
  return {scenario:'subscription-txt',passed:true};
}

async function runSubscriptionThemeCheck(){
  const entry={id:'9223372036854775807',url:'https://example.com/themes',type:3,extra:{kept:true}};
  const old={...dayTheme,themeName:'Public theme',extra:{kept:true}},incoming={...dayTheme,themeName:old.themeName,primaryColor:'#123456',future:{remote:true}},fresh={...incoming,themeName:'New theme'};
  await saveSourceSubscriptions([entry]);await put('settings','themeConfigs',[...defaultThemes,old]);
  const beforeSettings=(await backupData()).settings,data=parseRuleSubscriptionImport(JSON.stringify([incoming,fresh]),3);equal(data.type,'theme');
  await importSubscribedRules(data,new Set([old.themeName,fresh.themeName]),subscriptionKey(entry),true,entry);
  equal(await preference('themeConfigs',[]),[...defaultThemes,{...old,...incoming},fresh]);equal((await backupData()).settings,beforeSettings);
  equal((await sourceSubscriptions())[0].type,3);equal((await sourceSubscriptions())[0].count,2);equal((await sourceSubscriptions())[0].id,entry.id);
  const backup=await backupData(),before={...backup,created:''};
  await put('settings','themeConfigs',[]);await saveSourceSubscriptions([]);await restoreData(backup);equal({...await backupData(),created:''},before);
  let unchanged=false;try{await importSubscribedRules(data,new Set([old.themeName]),subscriptionKey(entry),true,entry);}catch{unchanged=true;}
  equal(unchanged,true);equal({...await backupData(),created:''},before);
  return {scenario:'subscription-theme',passed:true};
}

async function runSubscriptionDictionaryCheck(){
  const entry={id:'9223372036854775807',url:'https://example.com/dictionaries',type:3,extra:{kept:true}};
  const old={name:'Public dictionary',urlRule:'https://example.com/old',showRule:'',enabled:false,sortNumber:91,extra:{kept:true}};
  const incoming={name:old.name,urlRule:'https://example.com/new',showRule:'p@text',enabled:true,sortNumber:0,remote:{kept:true}},fresh={...incoming,name:'New dictionary'};
  await saveSourceSubscriptions([entry]);await put('settings','dictRules',[old]);
  const data=parseRuleSubscriptionImport(JSON.stringify([incoming,fresh]),3);equal(data.type,'dictionary');
  await importSubscribedRules(data,new Set([old.name,fresh.name]),subscriptionKey(entry),true,entry);
  equal(await preference('dictRules',[]),[fresh,{...old,urlRule:incoming.urlRule,showRule:incoming.showRule,remote:incoming.remote}]);
  equal((await sourceSubscriptions())[0].type,3);equal((await sourceSubscriptions())[0].count,2);equal((await sourceSubscriptions())[0].id,entry.id);
  const backup=await backupData(),before={...backup,created:''};
  await put('settings','dictRules',[]);await saveSourceSubscriptions([]);await restoreData(backup);
  equal({...await backupData(),created:''},before);
  let skipped=false;try{await importSubscribedRules(data,new Set([old.name]),subscriptionKey(entry),true,entry,false);}catch{skipped=true;}
  equal(skipped,true);equal({...await backupData(),created:''},before);
  return {scenario:'subscription-dictionary',passed:true};
}

async function runSubscriptionDetectionCheck(){
  const entry={id:'9223372036854775807',url:'https://example.com/auto',type:3,name:'Public auto',customOrder:8,extra:{kept:true}};
  await saveSourceSubscriptions([entry]);
  const values=[{bookSourceName:'Public',bookSourceUrl:'https://example.com/book'},{sourceName:'Public',sourceUrl:'https://example.com/feed'},{id:93,name:'Public',pattern:'a',replacement:'b',isRegex:false}];
  for(const [type,value] of values.entries()){
    const data=parseRuleSubscriptionImport(JSON.stringify(value),3);equal(data.type,type);
    const key=data.type===0?data.items[0].bookSourceUrl:data.type===1?data.items[0].sourceUrl:data.type==='dictionary'?data.items[0].name:data.type==='theme'?data.items[0].themeName:String(data.items[0].id);
    await importSubscribedRules(data,new Set([key]),subscriptionKey(entry),true,entry);
    equal((await sourceSubscriptions())[0].type,3);equal((await sourceSubscriptions())[0].count,1);
  }
  equal((await all<any>('sources')).find(row=>row.bookSourceUrl===values[0].bookSourceUrl)?.bookSourceName,'Public');
  equal((await all<any>('feeds')).find(row=>row.url===values[1].sourceUrl)?.name,'Public');
  const before=await backupData();let mixed=false;
  try{parseRuleSubscriptionImport(JSON.stringify(values),3);}catch{mixed=true;}equal(mixed,true);
  equal({...await backupData(),created:''},{...before,created:''});
  await saveSourceSubscriptions([]);let stale=false;
  try{await importSubscribedRules(parseRuleSubscriptionImport(JSON.stringify(values[1]),3),new Set(['https://example.com/feed']),subscriptionKey(entry),true,entry);}catch{stale=true;}
  equal(stale,true);equal(await sourceSubscriptions(),[]);
  return {scenario:'subscription-detection',passed:true};
}

async function runRssRichContentCheck(){
  const base='https://example.com/final/page',vm=new SourceRuntime(rssRuntimeSource({id:'rich',name:'Public rich',url:base}),{baseUrl:base,ephemeral:{state:{}}},async request=>({url:request.url,body:'',status:200}));
  try{
    await initializeRssRuntime(vm,undefined);
    const raw='<main><h2>Public</h2><p>Safe <strong>body</strong></p><img src="../image.png" onerror="bad()"><a href="next">Link</a><script>bad()</script><iframe src="/frame"></iframe></main>';
    await vm.setPage(base,raw);const rich=rssRichContent(String(await vm.rule(raw,'main@html')),base);
    equal(rich.text,'Public\nSafe body\nLink');equal(rich.html,'<h2>Public</h2><p>Safe <strong>body</strong></p><img src="https://example.com/image.png"><a href="https://example.com/final/next">Link</a>');
    equal(rssRichContent('<img src="javascript:bad()"><a href="https://user:pass@example.com/a">Text</a>',base),{text:'Text'});
    return {scenario:'rss-rich-content',passed:true};
  }finally{await vm.close();}
}

async function runRssPresentationCheck(){
  const feed={id:'public-images',url:'https://example.com/list/',name:'Public images'};
  const vm=new SourceRuntime(rssRuntimeSource(feed),{baseUrl:feed.url,ephemeral:{state:{}}},async request=>({url:request.url,body:'',status:200}));
  try{
    await initializeRssRuntime(vm,undefined);await vm.setPage(feed.url,'<article><img src="../image.png"></article>');
    equal(rssImageUrl(String(await vm.rule('<article><img src="../image.png"></article>','img@src')),feed.url),'https://example.com/image.png');
    equal(rssImageUrl(String(await vm.rule({image:'/public.png'},'@js:result.image')),feed.url),'https://example.com/public.png');
    equal(rssImageUrl('data:image/svg+xml,bad'),'');equal(rssImageUrl('https://user:pass@example.com/a'),'');
    return {scenario:'rss-presentation',passed:true};
  }finally{await vm.close();}
}

async function runRssSessionCheck(scenario:string){
  const feed={id:'public-session',url:'https://example.com/source',name:'Public session',legacy:{sourceUrl:'https://example.com/source',enabledCookieJar:true,loginCheckJs:'if(result.code()===401)throw Error("Login required");result'}};
  const controller=new AbortController(),temporary={state:{}},requests:any[]=[];
  const session=await createRssSession(feed,async request=>{
    requests.push(request);
    if(scenario==='rss-session-cancel')controller.abort();
    return {url:request.url,body:'<main>Protected</main>',status:request.url.endsWith('/denied')?401:200,setCookies:request.url.endsWith('/login')?['sid=public; Path=/; Secure']:[]};
  },controller.signal,temporary);
  const vm=new SourceRuntime(rssRuntimeSource(feed),{baseUrl:feed.url,ephemeral:session.session,rssCookie:session.cookie,trace:{phase:'explore',signal:controller.signal}},session.request);
  try{
    await initializeRssRuntime(vm,'function auth(){source.putLoginHeader({Authorization:"Bearer public"})}');
    if(scenario==='rss-session-cancel'){
      let cancelled=false;try{await vm.evaluate('java.post("/login","public")');}catch(cause){cancelled=cause instanceof Error&&cause.name==='AbortError';}if(!cancelled)throw Error('Session request did not cancel');equal(Object.keys(temporary.state),[]);
    }else{
      await vm.evaluate('auth();java.post("/login","public");java.get("/protected",{})');equal(requests[1].headers.authorization,'Bearer public');equal(requests[1].headers.cookie,'sid=public');equal(requests[1].cookieJar,false);
      let denied=false;try{await vm.fetch('/denied');}catch(cause){denied=String(cause).includes('Login required');}if(!denied)throw Error('Login check did not reject HTTP error');
      equal(await vm.evaluate('java.ajax("http://example.com/public")'),'<main>Protected</main>');equal(requests.at(-1).headers.cookie,undefined);
      const next=await createRssSession(feed,async r=>({url:r.url,body:'',status:200}),undefined,temporary);equal(next.cookie('get','https://example.com/next'),'sid=public');
    }
    return {scenario,passed:true};
  }finally{await vm.close();}
}

async function runRssLibraryCheck(scenario:string){
  const controller=new AbortController(),requests:string[]=[];
  const source=rssRuntimeSource({id:'fixture',name:'Public library',url:'https://example.com/source',legacy:{sourceUrl:'https://example.com/source',header:'@js:({"X-Library":prefix})'}});
  const vm=new SourceRuntime(source,{baseUrl:'https://example.com/source',ephemeral:{state:{}},timeoutMs:50,trace:{phase:'explore',signal:controller.signal}},async request=>{
    requests.push(request.url);
    if(scenario==='rss-library-cancel')await new Promise<void>(resolve=>setTimeout(()=>{controller.abort();resolve();},10));
    return {url:request.url,status:200,body:'prefix += " Remote"; function title(){return prefix}'};
  });
  try{
    const library=scenario==='rss-library-timeout'?'while(true){}':JSON.stringify({first:'var prefix="Public"',remote:'https://example.com/lib.js',last:'prefix += " Last"'});
    if(scenario==='rss-library-timeout'){
      let error='';try{await initializeRssRuntime(vm,library);}catch(cause){error=String(cause);}
      if(!error.includes('interrupted'))throw new Error('Unbounded library was not interrupted');
    }else if(scenario==='rss-library-cancel'){
      let cancelled=false;try{await initializeRssRuntime(vm,library);}catch(cause){cancelled=cause instanceof Error&&cause.name==='AbortError';}
      if(!cancelled)throw new Error('Library download did not cancel');
    }else{
      await initializeRssRuntime(vm,library);equal(await vm.rule('<p>Public</p>','@js:title()'),'Public Remote Last');
      const request=await vm.makeRequest('/page');equal(request.headers,{'x-library':'Public Remote Last'});equal(requests,['https://example.com/lib.js']);
    }
    return {scenario,passed:true};
  }finally{await vm.close();}
}

(window as unknown as {runSourceRuntimeCheck:typeof runSourceRuntimeCheck}).runSourceRuntimeCheck=runSourceRuntimeCheck;
