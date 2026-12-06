export type SourceCheckOptions={timeoutSeconds:number;concurrency:number;quickMode:boolean;writeSourceComment:boolean;domain:boolean;search:boolean;discovery:boolean;info:boolean;toc:boolean;content:boolean};
export const SOURCE_CHECK_OPTIONS_KEY='sourceCheckOptions';
export const MAX_SOURCE_CHECK_CONCURRENCY=4;
export const defaultSourceCheckOptions:SourceCheckOptions={timeoutSeconds:180,concurrency:1,quickMode:false,writeSourceComment:true,domain:false,search:true,discovery:true,info:true,toc:true,content:true};
export function sourceCheckConcurrency(options:SourceCheckOptions){return Math.min(options.concurrency,options.quickMode&&options.search&&options.discovery?2:MAX_SOURCE_CHECK_CONCURRENCY);}
export const sourceCheckOptionLabels=[['domain','域名'],['search','搜索'],['discovery','发现'],['info','详情'],['toc','目录'],['content','正文']] as const;
export function sourceCheckDependencies(options:SourceCheckOptions):SourceCheckOptions {
  const next={...options};
  if(!next.search&&!next.discovery)next.info=false;
  if(!next.info)next.toc=false;
  if(!next.toc)next.content=false;
  return next;
}
export function validateSourceCheckOptions(value:unknown):SourceCheckOptions {
  const v=value as SourceCheckOptions;
  if(!v||typeof v!=='object'||Array.isArray(v)||!Number.isInteger(v.timeoutSeconds)||v.timeoutSeconds<1||v.timeoutSeconds>300)throw Error('校验超时必须是 1–300 秒的整数');
  const concurrency=v.concurrency===undefined?defaultSourceCheckOptions.concurrency:v.concurrency;
  if(!Number.isInteger(concurrency)||concurrency<1||concurrency>MAX_SOURCE_CHECK_CONCURRENCY)throw Error('同时校验书源数必须是 1–4 的整数');
  const quickMode=v.quickMode===undefined?false:v.quickMode;
  if(typeof quickMode!=='boolean')throw Error('快速校验选项无效');
  const writeSourceComment=v.writeSourceComment===undefined?true:v.writeSourceComment;
  if(typeof writeSourceComment!=='boolean')throw Error('校验错误注释选项无效');
  if(sourceCheckOptionLabels.some(([key])=>typeof v[key]!=='boolean'))throw Error('校验选项无效');
  if(!v.domain&&!v.search&&!v.discovery)throw Error('请至少选择域名、搜索或发现');
  const next:SourceCheckOptions={timeoutSeconds:v.timeoutSeconds,concurrency,quickMode,writeSourceComment,domain:v.domain,search:v.search,discovery:v.discovery,info:v.info,toc:v.toc,content:v.content};
  const normalized=sourceCheckDependencies(next);
  if(JSON.stringify(next)!==JSON.stringify(normalized))throw Error('详情依赖搜索或发现，目录依赖详情，正文依赖目录');
  return next;
}
