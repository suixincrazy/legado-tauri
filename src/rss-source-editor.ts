import type {Feed} from './model';
import {parseFeedGroups} from './rss-management';
import {rssUrlTemplate,dynamicRssUrl,RSS_URL_LIMIT} from './rss-url';
import {parseRssCategories} from './rss-categories';
import {rssLibraryScripts} from './rss-library';
import {validateRssLogin} from './rss-login-schema';
import {rssArticleStyle,validRssArticleStyle,type RssArticleStyle} from './rss-presentation';

export const rssEditorFields=[
  ['header','请求头','请求'],['sortUrl','分类规则','请求'],['searchUrl','搜索地址','请求'],
  ['jsLib','脚本库','请求'],
  ['loginUrl','登录地址或脚本','登录'],['loginUi','登录界面','登录'],['loginCheckJs','登录检查脚本','登录'],
  ['ruleArticles','文章列表规则','列表'],['ruleTitle','文章标题规则','列表'],['ruleLink','文章链接规则','列表'],
  ['rulePubDate','文章日期规则','列表'],['ruleDescription','文章摘要规则','列表'],['ruleImage','文章图片规则','列表'],['ruleNextPage','列表下一页规则','列表'],
  ['ruleContent','正文规则','正文'],['nextContentUrl','正文下一页规则','正文'],
] as const;
export type RssEditorKey=typeof rssEditorFields[number][0];
export type RssSourceDraft={name:string;url:string;groups:string;enabled:boolean;enabledCookieJar:boolean;articleStyle:RssArticleStyle;rules:Record<RssEditorKey,string>};
export function rssSourceDraft(feed?:Feed|null):RssSourceDraft{
  return {name:feed?.name||'',url:feed?.url||'',groups:feed?.groups?.join('\n')||'',enabled:feed?.enabled??feed?.legacy?.enabled??true,enabledCookieJar:feed?.legacy?.enabledCookieJar===true,articleStyle:rssArticleStyle(feed),rules:Object.fromEntries(rssEditorFields.map(([key])=>[key,typeof feed?.legacy?.[key]==='string'?feed.legacy[key]:''])) as Record<RssEditorKey,string>};
}
export function rssEditorAddress(value:string){
  if(!/^https?:\/\//i.test(value)||dynamicRssUrl(value.split(/,\s*\{/)[0]))throw new Error('订阅地址需要绝对 HTTP 或 HTTPS 地址');
  return rssUrlTemplate(value);
}
export function rssEditorChanges(original:Feed|null,draft:RssSourceDraft){
  const base=rssSourceDraft(original),native:Partial<Pick<Feed,'name'|'url'|'groups'|'enabled'|'articleStyle'>>={},rules:Partial<Record<RssEditorKey,string>>&{enabledCookieJar?:boolean}={};
  if(typeof draft.name!=='string'||!draft.name.trim()||draft.name.trim().length>512)throw new Error('请输入订阅名称（最多 512 字符）');
  if(typeof draft.url!=='string'||!draft.url.trim())throw new Error('请输入订阅地址');
  if(typeof draft.enabled!=='boolean'||typeof draft.groups!=='string')throw new Error('订阅启用状态或分组无效');
  if(!original||draft.name.trim()!==base.name)native.name=draft.name.trim();
  if(!original||draft.url.trim()!==base.url)native.url=rssEditorAddress(draft.url.trim());
  if(!original||draft.enabled!==base.enabled)native.enabled=draft.enabled;
  if(!validRssArticleStyle(draft.articleStyle))throw new Error('文章布局无效');
  if(draft.articleStyle!==base.articleStyle)native.articleStyle=draft.articleStyle;
  if(typeof draft.enabledCookieJar!=='boolean')throw new Error('Cookie 设置无效');
  if(draft.enabledCookieJar!==base.enabledCookieJar)rules.enabledCookieJar=draft.enabledCookieJar;
  const groups=parseFeedGroups(draft.groups);if(!original||JSON.stringify(groups)!==JSON.stringify(original.groups||[]))native.groups=groups;
  for(const [key,label] of rssEditorFields){
    const value=draft.rules[key];if(typeof value!=='string'||value.length>RSS_URL_LIMIT)throw new Error(label+'需要文本且最多 64 Ki 字符');
    if(value!==base.rules[key])rules[key]=value.trim()?value:'';
  }
  return {native,rules};
}
export function validateRssEditorRules(feed:Feed){
  const rule=feed.legacy||{sourceUrl:feed.url};
  validateRssLogin(feed);
  if(typeof rule.jsLib==='string')rssLibraryScripts(rule.jsLib);
  if(rule.ruleArticles&&(!String(rule.ruleTitle||'').trim()||!String(rule.ruleLink||'').trim()))throw new Error('文章列表需要标题和链接规则');
  if(!rule.ruleArticles&&['ruleTitle','ruleLink','rulePubDate','ruleDescription','ruleNextPage','ruleImage'].some(key=>typeof rule[key]==='string'&&rule[key]&&!(key==='ruleNextPage'&&String(rule[key]).trim().toUpperCase()==='PAGE')))throw new Error('请填写文章列表规则，或清除列表字段规则以使用标准 RSS');
  if(rule.nextContentUrl&&!String(rule.ruleContent||'').trim())throw new Error('正文下一页需要正文规则');
  if(typeof rule.searchUrl==='string'&&rule.searchUrl.trim())rssUrlTemplate(rule.searchUrl,feed.url);
  if(typeof rule.sortUrl==='string'&&rule.sortUrl.trim()){
    const text=rule.sortUrl.trim();
    if(text.startsWith('@js:')){if(!text.slice(4).trim())throw new Error('分类脚本不能为空');}
    else if(text.startsWith('<js>')){if(!text.endsWith('</js>')||!text.slice(4,-5).trim())throw new Error('分类脚本需要完整的 <js> 标记');}
    else parseRssCategories(text,feed.url);
  }
  if(typeof rule.header==='string'&&rule.header.trim()){
    const text=rule.header.trim();if(text.startsWith('@js:')){if(!text.slice(4).trim())throw new Error('请求头脚本不能为空');return;}
    let headers;try{headers=JSON.parse(text);}catch{throw new Error('请求头需要 JSON 对象或 @js: 脚本');}
    if(!headers||typeof headers!=='object'||Array.isArray(headers)||Object.entries(headers).some(([name,value])=>!/^[-!#$%&'*+.^_`|~0-9A-Za-z]+$/.test(name)||typeof value!=='string'||/[\r\n\0]/.test(value)))throw new Error('请求头名称或内容无效');
  }
}
