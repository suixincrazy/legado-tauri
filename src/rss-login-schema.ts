import type {Feed} from './model';
import type {LoginField} from './source-login';
import {rssHttpAddress} from './rss-url';
export function fieldRows(raw:unknown):LoginField[]{
  const parsed=typeof raw==='string'?JSON.parse(raw):raw,rows=Array.isArray(parsed)?parsed:parsed?.fields??parsed?.rows;
  if(!Array.isArray(rows)||rows.length>100)throw new Error('登录界面需要字段数组，最多 100 项');
  return rows.map(field=>{if(!field||typeof(field.name||field.key)!=='string')throw new Error('登录字段缺少名称');if(field.type&&!['text','password','select','toggle','button','label'].includes(field.type))throw new Error('暂不支持的登录字段类型');return {...field,name:field.name||field.key};});
}
export function validateRssLogin(feed:Feed){
  for(const key of ['loginUrl','loginUi','loginCheckJs']){
    const value=feed.legacy?.[key];if(value!=null&&(typeof value!=='string'||value.length>65536))throw new Error('登录配置需要文本且最多 64 Ki 字符');
  }
  const rules=feed.legacy;if(rules?.enabledCookieJar!=null&&typeof rules.enabledCookieJar!=='boolean')throw new Error('Cookie 设置需要布尔值');
  if(typeof rules?.loginUrl==='string'&&/^https?:\/\//i.test(rules.loginUrl.trim()))rssHttpAddress(rules.loginUrl.trim());
  if(typeof rules?.loginUi==='string'&&rules.loginUi.trim()&&!/^\s*(?:@js:|<js>)/i.test(rules.loginUi))fieldRows(rules.loginUi);
}
