import type {Source} from './model';

export type SourceCheckTarget={source:Source;revision?:string};
export type SourceCheckResult=Pick<Source,'respondTime'|'checkResult'>&{annotations?:{groups:string[];writeComment:boolean}};
export const sourceSnapshot=(source:Source)=>JSON.stringify(source,(_key,value)=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value);
