import defaults from './default-txt-rules.json';
import type { Chapter } from './model';
import {formatChapterWordCount} from './chapter-word-count';
export type TxtTocRule = { id:number; name:string; rule:string; replacement:string; example:string; serialNumber:number; enable:boolean; [key:string]:unknown };
export type Heading = { start:number; end:number; title:string };
export const defaultTxtRules: TxtTocRule[] = defaults.map(rule=>({replacement:'',...rule}));
export function txtPattern(pattern:string) {
  let flags='gm';
  pattern=pattern.replace(/^\(\?([ims]+)\)/,(_,extra:string)=>{flags=[...new Set(flags+extra)].join('');return '';});
  return new RegExp(pattern,flags);
}
export function parseTxtRules(text:string,requireId=false):TxtTocRule[] {
  const data=JSON.parse(text);
  return (Array.isArray(data)?data:[data]).map((rule,index)=>{
    if(!rule || Array.isArray(rule) || typeof rule.name!=='string' || !rule.name.trim())throw new Error('目录规则缺少名称或正则表达式');
    const pattern=rule.rule??rule.chapterRule;
    if(typeof pattern!=='string'||requireId&&!pattern.trim())throw new Error('目录规则缺少名称或正则表达式');
    if(rule.rule!==undefined&&rule.chapterRule!==undefined&&rule.rule!==rule.chapterRule)throw new Error('目录规则的 rule 与 chapterRule 不一致');
    if((requireId||rule.id!==undefined)&&!Number.isSafeInteger(rule.id))throw new Error('目录规则需要安全整数 ID，不能省略或使用超出范围的 ID');
    if(rule.enable!==undefined&&typeof rule.enable!=='boolean'||rule.serialNumber!==undefined&&!Number.isSafeInteger(rule.serialNumber)||['replacement','volumeRule'].some(key=>rule[key]!==undefined&&typeof rule[key]!=='string')||rule.example!=null&&typeof rule.example!=='string')throw new Error('目录规则的启用、排序或文本字段格式错误');
    txtPattern(pattern);
    const {chapterRule:_alias,...fields}=rule;
    return {replacement:'',serialNumber:index,enable:true,...fields,rule:pattern,example:rule.example??'',id:rule.id??Date.now()+index};
  });
}
export function mergeTxtRuleImport(current:TxtTocRule[],incoming:TxtTocRule[],overwrite=true,preserve=true) {
  const rules=[...current];let count=0;
  for(const rule of incoming){
    const index=rules.findIndex(old=>old.id===rule.id),old=rules[index];
    if(old&&!overwrite)continue;
    const next={...old,...rule,...old&&preserve?{enable:old.enable,serialNumber:old.serialNumber}:{}};
    if(index<0)rules.push(next);else rules[index]=next;
    count++;
  }
  return {rules,count};
}
export function scanTxtHeadings(text:string,pattern:string):Heading[] {
  if(!pattern)return [];
  const regex=txtPattern(pattern),headings:Heading[]=[];
  let match:RegExpExecArray|null;
  while((match=regex.exec(text))) {
    if(!match[0].length) {regex.lastIndex++;continue;}
    headings.push({start:match.index,end:match.index+match[0].length,title:match[0].trim()});
    if(headings.length>50000)throw new Error('目录超过 50000 项，请检查规则');
  }
  return headings;
}
export function chaptersFromHeadings(text:string,headings:Heading[]):Chapter[] {
  const chapters:Chapter[]=[];
  if(!headings.length)return [{title:'正文',content:text.trim(),wordCount:formatChapterWordCount(text.length)}];
  const preface=text.slice(0,headings[0].start).trim();
  if(preface)chapters.push({title:'前言',content:preface,wordCount:formatChapterWordCount(text.slice(0,headings[0].start).length)});
  headings.forEach((heading,index)=>{const raw=text.slice(heading.end,headings[index+1]?.start??text.length);chapters.push({title:heading.title,content:raw.trim(),wordCount:formatChapterWordCount(raw.length)});});
  return chapters;
}
