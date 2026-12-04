import {parseHttpTtsRules,type HttpTtsRule} from './http-tts-rules';
import type {Feed,Source,ThemeConfig} from './model';
import {parseSources} from './source-import';
import {fetchText} from './network';
import {parseReplaceRules,type ReplaceRule} from './replacement-engine';
import {canUpdateSubscription,type SourceSubscription} from './source-subscriptions';
import {rssLibraryScripts} from './rss-library';
import {validateRssLogin} from './rss-login-schema';
import {parseDictRules,type DictRule} from './dictionary';
import {parseThemes} from './theme-model';
import {parseTxtRules,type TxtTocRule} from './txt-rules-engine';

export type RssSource={sourceUrl:string;sourceName?:string;lastUpdateTime?:number;customOrder?:number;enabled?:boolean;sourceGroup?:string|null;[key:string]:unknown};
export type RuleSubscriptionImport={type:0;items:Source[]}|{type:1;items:RssSource[]}|{type:2;items:ReplaceRule[]}|{type:'dictionary';items:DictRule[]}|{type:'theme';items:ThemeConfig[]}|{type:'txt';items:TxtTocRule[]}|{type:'tts';items:HttpTtsRule[]};
export const ruleSubscriptionImportName=(value:RuleSubscriptionImport)=>value.type==='tts'?'HTTP朗读规则':value.type==='txt'?'TXT目录规则':value.type==='theme'?'主题':value.type==='dictionary'?'词典规则':value.type===0?'书源':value.type===1?'订阅源':'替换规则';
export async function readSubscriptionText(entry:SourceSubscription,signal?:AbortSignal) {
  if(!canUpdateSubscription(entry))throw new Error('暂不支持此规则订阅更新');
  const noAgent=entry.url.endsWith('#requestWithoutUA');
  const request={url:noAgent?entry.url.slice(0,-'#requestWithoutUA'.length):entry.url,...noAgent?{headers:{'User-Agent':'null'}}:{}};
  const response=await (signal?fetchText(request,signal):fetchText(request));
  if(signal?.aborted)throw new DOMException('订阅获取已停止','AbortError');
  if(response.status!==undefined&&(response.status<200||response.status>=300))throw new Error(`订阅获取失败（HTTP ${response.status}）`);
  return response.body;
}
export function parseRuleSubscriptionImport(text:string,type:number):RuleSubscriptionImport {
  if(type===3){
    const data=JSON.parse(text),rows=Array.isArray(data)?data:[data];
    if(!rows.length)throw new Error('空列表无法自动识别规则类型');
    const types=rows.map(row=>{
      if(!row||typeof row!=='object'||Array.isArray(row))throw new Error('自动识别需要规则 JSON 对象或同类对象列表');
      const markers=['bookSourceUrl','sourceUrl','pattern','showRule','themeName'].map((key,index)=>Object.prototype.hasOwnProperty.call(row,key)?index:-1).filter(value=>value!==-1);
      if(Object.prototype.hasOwnProperty.call(row,'name')&&['rule','chapterRule'].some(key=>Object.prototype.hasOwnProperty.call(row,key)))markers.push(5);
      if(Object.prototype.hasOwnProperty.call(row,'name')&&Object.prototype.hasOwnProperty.call(row,'url'))markers.push(6);
      if(markers.length!==1)throw new Error(markers.length?'规则同时包含多种类型标识，无法自动识别':'未识别到书源、订阅源、替换规则、词典规则、主题、TXT目录规则或 HTTP朗读规则');
      return markers[0];
    });
    if(types.some(value=>value!==types[0]))throw new Error('自动识别不支持混合类型，请分别订阅');
    if(types[0]===3)return {type:'dictionary',items:[...new Map(parseDictRules(text).map(row=>[row.name,row])).values()]};
    if(types[0]===4)return {type:'theme',items:[...new Map(parseThemes(text).map(row=>[row.themeName,row])).values()]};
    if(types[0]===6)return {type:'tts',items:[...new Map(parseHttpTtsRules(text).map(row=>[row.id,row])).values()]};
    if(types[0]===5)return {type:'txt',items:[...new Map(parseTxtRules(text,true).map(row=>[row.id,row])).values()]};
    return parseRuleSubscriptionImport(text,types[0]);
  }
  if(type===0)return {type:0,items:[...new Map(parseSources(text).map(row=>[row.bookSourceUrl,row])).values()]};
  if(type===1){
    const data=JSON.parse(text),rows=Array.isArray(data)?data:[data];
    if(rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)||typeof row.sourceUrl!=='string'||!row.sourceUrl.trim()||row.sourceName!==undefined&&typeof row.sourceName!=='string'||row.lastUpdateTime!==undefined&&!Number.isFinite(row.lastUpdateTime)||row.enabled!==undefined&&typeof row.enabled!=='boolean'))throw new Error('订阅源需要包含 sourceUrl 的规则 JSON');
    return {type:1,items:[...new Map(rows.map((row:RssSource)=>[row.sourceUrl,row])).values()]};
  }
  if(type===2){
    const data=JSON.parse(text),rows=Array.isArray(data)?data:[data];
    if(rows.some(row=>row?.id!==undefined&&!Number.isSafeInteger(row.id)))throw new Error('替换规则 ID 超出安全整数范围或格式不正确，暂不支持导入');
    const rules=parseReplaceRules(text,false);
    if(rules.some(rule=>!Number.isSafeInteger(rule.id)))throw new Error('替换规则 ID 超出安全整数范围，暂不支持导入');
    return {type:2,items:[...new Map(rules.map(rule=>[String(rule.id),rule])).values()]};
  }
  throw new Error('暂不支持此规则订阅更新');
}
export function rssFeed(source:RssSource,existing?:Feed,preserve=false):Feed {
  const old=existing?.legacy;
  const legacy=preserve&&existing?{...source,sourceName:old?.sourceName??source.sourceName,sourceGroup:old?.sourceGroup,enabled:old?.enabled??true,customOrder:old?.customOrder??0}:source;
  return {...existing,id:source.sourceUrl,name:preserve&&existing?existing.name:source.sourceName||source.sourceUrl,url:source.sourceUrl,legacy};
}
export function rssSourceSupport(feed:Feed) {
  const source=feed.legacy;
  if(feed.enabled===false)return '订阅源已停用';
  if(feed.enabled===undefined&&source?.enabled===false)return '导入的规则已停用';
  const rules=['ruleArticles','ruleNextPage','ruleTitle','rulePubDate','ruleDescription','ruleLink','ruleImage'];
  if(!/^https?:\/\//i.test(feed.url)||/@js:|<js>/i.test(feed.url)||source?.singleUrl||(source?.type!=null&&source.type!==0)||[...rules,'ruleContent','nextContentUrl','sortUrl','header'].some(key=>source?.[key]!=null&&typeof source[key]!=='string')||['coverDecodeJs','contentWhitelist','contentBlacklist','shouldOverrideUrlLoading','injectJs','preloadJs','startHtml','startStyle','startJs'].some(key=>source?.[key]))return '规则已保存，暂不支持此订阅源的解析方式';
  try{rssLibraryScripts(source?.jsLib);validateRssLogin(feed);}catch(error){return (error as Error).message;}
  if(source?.nextContentUrl&&!String(source.ruleContent||'').trim())return '正文分页需要有效的正文规则';
  const pageMode=String(source?.ruleNextPage||'').trim().toUpperCase()==='PAGE';
  if(source?.ruleArticles){
    if(!(source.ruleArticles as string).trim()||typeof source.ruleTitle!=='string'||!source.ruleTitle.trim()||typeof source.ruleLink!=='string'||!source.ruleLink.trim())return '文章列表规则需要有效的标题和链接规则';
  }else if(rules.slice(1).some(key=>source?.[key]&&!(key==='ruleNextPage'&&pageMode)))return '规则已保存，暂不支持缺少列表规则的字段解析';
  return '';
}
