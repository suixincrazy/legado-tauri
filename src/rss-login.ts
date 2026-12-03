import type {Feed} from './model';
import * as storage from './storage';
import {validateRssLogin,fieldRows} from './rss-login-schema';
import {rssRuntimeSource,initializeRssRuntime,fetchRssText,rssTrace} from './rss-request';
import {createRssSession,rssSessionKey,invalidateRssSession} from './rss-session';
import {scriptBody,isLoginScript,readLoginFields,loginDefaults} from './source-login';
import {clearBrowserCookies} from './source-browser';
import {checkSourceCancelled} from './source-trace';
import {rssHttpAddress} from './rss-url';

async function savedFeed(id:string){const feed=await storage.get<Feed>('feeds',id);if(!feed)throw new Error('订阅源已移除');return feed;}
export async function loadRssLogin(id:string){
  const feed=await savedFeed(id);validateRssLogin(feed);
  const state=await storage.sourceState(rssSessionKey(feed)),ui=String(feed.legacy?.loginUi||'').trim(),dynamic=/^(?:@js:|<js>)/i.test(ui);
  const fields=ui&&!dynamic?fieldRows(ui):[];
  const raw=JSON.parse(String(state['source:loginInfo']?.value||'{}'));
  const values=raw&&typeof raw==='object'&&!Array.isArray(raw)?Object.fromEntries(Object.entries(raw).filter(([,value])=>typeof value==='string')) as Record<string,string>:{};
  return {feed,fields,values:loginDefaults(fields,values),dynamic};
}
export async function runRssLogin(id:string,values:Record<string,string>,options:{signal?:AbortSignal;action?:string;prepare?:boolean;isLongClick?:boolean}={}){
  checkSourceCancelled(options.signal);const feed=await savedFeed(id);validateRssLogin(feed);const source=rssRuntimeSource(feed);
  if(JSON.stringify(values).length>65536)throw new Error('登录信息超过 64 Ki 字符上限');
  const session=await createRssSession(feed,(request,signal)=>fetchRssText(request,signal),options.signal);
  session.session.state!['source:loginInfo']={value:JSON.stringify(values)};
  const {SourceRuntime}=await import('./source-runtime');
  const vm=new SourceRuntime(source,{baseUrl:feed.url,loginData:values,isLongClick:options.isLongClick,trace:rssTrace('explore',options.signal),ephemeral:session.session,rssCookie:session.cookie,allowBrowser:!options.prepare},session.request);
  try{
    await initializeRssRuntime(vm,feed.legacy?.jsLib);await vm.evaluate('result=mapObject(__loginData)');
    if(isLoginScript(source))await vm.evaluate(scriptBody(source.loginUrl!));
    if(options.prepare){const fields=fieldRows(await readLoginFields(vm,source));checkSourceCancelled(options.signal);return {fields,values:loginDefaults(fields,values)};}
    if(options.action){
      if(/^https?:\/\//i.test(options.action))await vm.evaluate(`java.startBrowserAwait(${JSON.stringify(rssHttpAddress(options.action))},"订阅网页登录",false)`);
      else await vm.evaluate(scriptBody(options.action));
    }else if(isLoginScript(source))await vm.evaluate('if(typeof login==="function")login()');
    else if(source.loginUrl?.trim()){
      await vm.evaluate(`java.startBrowserAwait(${JSON.stringify(source.loginUrl.trim())},"订阅网页登录",false)`);
      if(source.loginCheckJs?.trim())await vm.fetch(source.loginUrl.trim());
    }else throw new Error('此订阅源没有登录动作');
    await vm.evaluate(`source.putLoginInfo(${JSON.stringify(values)})`);
    checkSourceCancelled(options.signal);await session.commit(true);return {fields:undefined,values};
  }finally{await vm.close();}
}
export async function clearRssLogin(id:string){
  const feed=await savedFeed(id);invalidateRssSession(feed);const key=rssSessionKey(feed),state=await storage.sourceState(key);
  const visited=state['source:browserUrls']?.value;
  const urls=[feed.url,.../^https?:\/\//i.test(String(feed.legacy?.loginUrl||''))?[String(feed.legacy!.loginUrl)]:[],...Array.isArray(visited)?visited.filter((v):v is string=>typeof v==='string'):[]];
  await clearBrowserCookies([...new Set(urls)],key);await storage.clearSourceState(key);
}
