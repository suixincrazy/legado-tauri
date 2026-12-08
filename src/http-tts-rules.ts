export type HttpTtsRule={id:number;name:string;url:string;lastUpdateTime:number;contentType?:string|null;concurrentRate?:string|null;pauseDuration?:number|null;loginUrl?:string|null;loginUi?:string|unknown[]|null;header?:string|null;jsLib?:string|null;enabledCookieJar?:boolean|null;loginCheckJs?:string|null;speed?:number|null;synthesisThreadCount?:number;[key:string]:unknown};
export const HTTP_TTS_KEY='httpTtsRules';
export const HTTP_TTS_NOTICE='可在阅读页选择 HTTP 规则、语音和情绪，跨章连续播放。规则可指定合成请求频率和章内段间停顿。登录需主动操作；播放时按需运行请求脚本和脚本库，支持 GET/POST。选择或恢复规则不会自动合成，音频响应脚本暂未支持。';
export function parseHttpTtsRules(text:string):HttpTtsRule[]{
  const data=JSON.parse(text),rows=Array.isArray(data)?data:[data];
  return rows.map(row=>{
    if(!row||typeof row!=='object'||Array.isArray(row)||typeof row.name!=='string'||!row.name.trim()||typeof row.url!=='string'||!row.url.trim())throw new Error('HTTP 朗读规则需要名称和 URL');
    if(!Number.isSafeInteger(row.id))throw new Error('HTTP 朗读规则需要安全整数 ID，不能省略或使用超出范围的 ID');
    if(row.lastUpdateTime!==undefined&&(!Number.isSafeInteger(row.lastUpdateTime)||row.lastUpdateTime<0))throw new Error('HTTP 朗读规则更新时间必须为非负安全整数');
    if(['contentType','concurrentRate','loginUrl','header','jsLib','loginCheckJs'].some(key=>row[key]!=null&&typeof row[key]!=='string')||row.loginUi!=null&&typeof row.loginUi!=='string'&&!Array.isArray(row.loginUi)||row.enabledCookieJar!=null&&typeof row.enabledCookieJar!=='boolean')throw new Error('HTTP 朗读规则可选字段格式不正确');
    if(row.speed!=null&&(!Number.isInteger(row.speed)||row.speed<0||row.speed>80)||row.synthesisThreadCount!==undefined&&(!Number.isInteger(row.synthesisThreadCount)||row.synthesisThreadCount<1||row.synthesisThreadCount>8))throw new Error('HTTP 朗读规则语速或合成并发范围不正确');
    return {...row,lastUpdateTime:row.lastUpdateTime??0};
  });
}
export const preselectHttpTtsRule=(current:HttpTtsRule|undefined,incoming:HttpTtsRule)=>!current||incoming.lastUpdateTime>current.lastUpdateTime;
function stable(value:unknown):string{
  return value&&typeof value==='object'?Array.isArray(value)?'['+value.map(stable).join(',')+']':'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+stable((value as Record<string,unknown>)[key])).join(',')+'}':JSON.stringify(value);
}
export function mergeHttpTtsImport(rules:HttpTtsRule[],incoming:HttpTtsRule[],overwrite=true){
  const result=[...rules];let count=0;
  for(const row of incoming){
    const index=result.findIndex(current=>current.id===row.id);
    if(index<0){result.push(row);count++;}
    else if(overwrite){const next={...result[index],...row};if(stable(next)!==stable(result[index])){result[index]=next;count++;}}
  }
  return {rules:result,count};
}
