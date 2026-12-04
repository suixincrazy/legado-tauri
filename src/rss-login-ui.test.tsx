import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {openDB} from 'idb';
import type {Feed} from './model';
import * as storage from './storage';
import {fetchText} from './network';
import {RssSourceLogin} from './RssSourceLogin';
import {rssRuntimeSource} from './rss-request';
import {rssSourceDraft} from './rss-source-editor';
import {runRssLogin} from './rss-login';
vi.mock('./network',()=>({fetchText:vi.fn()}));
vi.mock('./source-browser',()=>({openSourceBrowser:vi.fn(),clearBrowserCookies:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const feed:Feed={id:'public-login',url:'https://public.test/source',name:'Public',legacy:{sourceUrl:'https://public.test/source',loginUi:'[{"name":"User"},{"name":"Password","type":"password"}]',loginUrl:'function login(){source.putLoginHeader({Authorization:java.post("/login",JSON.stringify(result)).body()});}'}};
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();vi.clearAllMocks();vi.mocked(fetchText).mockImplementation(async r=>({url:r.url,body:'public-token',status:200}));await storage.put('feeds',feed.id,feed);});
afterEach(async()=>{await dispose?.();dispose=undefined;});
async function view(){
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host),close=vi.fn();
 await act(async()=>root.render(<RssSourceLogin feed={feed} close={close}/>));dispose=async()=>{await act(async()=>root.unmount());host.remove();};
 const wait=async(check:()=>void)=>{await act(async()=>{await vi.dynamicImportSettled();});await vi.waitFor(async()=>{await act(async()=>{await new Promise(resolve=>setTimeout(resolve,10));});check();});};await wait(()=>expect(host.querySelector('[aria-label="User"]')).not.toBeNull());
 const click=async(name:string)=>act(async()=>{const button=[...host.querySelectorAll('button')].find(b=>b.textContent===name||b.getAttribute('aria-label')===name);expect(button).toBeDefined();button!.click();});
 const fill=async(name:string,value:string)=>act(async()=>{const field=host.querySelector(`[aria-label="${name}"]`) as HTMLInputElement;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,value);field.dispatchEvent(new Event('input',{bubbles:true}));});
 return {host,wait,click,fill,close};
}
it('does not execute on open or typing, and explicitly logs in using entered values',async()=>{
 const f=await view();await f.fill('User','reader');await f.fill('Password','public-secret');expect(fetchText).not.toHaveBeenCalled();expect(await storage.all('sourceState')).toEqual([]);
 await f.click('登录');await f.wait(()=>expect(f.host.textContent).toContain('登录动作已完成'));expect(JSON.parse(vi.mocked(fetchText).mock.calls[0][0].body!)).toEqual({User:'reader',Password:'public-secret'});
});
it.each(['取消登录','关闭'])('cancels transport and ignores a late success via %s',async action=>{
 let finish!:(v:any)=>void;vi.mocked(fetchText).mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));const f=await view();await f.fill('User','cancelled');await f.click('登录');await f.wait(()=>expect(finish).toBeTypeOf('function'));const signal=vi.mocked(fetchText).mock.calls[0][1];await f.click(action);expect(signal?.aborted).toBe(true);await act(async()=>finish({url:feed.url,status:200,body:'late'}));expect(await storage.all('sourceState')).toEqual([]);if(action==='关闭')expect(f.close).toHaveBeenCalledOnce();else expect(f.host.textContent).toContain('已取消登录');
});
it('keeps existing state until explicit clear confirmation',async()=>{
 await runRssLogin(feed.id,{User:'reader'});const key=rssRuntimeSource(feed).bookSourceUrl,before=await storage.sourceState(key),f=await view();await f.click('清除登录状态');expect(await storage.sourceState(key)).toEqual(before);await f.click('保留登录');expect(await storage.sourceState(key)).toEqual(before);await f.click('清除登录状态');await f.click('确认清除登录');await f.wait(()=>expect(f.host.textContent).toContain('已清除本订阅登录状态'));expect(await storage.sourceState(key)).toEqual({});
});
it('saves login fields and cookie opt-in without executing scripts and can disable cookies',async()=>{
 const draft=rssSourceDraft(feed);draft.rules.loginUrl='java.ajax("/must-not-run")';draft.enabledCookieJar=true;await storage.saveFeedSource(feed,draft);const saved=(await storage.all<Feed>('feeds'))[0];expect(saved.legacy).toMatchObject({loginUrl:draft.rules.loginUrl,enabledCookieJar:true});expect(fetchText).not.toHaveBeenCalled();const disabled=rssSourceDraft(saved);disabled.enabledCookieJar=false;await storage.saveFeedSource(saved,disabled);expect((await storage.all<Feed>('feeds'))[0].legacy?.enabledCookieJar).toBe(false);
});
