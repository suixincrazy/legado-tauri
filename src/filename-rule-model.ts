export const FILENAME_RULE_KEY='localFilenameRule';
export const FILENAME_RULE_LIMIT=32768;
export const FILENAME_OUTPUT_LIMIT=512;
export type FilenameMetadata={name:string;author:string};
export type FilenamePreview=FilenameMetadata&{src:string;custom:boolean;warning?:string};

export function validateFilenameRule(value:unknown):string {
  if(typeof value!=='string'||value.length>FILENAME_RULE_LIMIT)throw new Error('文件名规则必须是最多 32768 字的脚本');
  return value;
}
export function filenameStem(filename:string):string {
  const name=filename.split(/[\\/]/).pop()||'';
  return name.replace(/\.(txt|epub)$/i,'');
}
export function defaultFilenameMetadata(filename:string):FilenameMetadata {
  const src=filenameStem(filename),author=(value:string)=>value.replace(/^\s*作\s*者[:：\s]+|\s+著/g,'').trim();
  const patterns=[/(.*?)《([^《》]+)》.*?作者[:：](.*)/,/(.*?)《([^《》]+)》(.*)/,/^()(.+) 作者[:：](.+)$/,/^()(.+) by (.+)$/i];
  for(const pattern of patterns){const match=src.match(pattern);if(match?.[2]?.trim())return {name:match[2].trim(),author:author(match[1]+match[3])};}
  const name=src.replace(/\s+作\s*者.*|\s+\S+\s+著/g,'').trim()||src.trim()||'未命名书籍';
  const writer=author(src.replace(name,''));
  return {name,author:writer.length===src.length?'':writer};
}
