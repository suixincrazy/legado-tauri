import {CookieJar} from 'tough-cookie';
import {isTauri} from '@tauri-apps/api/core';
import type {Source} from './model';
import type {RuntimeSession} from './source-runtime';
import {fetchText,type TextRequest} from './network';
import {cookieStorageKey} from './source-cookie';
import {checkSourceCancelled} from './source-trace';

// This task owns its cookie jar. Native shared clients must never receive its responses.
export function speechSourceSession(source:Source,original:NonNullable<RuntimeSession['state']>,signal:AbortSignal){
  const session:RuntimeSession={state:JSON.parse(JSON.stringify(original))},state=session.state!,enabled=source.enabledCookieJar!==false;
  const legacy=Object.fromEntries(Object.entries(state).filter(([key,value])=>key.startsWith('cookie:')&&!key.startsWith('cookie:speech')&&key!=='cookie:rss'&&typeof value.value==='string'));
  const unchanged=JSON.stringify(state['cookie:speechBaseline']?.value)===JSON.stringify(legacy),stored=unchanged?state['cookie:speech']?.value:undefined;
  const jar=stored&&typeof stored==='object'?CookieJar.deserializeSync(stored as any):new CookieJar(),seeded=new Set<string>();
  const snapshot=()=>{state['cookie:speech']={value:jar.toJSON()};state['cookie:speechBaseline']={value:legacy};};
  const cookie=(operation:string,url:string,value='')=>{
    const address=new URL(url,source.bookSourceUrl).href,key='cookie:'+cookieStorageKey(address);
    if(!stored&&!seeded.has(key)){
      seeded.add(key);const saved=legacy[key];
      if(saved&&(!saved.expires||saved.expires>Date.now())){
        for(const part of String(saved.value).split(/;\s*/))if(part.includes('='))jar.setCookieSync(part+'; Path=/',address,{ignoreError:true});
        snapshot();
      }
    }
    if(operation==='get')return enabled?jar.getCookieStringSync(address):'';
    if(operation==='set'){
      if(!value)for(const item of jar.getCookiesSync(address))jar.setCookieSync(`${item.key}=; Path=${item.path}; Max-Age=0`,address);
      else for(const part of value.split(/;\s*/))if(part.includes('='))jar.setCookieSync(part+'; Path=/',address,{ignoreError:true});
      snapshot();return value;
    }
    return '';
  };
  const request=async(value:TextRequest):ReturnType<typeof fetchText>=>{
    checkSourceCancelled(signal);
    const headers={...value.headers};
    if(enabled&&value.sourceKey===source.bookSourceUrl&&!Object.keys(headers).some(name=>/^cookie$/i.test(name))){const saved=cookie('get',value.url);if(saved)headers.Cookie=saved;}
    if(!isTauri()&&Object.keys(headers).some(name=>/^cookie$/i.test(name)))throw new Error('此书源需要登录 Cookie，请使用 Android 或 IOS 安装版');
    const response=await fetchText({...value,headers,cookieJar:false,redirect:'manual'},signal);checkSourceCancelled(signal);
    if([301,302,303,307,308].includes(response.status||0))throw new Error('连续朗读暂不支持正文重定向，请在书源中使用最终地址');
    if((response.status??200)<200||(response.status??200)>=300)throw new Error(`正文加载失败（HTTP ${response.status}）`);
    if(enabled&&value.sourceKey===source.bookSourceUrl){
      const received=response.setCookies??(response.headers?.['set-cookie']?[response.headers['set-cookie']]:[]);
      for(const text of received)jar.setCookieSync(text,response.url||value.url,{ignoreError:true});
      if(received.length)snapshot();
    }
    return response;
  };
  return {session,cookie,request};
}
