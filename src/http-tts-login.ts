import {isTauri} from '@tauri-apps/api/core';
import type {HttpTtsRule} from './http-tts-rules';
import * as storage from './storage';
import {createHttpTtsSession,httpTtsBaseUrl,httpTtsRuntimeSource,httpTtsSessionKey,savedHttpTtsRule} from './http-tts-session';
import {fieldRows} from './rss-login-schema';
import {initializeRssRuntime} from './rss-request';
import {scriptBody,isLoginScript,readLoginFields,loginDefaults} from './source-login';
import {clearBrowserCookies} from './source-browser';
import {checkSourceCancelled} from './source-trace';

export function validateHttpTtsLogin(rule:HttpTtsRule){
  httpTtsBaseUrl(rule);
  for(const key of ['loginUrl','loginCheckJs'])if(rule[key]!=null&&(typeof rule[key]!=='string'||(rule[key] as string).length>65536))throw new Error('HTTP 登录配置需要文本且最多 64 Ki 字符');
  const ui=Array.isArray(rule.loginUi)?JSON.stringify(rule.loginUi):rule.loginUi;
  if(ui!=null&&(typeof ui!=='string'||ui.length>65536))throw new Error('HTTP 登录界面需要 JSON 或脚本文本且最多 64 Ki 字符');
  if(ui?.trim()&&!/^\s*(?:@js:|<js>)/i.test(ui))fieldRows(ui);
  if(rule.loginCheckJs?.trim())throw new Error('HTTP 音频响应检查脚本尚未支持，此规则暂不能登录或播放');
  if(rule.enabledCookieJar&&!isTauri())throw new Error('浏览器不能读取登录 Cookie，请使用 Android 或 IOS 安装版；浏览器支持请求头登录');
}
export async function loadHttpTtsLogin(id:number){
  const rule=await savedHttpTtsRule(id);validateHttpTtsLogin(rule);
  const source=httpTtsRuntimeSource(rule),state=await storage.sourceState(source.bookSourceUrl),ui=source.loginUi?.trim()||'',dynamic=/^(?:@js:|<js>)/i.test(ui);
  const fields=ui&&!dynamic?fieldRows(ui):[],raw=JSON.parse(String(state['source:loginInfo']?.value||'{}'));
  const values=raw&&typeof raw==='object'&&!Array.isArray(raw)?Object.fromEntries(Object.entries(raw).filter(([,value])=>typeof value==='string')) as Record<string,string>:{};
  return {rule,fields,values:loginDefaults(fields,values),dynamic};
}
export async function runHttpTtsLogin(id:number,values:Record<string,string>,options:{signal?:AbortSignal;action?:string;prepare?:boolean;isLongClick?:boolean}={}){
  checkSourceCancelled(options.signal);const rule=await savedHttpTtsRule(id);validateHttpTtsLogin(rule);
  if(JSON.stringify(values).length>65536||Object.values(values).some(value=>typeof value!=='string'))throw new Error('登录信息需要文本且最多 64 Ki 字符');
  const source=httpTtsRuntimeSource(rule),session=await createHttpTtsSession(rule,options.signal);
  session.session.state!['source:loginInfo']={value:JSON.stringify(values)};
  const {SourceRuntime}=await import('./source-runtime');
  const vm=new SourceRuntime(source,{baseUrl:httpTtsBaseUrl(rule),loginData:values,isLongClick:options.isLongClick,trace:{phase:'explore',signal:session.signal},ephemeral:session.session,rssCookie:session.cookie,allowBrowser:!options.prepare},session.request);
  try{
    await initializeRssRuntime(vm,rule.jsLib);await vm.evaluate('result=mapObject(__loginData)');
    if(isLoginScript(source))await vm.evaluate(scriptBody(source.loginUrl!));
    if(options.prepare){const fields=fieldRows(await readLoginFields(vm,source));checkSourceCancelled(session.signal);return {fields,values:loginDefaults(fields,values)};}
    if(options.action){
      if(/^https?:\/\//i.test(options.action))await vm.evaluate(`java.startBrowserAwait(${JSON.stringify(options.action)},"HTTP 朗读登录",false)`);
      else await vm.evaluate(scriptBody(options.action));
    }else if(isLoginScript(source))await vm.evaluate('if(typeof login!=="function")throw Error("规则未提供 login 函数");login()');
    else if(source.loginUrl?.trim())await vm.evaluate(`java.startBrowserAwait(${JSON.stringify(source.loginUrl.trim())},"HTTP 朗读登录",false)`);
    else throw new Error('此 HTTP 规则没有登录动作');
    await vm.evaluate(`source.putLoginInfo(${JSON.stringify(values)})`);
    await session.commit();return {fields:undefined,values};
  }finally{try{await vm.close();}finally{session.close();}}
}
export async function clearHttpTtsLogin(id:number){
  const rule=await savedHttpTtsRule(id),key=httpTtsSessionKey(rule),state=await storage.sourceState(key),visited=state['source:browserUrls']?.value;
  window.dispatchEvent(new CustomEvent('legado-http-tts-session-change',{detail:{id}}));
  await storage.clearSourceState(key);
  window.dispatchEvent(new CustomEvent('legado-http-tts-session-change',{detail:{id}}));
  const urls=[httpTtsBaseUrl(rule),.../^https?:\/\//i.test(rule.loginUrl||'')?[rule.loginUrl!]:[],...Array.isArray(visited)?visited.filter((value):value is string=>typeof value==='string'):[]];
  if(Array.isArray(visited)&&visited.length)await clearBrowserCookies([...new Set(urls)],key);
}
