import {rssHttpAddress} from './rss-url';

export const RSS_LIBRARY_LIMIT=64*1024,RSS_LIBRARY_COUNT=16,RSS_LIBRARY_BODY_LIMIT=1024*1024;
export function rssLibraryScripts(value:unknown):{code?:string;url?:string}[]{
  if(value==null||value==='')return [];
  if(typeof value!=='string'||value.length>RSS_LIBRARY_LIMIT)throw new Error('脚本库需要文本且最多 64 Ki 字符');
  const text=value.trim();if(!text)return [];
  if(!text.startsWith('{'))return [{code:value}];
  let libraries;try{libraries=JSON.parse(text);}catch{throw new Error('脚本库需要 JavaScript 或有效的 JSON 对象');}
  if(!libraries||typeof libraries!=='object'||Array.isArray(libraries))throw new Error('脚本库需要命名的 JSON 对象');
  const entries=Object.entries(libraries);
  if(entries.length>RSS_LIBRARY_COUNT)throw new Error(`脚本库最多 ${RSS_LIBRARY_COUNT} 项`);
  return entries.map(([name,entry])=>{
    if(!name.trim()||typeof entry!=='string'||!entry.trim())throw new Error('脚本库名称和内容需要非空文本');
    if(/^[a-z][a-z0-9+.-]*:\/\/|^(?:data|file|javascript):/i.test(entry.trim()))return {url:rssHttpAddress(entry.trim())};
    return {code:entry};
  });
}
