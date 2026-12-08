import type {HttpTtsRule} from './http-tts-rules';

export type HttpTtsChoice={id:string;name:string;group:string};
export type HttpTtsSelection={speaker:string;emotion:string};
export const defaultHttpTtsSelection:HttpTtsSelection={speaker:'',emotion:''};
function catalog(raw:unknown,names:string[],ids:string[]):HttpTtsChoice[]{
  if(raw==null||raw==='')return [];
  if(typeof raw!=='string'||raw.length>1024*1024)throw new Error('HTTP 语音目录需要 JSON 文本，最多 1 Mi 字符');
  const parsed=JSON.parse(raw),rows=Array.isArray(parsed)?parsed:parsed&&typeof parsed==='object'?[parsed]:null;
  if(!rows)throw new Error('HTTP 语音目录需要数组或对象');
  const flat:HttpTtsChoice[]=[],grouped:HttpTtsChoice[]=[];
  const first=(row:Record<string,unknown>,keys:string[])=>{for(const key of keys){const value=row[key];if(['string','number','boolean'].includes(typeof value)&&String(value).trim())return String(value);}return '';};
  const add=(row:unknown,group:string,list:HttpTtsChoice[])=>{if(!row||typeof row!=='object'||Array.isArray(row))return;const id=first(row as Record<string,unknown>,ids),name=first(row as Record<string,unknown>,names);if(id&&name)list.push({id,name,group});};
  for(const row of rows){if(row&&Array.isArray(row.items)){for(const item of row.items)add(item,typeof row.groupName==='string'?row.groupName:'',grouped);}else add(row,'',flat);}
  const seen=new Set<string>();return [...flat,...grouped].filter(row=>{if(seen.has(row.id))return false;seen.add(row.id);return true;});
}
export function httpTtsCatalog(rule:HttpTtsRule){
  return {speakers:catalog(rule.speakersJson,['speakerName','name'],['toneID','toneId','tone_id']),emotions:catalog(rule.emotionsJson,['emotionName','name'],['emotionTag','tag','value'])};
}
export function httpTtsBindings(rule:HttpTtsRule,selection:HttpTtsSelection=defaultHttpTtsSelection){
  const {speakers,emotions}=httpTtsCatalog(rule),speaker=speakers.find(row=>row.id===selection.speaker),emotion=emotions.find(row=>row.id===selection.emotion);
  if(selection.speaker&&!speaker||selection.emotion&&!emotion)throw new Error('所选 HTTP 语音或情绪已移除，请重新选择');
  return {currentToneID:speaker?.id||'',currentSpeakerName:speaker?.name||'',currentEmotionName:emotion?.name||'',currentEmotionTag:emotion?.id||''};
}
export function validateHttpTtsSelections(value:unknown):Record<string,HttpTtsSelection>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('HTTP 语音选择设置损坏');
  for(const [key,row] of Object.entries(value))if(!/^http:-?\d+$/.test(key)||!row||typeof row!=='object'||Array.isArray(row)||typeof row.speaker!=='string'||typeof row.emotion!=='string'||row.speaker.length>65536||row.emotion.length>65536)throw new Error('HTTP 语音选择设置损坏');
  return value as Record<string,HttpTtsSelection>;
}
