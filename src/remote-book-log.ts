import * as storage from './storage';
import {createId} from './model';
import type {RemoteBookServer} from './remote-books-model';

export const remoteLogOperations={directory:'读取目录',import:'导入书籍',batchImport:'批量导入',zipDownload:'下载 ZIP',zipImport:'导入 ZIP 成员',uploadCheck:'检查上传目标',upload:'上传原文件',deleteCheck:'检查删除目标',delete:'删除远程文件'};
export const remoteLogStatuses={success:'成功',error:'失败',cancelled:'已取消',conflict:'远端已变化',unknown:'结果未知'};
export type RemoteLogStatus=keyof typeof remoteLogStatuses;
export type RemoteBookLogEntry={id:string;time:number;operation:keyof typeof remoteLogOperations;status:RemoteLogStatus;server:string;target:string;detail:string};
let pending:Promise<unknown>=Promise.resolve(),issue='';
const listeners=new Set<()=>void>();
const announce=()=>listeners.forEach(listener=>listener());
function enqueue<T>(work:()=>Promise<T>){const next=pending.then(work);pending=next.catch(()=>{});return next;}
export function subscribeRemoteBookLog(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};}
export function remoteBookLogIssue(){return issue;}
export function remoteLogLabel(value:string,server?:RemoteBookServer){
  const secrets=server?[server.username,server.password,...[server.username,server.password].map(encodeURIComponent)]:[];
  for(const secret of secrets.filter(Boolean).sort((a,b)=>b.length-a.length))value=value.split(secret).join('[已隐藏]');
  return value.replace(/https?:\/\/[^\s"'<>]+/gi,'[网址已隐藏]').replace(/(?:Basic|Bearer)\s+[\w.+/=-]+/gi,'[授权已隐藏]').replace(/(cookie|authorization|token|password|passwd|secret|密码)\s*[:=]\s*[^\s,;]+/gi,'$1=[已隐藏]').replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,240);
}
export function remoteLogTarget(url:string){const path=new URL(url).pathname.replace(/\/$/,'');return decodeURIComponent(path.slice(path.lastIndexOf('/')+1))||'根目录';}
export function remoteLogOutcome(status:string):RemoteLogStatus{return ['success','ready','absent'].includes(status)?'success':status==='cancelled'?'cancelled':status==='conflict'?'conflict':status==='unknown'?'unknown':'error';}
export function remoteLogError(problem:unknown){
  // Parser and script errors can contain book text. Keep only classified diagnostics.
  const text=problem instanceof Error?problem.message:String(problem??'');
  const status=typeof problem==='object'&&problem!==null&&'status' in problem?Number(problem.status):Number(text.match(/(?:HTTP|WebDAV)\D{0,12}([45]\d\d)\b/i)?.[1]||text.match(/(?:远程书籍(?:授权|请求)失败|远程目录或文件已不存在|远端文件发生冲突)[（(]([45]\d\d)[）)]/)?.[1]);
  if(Number.isInteger(status)&&status>=400&&status<=599)return `HTTP ${status}：${status===401||status===403?'请检查服务器账号和权限':status===404?'文件或目录不存在':status===409||status===412?'远端版本已变化，请重新检查':status>=500?'服务器暂时无法完成请求，请稍后重试':'服务器拒绝请求，请检查目标和权限'}`;
  if(/超[过限]|50 MB|200 MB|1000 项/.test(text))return '文件超过支持的大小或数量限制';
  if(/文件版本|etag/i.test(text))return '服务器未提供可靠的文件版本，请检查 WebDAV 支持';
  if(/超时|timeout|timed out/i.test(text))return '操作超时，请检查连接后重试';
  if(/格式|解析|ZIP|EPUB|CRC|加密|截断|压缩|完整|文件为空/i.test(text)||problem instanceof SyntaxError)return '文件或响应格式无效、不完整或暂不支持，请检查原文件';
  if(/Failed to fetch|NetworkError|网络|连接|重定向|redirect/i.test(text))return '连接失败，请检查服务器地址、网络及浏览器跨域设置';
  return '操作未完成，请检查连接、权限或文件格式后重试';
}
function boundedRows(value:unknown):RemoteBookLogEntry[]{
  if(!Array.isArray(value))return [];
  return value.filter((row):row is RemoteBookLogEntry=>row&&typeof row.id==='string'&&Number.isFinite(row.time)&&Object.prototype.hasOwnProperty.call(remoteLogOperations,row.operation)&&Object.prototype.hasOwnProperty.call(remoteLogStatuses,row.status)&&['server','target','detail'].every(key=>typeof row[key]==='string')).slice(0,200).map(row=>({...row,server:row.server.slice(0,240),target:row.target.slice(0,240),detail:row.detail.slice(0,1000)}));
}
export function recordRemoteBookEvent(operation:RemoteBookLogEntry['operation'],status:RemoteLogStatus,server?:RemoteBookServer,target='',detail='',problem?:unknown){
  const row:RemoteBookLogEntry={id:createId(),time:Date.now(),operation,status,server:remoteLogLabel(server?.name||'',server),target:remoteLogLabel(target,server),detail:[remoteLogLabel(detail,server),problem===undefined?'':remoteLogError(problem)].filter(Boolean).join('；')};
  return enqueue(async()=>{const rows=boundedRows(await storage.preference('remoteBookLog',[]));await storage.put('settings','remoteBookLog',[row,...rows].slice(0,200));issue='';}).then(()=>{announce();return true;},()=>{issue='部分操作日志未能保存，请检查可用存储空间';announce();return false;});
}
export async function remoteBookLog(){await pending;return boundedRows(await storage.preference('remoteBookLog',[]));}
export function clearRemoteBookLog(){return enqueue(async()=>{await storage.remove('settings','remoteBookLog');issue='';announce();});}
export function remoteBookLogText(rows:RemoteBookLogEntry[]){return '远程书籍操作日志\n仅包含操作结果；不包含正文、账号、密码或完整网址。\n\n'+rows.map(row=>`${new Date(row.time).toISOString()} ${remoteLogOperations[row.operation]} · ${remoteLogStatuses[row.status]}\n服务器：${row.server||'未指定'}\n目标：${row.target||'未指定'}${row.detail?'\n'+row.detail:''}`).join('\n\n');}
