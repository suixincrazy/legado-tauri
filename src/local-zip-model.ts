export const ZIP_FILE_LIMIT=50*1024*1024;
export const ZIP_MEMBER_LIMIT=50*1024*1024;
export const ZIP_TOTAL_LIMIT=200*1024*1024;
export const ZIP_ENTRY_LIMIT=1000;
export const ICON_PACK_ZIP_LIMIT=16*1024*1024;
export type ArchiveOrigin={name:string;size:number;sha256:string;path:string[]};
export function zipPath(value:string):string[] {
  const path=value.split('/');
  if(value.length>1024||path.length>64||path.some(part=>!part||part==='.'||part==='..'||/[\\:\u0000-\u001f\u007f]/.test(part)))throw new Error('成员路径无效');
  return path;
}
export function validateArchiveOrigin(value:unknown):asserts value is ArchiveOrigin {
  const v=value as ArchiveOrigin;
  if(!v||typeof v.name!=='string'||!v.name||v.name.length>1024||/[\\/\u0000-\u001f\u007f]/.test(v.name)||!Number.isSafeInteger(v.size)||v.size<=0||v.size>ZIP_FILE_LIMIT||typeof v.sha256!=='string'||!/^[a-f0-9]{64}$/.test(v.sha256)||!Array.isArray(v.path)||v.path.some(p=>typeof p!=='string'||p.includes('/')))throw new Error('ZIP 来源信息无效');
  zipPath(v.path.join('/'));
}
