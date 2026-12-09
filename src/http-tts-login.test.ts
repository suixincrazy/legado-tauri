import 'fake-indexeddb/auto';
import {openDB} from 'idb';
import {beforeEach,expect,it,vi} from 'vitest';
import * as storage from './storage';
import {fetchText} from './network';
import {openSourceBrowser,clearBrowserCookies} from './source-browser';
import {HTTP_TTS_KEY,mergeHttpTtsImport} from './http-tts-rules';
import {httpTtsCatalog,httpTtsBindings} from './http-tts-catalog';
import {httpSpeechRequest} from './http-read-aloud';
import {createHttpTtsSession,httpTtsSessionKey} from './http-tts-session';
import {loadHttpTtsLogin,runHttpTtsLogin,clearHttpTtsLogin} from './http-tts-login';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';
import {publicHttpTtsRule} from '../scripts/http-tts-login-fixture';

const platform=vi.hoisted(()=>({installed:false}));
vi.mock('@tauri-apps/api/core',()=>({isTauri:()=>platform.installed,invoke:vi.fn()}));
vi.mock('./network',()=>({fetchText:vi.fn()}));
vi.mock('./source-browser',()=>({openSourceBrowser:vi.fn(),clearBrowserCookies:vi.fn()}));
const rule=publicHttpTtsRule('https://public.test'),key=()=>httpTtsSessionKey(rule);
beforeEach(async()=>{
  await storage.all('settings');const db=await openDB('legado-reader');for(const store of db.objectStoreNames)await db.clear(store);db.close();
  platform.installed=false;vi.clearAllMocks();await storage.put('settings',HTTP_TTS_KEY,[rule]);
  vi.mocked(fetchText).mockImplementation(async request=>({url:request.url,status:200,body:'{"token":"public"}'}));
});
it('opens saved login and catalogs with no script execution, request or write',async()=>{
  await storage.put('settings',HTTP_TTS_KEY,[{...rule,jsLib:'throw Error("not on open")'}]);
  const before=await storage.backupData(),loaded=await loadHttpTtsLogin(rule.id);
  expect(loaded.fields.map(row=>row.name)).toEqual(['user','password']);expect(httpTtsCatalog(loaded.rule).speakers.map(row=>row.id)).toEqual(['public-male','public-female']);
  expect(fetchText).not.toHaveBeenCalled();expect({...await storage.backupData(),created:before.created}).toEqual(before);
});
it('maps catalog aliases, groups and deduplication to exact declared request values',()=>{
  const changed={...rule,speakersJson:JSON.stringify([{groupName:'group',items:[{name:'later',toneId:'a'},{name:'b',tone_id:2}]},{speakerName:'first',toneID:'a'},{name:'missing'}])};
  expect(httpTtsCatalog(changed).speakers).toEqual([{id:'a',name:'first',group:''},{id:'2',name:'b',group:'group'}]);
  const request=httpSpeechRequest(rule,'甲&乙',1.2,false,{speaker:'public-female',emotion:'happy'}),url=new URL(request.url);
  expect(Object.fromEntries(url.searchParams)).toEqual({text:'甲&乙',speed:'12',voice:'public-female',speaker:'公开女声',emotion:'happy',emotionName:'开心'});
  expect(()=>httpTtsBindings(rule,{speaker:'unknown',emotion:''})).toThrow('重新选择');
  expect(()=>httpTtsCatalog({...rule,emotionsJson:'broken'})).toThrow();
  expect(mergeHttpTtsImport([rule],[{id:rule.id,name:rule.name,url:rule.url,lastUpdateTime:2}]).rules[0].speakersJson).toBe(rule.speakersJson);
});
it('logs in explicitly and applies headers to synthesis without running scripts again',async()=>{
  await runHttpTtsLogin(rule.id,{user:'reader',password:'public-secret'});
  expect(JSON.parse(vi.mocked(fetchText).mock.calls[0][0].body!)).toEqual({user:'reader',password:'public-secret'});
  const session=await createHttpTtsSession(rule);try{expect(session.audio(httpSpeechRequest(rule,'正文',1,true)).headers.authorization).toBe('Bearer public');}finally{session.close();}
  expect(fetchText).toHaveBeenCalledTimes(1);expect((await loadHttpTtsLogin(rule.id)).values.user).toBe('reader');
});
it('keeps dynamic form preparation ephemeral and runs bounded libraries only explicitly',async()=>{
  await storage.put('settings',HTTP_TTS_KEY,[{...rule,loginUi:'@js:fields()',jsLib:'function fields(){return [{name:"user",default:"reader"}]}',loginUrl:'source.putLoginHeader({temporary:"no"});function login(){}'}]);
  expect((await loadHttpTtsLogin(rule.id)).dynamic).toBe(true);
  const result=await runHttpTtsLogin(rule.id,{}, {prepare:true});expect(result.values.user).toBe('reader');expect(await storage.all('sourceState')).toEqual([]);expect(fetchText).not.toHaveBeenCalled();
});
it('discards failures and cancellation, preserving the previous login',async()=>{
  await runHttpTtsLogin(rule.id,{user:'before'});const before=await storage.sourceState(key());
  vi.mocked(fetchText).mockResolvedValueOnce({url:'https://public.test/login',status:403,body:'denied'});await expect(runHttpTtsLogin(rule.id,{user:'failed'})).rejects.toThrow('登录失败');expect(await storage.sourceState(key())).toEqual(before);
  let finish!:(value:any)=>void,signal:AbortSignal|undefined;vi.mocked(fetchText).mockImplementationOnce((_request,input)=>{signal=input;return new Promise(resolve=>finish=resolve);});
  const controller=new AbortController(),pending=runHttpTtsLogin(rule.id,{user:'cancelled'},{signal:controller.signal}),rejected=expect(pending).rejects.toMatchObject({name:'AbortError'});
  await vi.waitFor(()=>expect(finish).toBeTypeOf('function'));controller.abort();expect(signal?.aborted).toBe(true);finish({url:'https://public.test/login',status:200,body:'{"token":"late"}'});await rejected;expect(await storage.sourceState(key())).toEqual(before);
});
it.each(['delete','replace','restore','clear'] as const)('invalidates late login after %s, including identical restored rules',async kind=>{
  const backup=await storage.backupData();let finish!:(value:any)=>void;vi.mocked(fetchText).mockImplementationOnce(()=>new Promise(resolve=>finish=resolve));
  const pending=runHttpTtsLogin(rule.id,{}),rejected=expect(pending).rejects.toMatchObject({name:'AbortError'});await vi.waitFor(()=>expect(finish).toBeTypeOf('function'));
  if(kind==='delete'){await storage.removeHttpTtsRule(rule.id);await storage.put('settings',HTTP_TTS_KEY,[rule]);}
  else if(kind==='replace')await storage.put('settings',HTTP_TTS_KEY,[{...rule,lastUpdateTime:2}]);
  else if(kind==='restore')await storage.restoreData(backup);else await clearHttpTtsLogin(rule.id);
  finish({url:'https://public.test/login',status:200,body:'{"token":"late"}'});await rejected;expect((await storage.sourceState(key()))['source:loginHeader']).toBeUndefined();
});
it('isolates identical URLs by rule identity and removes obsolete credentials on edit/delete',async()=>{
  await runHttpTtsLogin(rule.id,{});const other={...rule,id:123},changed={...rule,url:'https://elsewhere.test/speech'};
  for(const value of [other,changed]){const session=await createHttpTtsSession(value);try{expect(session.audio(httpSpeechRequest(value,'正文',1,true)).headers.authorization).toBeUndefined();}finally{session.close();}}
  await storage.put('settings',HTTP_TTS_KEY,[changed]);expect(await storage.sourceState(key())).toEqual({});
  await storage.put('settings',HTTP_TTS_KEY,[rule]);await runHttpTtsLogin(rule.id,{});await storage.removeHttpTtsRule(rule.id);expect(await storage.sourceState(key())).toEqual({});
});
it('applies native login cookies with path and expiry while refusing browser cookie login',async()=>{
  const cookieRule={...rule,enabledCookieJar:true};await storage.put('settings',HTTP_TTS_KEY,[cookieRule]);
  await expect(loadHttpTtsLogin(rule.id)).rejects.toThrow('安装版');expect(fetchText).not.toHaveBeenCalled();platform.installed=true;
  vi.mocked(fetchText).mockResolvedValueOnce({url:'https://public.test/login',status:200,body:'{"token":"public"}',setCookies:['sid=public; Secure; Path=/protected; Max-Age=3600','other=hidden; Path=/private']});
  await runHttpTtsLogin(rule.id,{});const session=await createHttpTtsSession(cookieRule);try{const request=session.audio(httpSpeechRequest(cookieRule,'正文',1,true));expect(request.headers.cookie).toBe('sid=public');expect(request.credentialsExpireAt).toBeGreaterThan(Date.now());expect(session.audio({...request,url:'https://public.test/private',headers:{}}).headers.cookie).toBe('other=hidden');expect(session.audio({...request,url:'https://elsewhere.test/',headers:{}}).headers.cookie).toBeUndefined();}finally{session.close();}
});
it('requires encrypted optional credentials and restores voice selection separately',async()=>{
  await runHttpTtsLogin(rule.id,{user:'reader',password:'public-secret'});await storage.put('settings','speechSettings',{engine:'http:122',httpSelections:{'http:122':{speaker:'public-male',emotion:'calm'}}});
  const regular=await readBackupArchive(await createBackupArchive(defaultContent));expect(JSON.stringify(regular)).not.toContain('public-secret');expect(JSON.stringify(regular)).not.toContain('Bearer public');
  expect(regular.managerPreferences.speechSettings.httpSelections['http:122'].speaker).toBe('public-male');
  const content={...defaultContent,sourceState:true,cookies:true};await expect(createBackupArchive(content)).rejects.toThrow();
  const archive=await createBackupArchive(content,'public-password'),encrypted=await readBackupArchive(archive,'public-password');await clearHttpTtsLogin(rule.id);await storage.restoreData(encrypted);
  expect((await loadHttpTtsLogin(rule.id)).values.password).toBe('public-secret');
  const invalid={...encrypted,managerPreferences:{...encrypted.managerPreferences,speechSettings:{httpSelections:{'http:122':{speaker:1,emotion:''}}}}};const before=await storage.backupData();await expect(storage.restoreData(invalid)).rejects.toThrow('选择设置');expect({...await storage.backupData(),created:before.created}).toEqual(before);
});
it('allows opening login with a response checker without executing it',async()=>{
  await storage.put('settings',HTTP_TTS_KEY,[{...rule,loginCheckJs:'throw Error("not before audio")'}]);await expect(loadHttpTtsLogin(rule.id)).resolves.toHaveProperty('rule');
  expect(()=>httpSpeechRequest({...rule,url:'@js:java.ajax("/synthesize")'},'正文',1,true)).toThrow();expect(fetchText).not.toHaveBeenCalled();
});
it('keeps explicit native browser completion scoped and discards a late browser result',async()=>{
  platform.installed=true;const web={...rule,enabledCookieJar:true,loginUrl:'https://public.test/login'};await storage.put('settings',HTTP_TTS_KEY,[web]);
  vi.mocked(openSourceBrowser).mockResolvedValue({url:'https://public.test/complete',status:200,body:'logged in',cookies:{'https://public.test/complete':'sid=browser'}});
  await runHttpTtsLogin(rule.id,{});const session=await createHttpTtsSession(web);try{expect(session.audio(httpSpeechRequest(web,'正文',1,true)).headers.cookie).toBe('sid=browser');}finally{session.close();}
  let finish!:(value:any)=>void;vi.mocked(openSourceBrowser).mockImplementationOnce(()=>new Promise(resolve=>finish=resolve));const controller=new AbortController(),task=runHttpTtsLogin(rule.id,{}, {signal:controller.signal}),rejected=expect(task).rejects.toMatchObject({name:'AbortError'});
  await vi.waitFor(()=>expect(finish).toBeTypeOf('function'));controller.abort();finish({url:'https://public.test/complete',status:200,body:'late',cookies:{'https://public.test/complete':'sid=late'}});await rejected;
  await clearHttpTtsLogin(rule.id);expect(clearBrowserCookies).toHaveBeenCalledWith(expect.arrayContaining(['https://public.test/complete']),httpTtsSessionKey(web));
});
it('rejects a second session commit and purges changed subscription credentials atomically',async()=>{
  const a=await createHttpTtsSession(rule),b=await createHttpTtsSession(rule);try{a.session.state!['source:loginInfo']={value:'first'};b.session.state!['source:loginInfo']={value:'second'};await a.commit();await expect(b.commit()).rejects.toThrow();}finally{a.close();b.close();}
  const entry={id:122,name:'Public subscription',url:'https://public.test/catalog',type:3};await storage.put('settings','sourceSubscriptions',[entry]);await storage.put('settings','sourceSubscriptionsVersion',1);
  await storage.importSubscribedRules({type:'tts',items:[{...rule,lastUpdateTime:2}]},new Set(['122']),'id:122',false,entry);expect(await storage.sourceState(key())).toEqual({});
});
