import 'fake-indexeddb/auto';
import {beforeEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import type {Feed} from './model';
import * as storage from './storage';
import {fetchText} from './network';
import {openSourceBrowser,clearBrowserCookies} from './source-browser';
import {loadRssPage} from './rss-rule-list';
import {loadRssContent} from './rss-rule-content';
import {debugRssSource} from './rss-debug';
import {rssRuntimeSource} from './rss-request';
import {loadRssLogin,runRssLogin,clearRssLogin} from './rss-login';
import {createBackupArchive,readBackupArchive,defaultContent} from './backup-archive';
import {createRssSession} from './rss-session';
vi.mock('./network',()=>({fetchText:vi.fn()}));
vi.mock('./source-browser',()=>({openSourceBrowser:vi.fn(),clearBrowserCookies:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>({isTauri:()=>true,invoke:vi.fn()}));
const feed:Feed={id:'stable-login',url:'https://public.test/source',name:'Public login',legacy:{sourceUrl:'https://public.test/source',enabledCookieJar:true,loginUi:'[{"name":"user"},{"name":"password","type":"password"}]',loginUrl:'function login(){var r=java.post("/login",JSON.stringify(result));if(r.code()!==200)throw Error("Login failed");source.putLoginHeader({"Authorization":"Bearer "+JSON.parse(r.body()).token});}',loginCheckJs:'if(result.code()===401)throw Error("Please log in");result',ruleArticles:'article',ruleTitle:'h2@text',ruleLink:'a@href',ruleContent:'main@text'}};
const article='<article><h2>Protected</h2><a href="/body">Read</a></article>';
const key=(f=feed)=>rssRuntimeSource(f).bookSourceUrl;
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();vi.clearAllMocks();await storage.put('feeds',feed.id,feed);vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:200,body:r.url.endsWith('/login')?'{"token":"public"}':article}));});
it('opens the latest saved login form without running scripts or networking',async()=>{
 await storage.put('feeds',feed.id,{...feed,name:'Latest',legacy:{...feed.legacy!,jsLib:'java.ajax("/must-not-run")'}});
 const loaded=await loadRssLogin(feed.id);expect(loaded.feed.name).toBe('Latest');expect(loaded.fields.map(f=>f.name)).toEqual(['user','password']);expect(fetchText).not.toHaveBeenCalled();expect(openSourceBrowser).not.toHaveBeenCalled();expect(await storage.all('sourceState')).toEqual([]);
});
it('logs in explicitly with libraries and saved values, then uses the session in list and content',async()=>{
 await storage.put('feeds',feed.id,{...feed,legacy:{...feed.legacy!,jsLib:'function publicToken(){return "library"}',loginUrl:String(feed.legacy!.loginUrl).replace('JSON.stringify(result)','JSON.stringify({user:result.user,password:result.password,library:publicToken()})')}});
 await runRssLogin(feed.id,{user:'reader',password:'public-password'});
 expect(JSON.parse(vi.mocked(fetchText).mock.calls[0][0].body!)).toEqual({user:'reader',password:'public-password',library:'library'});
 expect((await loadRssPage(feed)).articles[0].title).toBe('Protected');expect(vi.mocked(fetchText).mock.calls.at(-1)![0].headers).toMatchObject({authorization:'Bearer public'});
 vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:200,body:'<main>Protected body</main>'}));expect((await loadRssContent(feed,{sourceUrl:feed.url,sourceName:feed.name,url:'https://public.test/body',title:'Public',content:''})).body).toBe('Protected body');expect(vi.mocked(fetchText).mock.calls.at(-1)![0].headers).toMatchObject({authorization:'Bearer public'});
});
it('runs login checks on HTTP errors before parsing and permits checked replacement responses',async()=>{
 vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:401,body:'Unauthorized'}));await expect(loadRssPage(feed)).rejects.toThrow('Please log in');
 const replacement={...feed,legacy:{...feed.legacy!,loginCheckJs:'java.connect("/retry")'}};vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:r.url.endsWith('/retry')?200:401,body:r.url.endsWith('/retry')?article:'Unauthorized'}));expect((await loadRssPage(replacement)).articles[0].title).toBe('Protected');
});
it('persists response cookies with path, expiry, secure and source isolation across new runtimes',async()=>{
 vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:200,body:r.url.endsWith('/login')?'{"token":"public"}':article,headers:r.url.endsWith('/login')?{'set-cookie':'sid=public; Path=/; Secure; HttpOnly'}:undefined}));
 await runRssLogin(feed.id,{user:'reader'});await loadRssPage(feed);expect(vi.mocked(fetchText).mock.calls.at(-1)![0].headers?.cookie).toBe('sid=public');
 await loadRssPage({...feed,id:'another'});expect(vi.mocked(fetchText).mock.calls.at(-1)![0].headers?.cookie).toBeUndefined();
 await loadRssPage({...feed,url:'https://elsewhere.test/source'});expect(vi.mocked(fetchText).mock.calls.at(-1)![0].headers?.authorization).toBeUndefined();
 await loadRssPage({...feed,legacy:{...feed.legacy!,enabledCookieJar:false}});expect(vi.mocked(fetchText).mock.calls.at(-1)![0].headers?.cookie).toBeUndefined();
});
it('keeps cookies received on redirects and removes explicit credentials on cross-origin redirects',async()=>{
 vi.mocked(fetchText).mockImplementation(async r=>r.url.endsWith('/login')?{url:r.url,status:302,body:'',headers:{location:'/finish','set-cookie':'sid=public; Path=/'}}:r.url.endsWith('/finish')?{url:r.url,status:200,body:'{"token":"public"}'}:{url:r.url,status:200,body:article});
 await runRssLogin(feed.id,{});expect(vi.mocked(fetchText).mock.calls.find(([r])=>r.url.endsWith('/finish'))![0]).toMatchObject({headers:{cookie:'sid=public'}});
 vi.mocked(fetchText).mockImplementation(async r=>r.url===feed.url?{url:r.url,status:302,body:'',headers:{location:'https://elsewhere.test/list'}}:{url:r.url,status:200,body:article});await loadRssPage(feed);const last=vi.mocked(fetchText).mock.calls.at(-1)![0];expect(last.headers?.authorization).toBeUndefined();expect(last.headers?.cookie).toBeUndefined();
});
it('does not attach login credentials to downloaded libraries',async()=>{
 await runRssLogin(feed.id,{});vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:200,body:r.url.endsWith('.js')?'var loaded=true':article}));await loadRssPage({...feed,legacy:{...feed.legacy!,jsLib:'{"lib":"https://public.test/public.js"}'}});expect(vi.mocked(fetchText).mock.calls.find(([r])=>r.url.endsWith('.js'))![0]).toMatchObject({cookieJar:false});expect(vi.mocked(fetchText).mock.calls.find(([r])=>r.url.endsWith('.js'))![0].headers).toBeUndefined();
});
it('discards failure, cancellation and late results without overwriting a previous session',async()=>{
 await runRssLogin(feed.id,{user:'original'});const before=await storage.sourceState(key());vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,status:403,body:'denied',headers:{'set-cookie':'sid=failed'}}));await expect(runRssLogin(feed.id,{user:'failed'})).rejects.toThrow('Login failed');expect(await storage.sourceState(key())).toEqual(before);
 const controller=new AbortController();let finish!:(v:any)=>void;vi.mocked(fetchText).mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));const task=runRssLogin(feed.id,{user:'cancelled'},{signal:controller.signal});const failure=expect(task).rejects.toMatchObject({name:'AbortError'});await vi.waitFor(()=>expect(finish).toBeTypeOf('function'));controller.abort();finish({url:'https://public.test/login',status:200,body:'{"token":"late"}'});await failure;expect(await storage.sourceState(key())).toEqual(before);
});
it('commits native browser completion and discards cancelled or late native replies',async()=>{
 await storage.put('feeds',feed.id,{...feed,legacy:{...feed.legacy!,loginUrl:'https://public.test/login',loginCheckJs:''}});vi.mocked(openSourceBrowser).mockResolvedValue({url:'https://public.test/home',body:'Welcome',status:200,cookies:{'https://public.test/home':'sid=browser'}});await runRssLogin(feed.id,{});await loadRssPage(feed);expect(vi.mocked(fetchText).mock.calls.at(-1)![0].headers?.cookie).toBe('sid=browser');
 const before=await storage.sourceState(key());vi.mocked(openSourceBrowser).mockRejectedValue(new Error('Login cancelled'));await expect(runRssLogin(feed.id,{user:'cancel'})).rejects.toThrow('cancelled');expect(await storage.sourceState(key())).toEqual(before);
});
it('reads an existing session in debugger but never persists writes or native cookie jars',async()=>{
 await runRssLogin(feed.id,{});const before=await storage.backupData();await debugRssSource({...feed,legacy:{...feed.legacy!,ruleTitle:'@js:source.putLoginHeader({Authorization:"temporary"});"Debug"'}},'list','');expect(vi.mocked(fetchText).mock.calls.at(-1)![0]).toMatchObject({cookieJar:false,headers:{authorization:'Bearer public'}});expect({...await storage.backupData(),created:before.created}).toEqual(before);
});
it('clears the source session and rejects an operation completing after clear or address change',async()=>{
 await runRssLogin(feed.id,{});let finish!:(v:any)=>void;vi.mocked(fetchText).mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));const task=runRssLogin(feed.id,{});const failure=expect(task).rejects.toThrow('变化');await vi.waitFor(()=>expect(finish).toBeTypeOf('function'));await clearRssLogin(feed.id);finish({url:'https://public.test/login',body:'{"token":"late"}',status:200});await failure;expect((await storage.sourceState(key()))['source:loginHeader']).toBeUndefined();expect(clearBrowserCookies).toHaveBeenCalled();
});
it('excludes credentials from default backups and round trips password-protected session backups',async()=>{
 await runRssLogin(feed.id,{user:'reader',password:'public-secret'});const standard=await readBackupArchive(await createBackupArchive(defaultContent));expect(JSON.stringify(standard)).not.toContain('public-secret');expect(JSON.stringify(standard)).not.toContain('Bearer public');
 const content={...defaultContent,cookies:true,sourceState:true};await expect(createBackupArchive(content)).rejects.toThrow();const archive=await createBackupArchive(content,'public-test-password'),data=await readBackupArchive(archive,'public-test-password');await clearRssLogin(feed.id);await storage.restore(JSON.stringify(data));expect((await storage.sourceState(key()))['source:loginInfo']?.value).toContain('public-secret');
});
it('honors multiple cookies, path boundaries, secure transport, deletion and expiry',async()=>{
 const session=await createRssSession(feed,fetchText);vi.mocked(fetchText).mockImplementationOnce(async r=>({url:r.url,status:200,body:'',setCookies:['root=one; Path=/; Secure','private=two; Path=/account','expired=no; Max-Age=0; Path=/','foreign=no; Domain=elsewhere.test']}));
 await session.request({url:'https://public.test/login',sourceKey:key()});await session.request({url:'https://public.test/account/settings',sourceKey:key()});expect(vi.mocked(fetchText).mock.calls.at(-1)![0].headers?.cookie).toBe('private=two; root=one');
 await session.request({url:'http://public.test/accounting',sourceKey:key()});expect(vi.mocked(fetchText).mock.calls.at(-1)![0].headers?.cookie).toBeUndefined();
 vi.mocked(fetchText).mockImplementationOnce(async r=>({url:r.url,status:200,body:'',setCookies:['root=; Path=/; Max-Age=0']}));await session.request({url:'https://public.test/logout',sourceKey:key()});await session.request({url:feed.url,sourceKey:key()});expect(vi.mocked(fetchText).mock.calls.at(-1)![0].headers?.cookie).toBeUndefined();
});
it('recomputes path cookies after redirects instead of forwarding a previous page cookie',async()=>{
 const session=await createRssSession(feed,fetchText);vi.mocked(fetchText).mockImplementationOnce(async r=>({url:r.url,status:200,body:'',setCookies:['private=two; Path=/account']}));await session.request({url:'https://public.test/login',sourceKey:key()});
 vi.mocked(fetchText).mockImplementationOnce(async r=>({url:r.url,status:302,body:'',headers:{location:'/public'}}));await session.request({url:'https://public.test/account',sourceKey:key()});expect(vi.mocked(fetchText).mock.calls.at(-2)![0].headers?.cookie).toBe('private=two');expect(vi.mocked(fetchText).mock.calls.at(-1)![0].headers?.cookie).toBeUndefined();
});
it('leaves dynamic UI initialization ephemeral and supplies current values to field actions',async()=>{
 await storage.put('feeds',feed.id,{...feed,legacy:{...feed.legacy!,jsLib:'function fields(){return [{name:"User",default:"reader"}]}',loginUi:'@js:fields()',loginUrl:'function login(){throw Error("Must not submit")} source.putLoginHeader({temporary:"yes"});'}});
 const prepared=await runRssLogin(feed.id,{}, {prepare:true});expect(prepared.values.User).toBe('reader');expect(await storage.all('sourceState')).toEqual([]);
 await runRssLogin(feed.id,{User:'action'},{action:'source.putLoginHeader({"X-User":source.getLoginInfoMap().User})'});expect((await storage.sourceState(key()))['source:loginHeader'].value).toBe('{"X-User":"action"}');
});
it('rejects late login completion when the saved address changes or another login commits',async()=>{
 let finish!:(v:any)=>void;vi.mocked(fetchText).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));const pending=runRssLogin(feed.id,{user:'old'}),rejected=expect(pending).rejects.toThrow('变化');await vi.waitFor(()=>expect(finish).toBeTypeOf('function'));await storage.put('feeds',feed.id,{...feed,url:'https://other.test/source'});finish({url:'https://public.test/login',status:200,body:'{"token":"late"}'});await rejected;expect(await storage.all('sourceState')).toEqual([]);
 await storage.put('feeds',feed.id,feed);const a=await createRssSession(feed,fetchText),b=await createRssSession(feed,fetchText);a.session.state!['source:loginInfo']={value:'new'};b.session.state!['source:loginInfo']={value:'old'};await a.commit(true);await expect(b.commit(true)).rejects.toThrow('变化');expect((await storage.sourceState(key()))['source:loginInfo'].value).toBe('new');
});
