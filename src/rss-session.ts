import {CookieJar} from 'tough-cookie';
import CryptoJS from 'crypto-js';
import type {Feed} from './model';
import type {TextRequest,fetchText} from './network';
import type {RuntimeSession} from './source-runtime';
import * as storage from './storage';
import {checkSourceCancelled} from './source-trace';
import {isTauri} from '@tauri-apps/api/core';

export const rssSessionKey=(feed:Feed)=>'rss:'+CryptoJS.SHA256(JSON.stringify([feed.id,feed.url])).toString();
const revisions=new Map<string,number>();
export function invalidateRssSession(feed:Feed){const key=rssSessionKey(feed);revisions.set(key,(revisions.get(key)||0)+1);}
export async function createRssSession(feed:Feed,transport:typeof fetchText,signal?:AbortSignal,temporary?:RuntimeSession){
  const key=rssSessionKey(feed),revision=revisions.get(key)||0;
  const [original,baselineFeed]=await Promise.all([storage.sourceState(key),storage.get<Feed>('feeds',feed.id)]);
  const session:RuntimeSession=temporary??{};
  if(session.rssKey&&session.rssKey!==key)throw new Error('订阅来源已变化，请重新运行');
  session.rssKey=key;session.state??=JSON.parse(JSON.stringify(original));
  const state=session.state!,enabled=feed.legacy?.enabledCookieJar===true;
  const stored=state['cookie:rss']?.value;
  const jar=stored&&typeof stored==='object'?CookieJar.deserializeSync(stored as any):new CookieJar();
  const snapshot=()=>{state['cookie:rss']={value:jar.toJSON()};};
  const cookie=(operation:string,url:string,value='')=>{
    const address=new URL(url,feed.url).href;
    if(operation==='get')return enabled?jar.getCookieStringSync(address):'';
    if(operation==='set'){
      if(!value){for(const item of jar.getCookiesSync(address))jar.setCookieSync(`${item.key}=; Path=${item.path}; Max-Age=0`,address);}
      else for(const part of value.split(/;\s*/))if(part.includes('='))jar.setCookieSync(part+'; Path=/',address,{ignoreError:true});
      snapshot();return value;
    }
    return '';
  };
  const request=async(value:TextRequest):ReturnType<typeof fetchText>=>{
    checkSourceCancelled(signal);
    const scoped=value.sourceKey===key;
    let outgoing={...value,headers:value.headers?{...value.headers}:undefined,cookieJar:false,...scoped&&isTauri()?{redirect:'manual' as const}:{}};
    for(let redirects=0;;redirects++){
      checkSourceCancelled(signal);
      const headers={...outgoing.headers};
      const provided=Object.keys(headers).find(name=>name.toLowerCase()==='cookie');
      if(scoped&&enabled&&!provided){const text=jar.getCookieStringSync(outgoing.url);if(text)headers.cookie=text;}
      const response=await transport({...outgoing,headers:Object.keys(headers).length?headers:undefined},signal);
      checkSourceCancelled(signal);
      if(scoped&&enabled){
        const received=response.setCookies??(response.headers?.['set-cookie']?[response.headers['set-cookie']]:[]);
        for(const text of received)jar.setCookieSync(text,response.url||outgoing.url,{ignoreError:true});
        if(received.length)snapshot();
      }
      const location=response.headers?.location;
      if(!scoped||!location||![301,302,303,307,308].includes(response.status??0))return response;
      if(redirects===9)throw new Error('订阅重定向超过 10 次');
      const next=new URL(location,response.url||outgoing.url);
      if(!/^https?:$/.test(next.protocol)||next.username||next.password)throw new Error('订阅重定向地址无效');
      const nextHeaders={...outgoing.headers};
      if(next.origin!==new URL(outgoing.url).origin)for(const name of Object.keys(nextHeaders))if(/^(authorization|cookie|proxy-authorization)$/i.test(name))delete nextHeaders[name];
      const get=response.status===303||[301,302].includes(response.status!)&&outgoing.method==='POST';
      if(get)for(const name of Object.keys(nextHeaders))if(/^content-(type|length)$/i.test(name))delete nextHeaders[name];
      outgoing={...outgoing,url:next.href,headers:nextHeaders,...get?{method:'GET',body:undefined}:{}};
    }
  };
  async function commit(requireSaved=false){
    checkSourceCancelled(signal);if(temporary)return;
    const changes=Object.fromEntries(Object.entries(state).filter(([name,value])=>JSON.stringify(original[name])!==JSON.stringify(value)));
    if(!Object.keys(changes).length&&!requireSaved)return;
    if(requireSaved&&!baselineFeed)throw new Error('订阅源已移除');
    await storage.commitRssSession(key,baselineFeed,feed.id,original,changes,()=>revision===(revisions.get(key)||0),signal);
  }
  return {key,session,cookie,request,commit};
}
