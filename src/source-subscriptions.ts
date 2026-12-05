import 'core-js/actual/json/parse';
import 'core-js/actual/json/raw-json';

export type SourceSubscription={url:string;id?:number|string;name?:string;type?:number;customOrder?:number;update?:number;updated?:number;count?:number;autoUpdate?:boolean;updateInterval?:number;silentUpdate?:boolean;js?:string|null;[key:string]:unknown};
export const SUBSCRIPTION_ERRORS={
  emptyUrl:'订阅地址不能为空',
  duplicateUrl:'此订阅地址已存在',
  duplicateKey:'此订阅标识已存在',
  ambiguousKey:'存在重复订阅标识，无法安全修改',
  notFound:'此订阅已不存在',
  targetNotFound:'目标订阅已不存在',
  editConflict:'此订阅已在其他位置修改，请重新打开编辑',
  orderConflict:'排序已变化，请重试',
  invalidInterval:'更新间隔必须是有效的非负整数',
} as const;
export const isBookSubscription=(entry:SourceSubscription)=>entry.type===undefined||entry.type===0;
export const subscriptionKey=(entry:SourceSubscription)=>entry.id!==undefined?`id:${entry.id}`:JSON.stringify([entry.type??0,entry.url]);
export const canUpdateSubscription=(entry:SourceSubscription)=>[0,1,2,3].includes(entry.type??0)&&/^https?:\/\//i.test(entry.url)&&!entry.js?.trim();
export function subscriptionTypeName(entry:SourceSubscription) {return ['书源','订阅源','替换规则','自动识别'][entry.type??0]||`规则类型 ${entry.type}`;}
function indexedSorted(entries:SourceSubscription[]) {
  return entries.map((row,index)=>({row,index})).sort((a,b)=>(a.row.customOrder??0)-(b.row.customOrder??0)||String(a.row.id??'').localeCompare(String(b.row.id??''),undefined,{numeric:true}));
}
export function sortedSubscriptions(entries:SourceSubscription[]) {
  return indexedSorted(entries).map(item=>item.row);
}
export function filterSubscriptions(entries:SourceSubscription[],query='') {
  const text=query.trim().toLowerCase();
  return sortedSubscriptions(entries).filter(row=>!text||String(row.name??'').toLowerCase().includes(text)||row.url.toLowerCase().includes(text));
}
export function subscriptionSnapshot(entry:SourceSubscription) {
  return JSON.stringify(entry,(_key,value)=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value);
}
function asBool(value:unknown) {
  return value===true||value===1;
}
function isBoolLike(value:unknown) {
  return value===undefined||typeof value==='boolean'||value===0||value===1;
}
function nextSubscriptionId(entries:SourceSubscription[],start:number):number|string {
  const used=new Set(entries.map(row=>String(row.id)));
  let id=Number.isSafeInteger(start)?start:Date.now();
  while(id<=Number.MAX_SAFE_INTEGER&&used.has(String(id)))id++;
  if(Number.isSafeInteger(id)&&!used.has(String(id)))return id;
  let candidate=1;
  while(candidate<=Number.MAX_SAFE_INTEGER&&used.has(String(candidate)))candidate++;
  if(Number.isSafeInteger(candidate)&&!used.has(String(candidate)))return candidate;
  let big=BigInt(Number.MAX_SAFE_INTEGER)+1n;
  while(used.has(big.toString()))big++;
  return big.toString();
}
function nextSubscriptionOrder(entries:SourceSubscription[]) {
  return Math.max(0,...entries.map(row=>Number.isFinite(row.customOrder)?row.customOrder!:0))+1;
}
function editableValues(entry:SourceSubscription) {
  return {type:entry.type??0,name:entry.name??'',url:entry.url.trim(),autoUpdate:asBool(entry.autoUpdate),updateInterval:entry.updateInterval??0,silentUpdate:asBool(entry.silentUpdate)};
}
function validateEditableDraft(draft:SourceSubscription) {
  if(!draft||typeof draft!=='object'||Array.isArray(draft)||typeof draft.url!=='string')throw new Error('备份规则订阅损坏');
  if(!draft.url.trim())throw new Error(SUBSCRIPTION_ERRORS.emptyUrl);
  if(draft.type!==undefined&&!Number.isInteger(draft.type))throw new Error('备份规则订阅损坏');
  if(draft.name!=null&&typeof draft.name!=='string')throw new Error('备份规则订阅损坏');
  if(!isBoolLike(draft.autoUpdate))throw new Error('备份规则订阅损坏');
  if(!isBoolLike(draft.silentUpdate))throw new Error('备份规则订阅损坏');
  if(draft.updateInterval!==undefined&&(!Number.isInteger(draft.updateInterval)||draft.updateInterval<0||draft.updateInterval>2147483647))throw new Error(SUBSCRIPTION_ERRORS.invalidInterval);
}
function matchingIndexes(entries:SourceSubscription[],key:string) {
  const matches:number[]=[];
  for(let index=0;index<entries.length;index++)if(subscriptionKey(entries[index])===key)matches.push(index);
  return matches;
}
function assertBaselineOrderConsistent(sortedKeys:readonly string[],baselineOrder:readonly string[]) {
  const currentSet=new Set(sortedKeys),baselineSet=new Set(baselineOrder);
  const baselineCommon=baselineOrder.filter(key=>currentSet.has(key));
  const currentCommon=sortedKeys.filter(key=>baselineSet.has(key));
  if(baselineCommon.length!==currentCommon.length||baselineCommon.some((key,index)=>currentCommon[index]!==key))throw new Error(SUBSCRIPTION_ERRORS.orderConflict);
}
export function newSubscription(entries:SourceSubscription[],now=Date.now()):SourceSubscription {
  return {id:nextSubscriptionId(entries,now),name:'',url:'',type:0,customOrder:nextSubscriptionOrder(entries),autoUpdate:false,updateInterval:0,silentUpdate:false};
}
export function createSubscription(entries:SourceSubscription[],draft:SourceSubscription,now=Date.now()):{entries:SourceSubscription[];entry:SourceSubscription;changed:true} {
  validateEditableDraft(draft);
  if(draft.id!==undefined&&(typeof draft.id==='string'?!/^(0|-?[1-9]\d*)$/.test(draft.id):!Number.isSafeInteger(draft.id)))throw new Error('备份规则订阅损坏');
  const url=draft.url.trim();
  if(entries.some(row=>row.url.trim()===url))throw new Error(SUBSCRIPTION_ERRORS.duplicateUrl);
  const id=typeof draft.id==='number'&&Number.isSafeInteger(draft.id)?nextSubscriptionId(entries,draft.id):typeof draft.id==='string'&&!entries.some(row=>String(row.id)===draft.id)?draft.id:nextSubscriptionId(entries,now);
  const autoUpdate=asBool(draft.autoUpdate);
  const entry:SourceSubscription={...draft,id,name:draft.name??'',url,type:draft.type??0,customOrder:nextSubscriptionOrder(entries),autoUpdate,updateInterval:autoUpdate?(draft.updateInterval??0):0,silentUpdate:autoUpdate&&asBool(draft.silentUpdate)};
  validateSubscriptions([entry]);
  return {entries:[...entries,entry],entry,changed:true};
}
export function mergeSubscriptionEdit(entries:SourceSubscription[],baseline:SourceSubscription,draft:SourceSubscription):{entries:SourceSubscription[];entry:SourceSubscription;changed:boolean} {
  validateEditableDraft(draft);
  const key=subscriptionKey(baseline),matches=matchingIndexes(entries,key);
  if(!matches.length)throw new Error(SUBSCRIPTION_ERRORS.notFound);
  if(matches.length>1)throw new Error(SUBSCRIPTION_ERRORS.ambiguousKey);
  const index=matches[0],current=entries[index];
  const base=editableValues(baseline),curr=editableValues(current),nextDraft=editableValues(draft);
  const patch:Partial<SourceSubscription>={};
  const urlEdited=nextDraft.url!==base.url||(draft.url!==baseline.url&&nextDraft.url!==baseline.url);
  if(urlEdited) {
    if(curr.url!==base.url&&curr.url!==nextDraft.url)throw new Error(SUBSCRIPTION_ERRORS.editConflict);
    if(current.url!==nextDraft.url)patch.url=nextDraft.url;
  }
  for(const field of ['type','name','autoUpdate','updateInterval','silentUpdate'] as const) {
    if(nextDraft[field]!==base[field]) {
      if(curr[field]!==base[field]&&curr[field]!==nextDraft[field])throw new Error(SUBSCRIPTION_ERRORS.editConflict);
      if(curr[field]!==nextDraft[field])(patch as Record<string,unknown>)[field]=nextDraft[field];
    }
  }
  const localTouchedAuto=nextDraft.autoUpdate!==base.autoUpdate||nextDraft.updateInterval!==base.updateInterval||nextDraft.silentUpdate!==base.silentUpdate;
  const concurrentTouchedAuto=curr.autoUpdate!==base.autoUpdate||curr.updateInterval!==base.updateInterval||curr.silentUpdate!==base.silentUpdate;
  if(localTouchedAuto&&concurrentTouchedAuto) {
    const mergedAuto=patch.autoUpdate!==undefined?asBool(patch.autoUpdate):curr.autoUpdate;
    const mergedInterval=patch.updateInterval??curr.updateInterval;
    const mergedSilent=patch.silentUpdate!==undefined?asBool(patch.silentUpdate):curr.silentUpdate;
    if(!mergedAuto&&(mergedSilent||mergedInterval>0))throw new Error(SUBSCRIPTION_ERRORS.editConflict);
  }
  if(!Object.keys(patch).length)return {entries,entry:current,changed:false};
  const saved:SourceSubscription={...current,...patch};
  if(saved.url.trim()!==current.url.trim()&&entries.some((row,i)=>i!==index&&row.url.trim()===saved.url.trim()))throw new Error(SUBSCRIPTION_ERRORS.duplicateUrl);
  const nextKey=subscriptionKey(saved);
  if(nextKey!==key&&entries.some((row,i)=>i!==index&&subscriptionKey(row)===nextKey))throw new Error(SUBSCRIPTION_ERRORS.duplicateKey);
  validateSubscriptions([saved]);
  return {entries:entries.map((row,i)=>i===index?saved:row),entry:saved,changed:true};
}
export function editSubscription(entries:SourceSubscription[],draft:SourceSubscription,key='') {
  const old=key?entries.find(row=>subscriptionKey(row)===key):undefined,url=draft.url.trim();
  if(!url)throw new Error(SUBSCRIPTION_ERRORS.emptyUrl);
  if(key&&!old)throw new Error(SUBSCRIPTION_ERRORS.notFound);
  if((!old||url!==old.url.trim())&&entries.some(row=>subscriptionKey(row)!==key&&row.url.trim()===url))throw new Error(SUBSCRIPTION_ERRORS.duplicateUrl);
  if(draft.updateInterval!==undefined&&(!Number.isInteger(draft.updateInterval)||draft.updateInterval<0||draft.updateInterval>2147483647))throw new Error(SUBSCRIPTION_ERRORS.invalidInterval);
  const saved={...old,...draft,url};validateSubscriptions([saved]);
  return old?entries.map(row=>subscriptionKey(row)===key?saved:row):[...entries,saved];
}
export function renumberSubscriptionEntries(entries:SourceSubscription[],baselineOrder?:readonly string[]):{entries:SourceSubscription[];changedCount:number} {
  if(!entries.length)return {entries,changedCount:0};
  const ordered=indexedSorted(entries);
  if(baselineOrder)assertBaselineOrderConsistent(ordered.map(item=>subscriptionKey(item.row)),baselineOrder);
  const orderByIndex=new Map(ordered.map((item,position)=>[item.index,position+1]));
  let changedCount=0;
  const next=entries.map((row,index)=>{
    const nextOrder=orderByIndex.get(index)!;
    if(row.customOrder===nextOrder)return row;
    changedCount++;return {...row,customOrder:nextOrder};
  });
  return changedCount?{entries:next,changedCount}:{entries,changedCount:0};
}
export function renumberSubscriptions(entries:SourceSubscription[]) {
  return renumberSubscriptionEntries(entries).entries;
}
function applyRelativeReorder(entries:SourceSubscription[],movedIndex:number,targetIndex:number,after:boolean):{entries:SourceSubscription[];changed:boolean} {
  const ordered=indexedSorted(entries),orders=ordered.map(item=>item.row.customOrder??0);
  const oldPos=ordered.findIndex(item=>item.index===movedIndex);
  const reordered=[...ordered];
  const [moved]=reordered.splice(oldPos,1);
  const targetPos=reordered.findIndex(item=>item.index===targetIndex);
  const newPos=targetPos+(after?1:0);
  if(newPos===oldPos)return {entries,changed:false};
  reordered.splice(newPos,0,moved);
  const duplicate=new Set(orders).size!==orders.length;
  const orderByIndex=new Map(reordered.map((item,position)=>[item.index,duplicate?position+1:orders[position]]));
  let changed=false;
  const next=entries.map((row,index)=>{
    const nextOrder=orderByIndex.get(index)!;
    if(row.customOrder===nextOrder||(row.customOrder===undefined&&nextOrder===0&&!duplicate))return row;
    changed=true;return {...row,customOrder:nextOrder};
  });
  return changed?{entries:next,changed:true}:{entries,changed:false};
}
export function reorderSubscriptionEntries(entries:SourceSubscription[],key:string,target:string,after:boolean,baselineOrder?:readonly string[]):{entries:SourceSubscription[];changed:boolean} {
  if(key===target)return {entries,changed:false};
  const keyMatches=matchingIndexes(entries,key),targetMatches=matchingIndexes(entries,target);
  if(!keyMatches.length)throw new Error(SUBSCRIPTION_ERRORS.notFound);
  if(!targetMatches.length)throw new Error(SUBSCRIPTION_ERRORS.targetNotFound);
  if(keyMatches.length>1||targetMatches.length>1)throw new Error(SUBSCRIPTION_ERRORS.ambiguousKey);
  if(baselineOrder) {
    if(baselineOrder.filter(item=>item===key).length!==1||baselineOrder.filter(item=>item===target).length!==1)throw new Error(SUBSCRIPTION_ERRORS.orderConflict);
    assertBaselineOrderConsistent(indexedSorted(entries).map(item=>subscriptionKey(item.row)),baselineOrder);
  }
  return applyRelativeReorder(entries,keyMatches[0],targetMatches[0],after);
}
export function moveSubscriptionRelative(entries:SourceSubscription[],key:string,target:string,after:boolean) {
  if(key===target)return entries;
  const keyMatches=matchingIndexes(entries,key),targetMatches=matchingIndexes(entries,target);
  if(keyMatches.length!==1||targetMatches.length!==1)return entries;
  return applyRelativeReorder(entries,keyMatches[0],targetMatches[0],after).entries;
}
export function validateSubscriptions(value:unknown):asserts value is SourceSubscription[] {
  if(!Array.isArray(value)||value.some(row=>!row||typeof row!=='object'||Array.isArray(row)||typeof row.url!=='string'||row.type!==undefined&&!Number.isInteger(row.type)||row.id!==undefined&&(typeof row.id==='string'?!row.id||row.id==='-0':!Number.isSafeInteger(row.id))||row.customOrder!==undefined&&!Number.isFinite(row.customOrder)||row.updateInterval!==undefined&&(!Number.isInteger(row.updateInterval)||row.updateInterval<0||row.updateInterval>2147483647)||row.js!=null&&typeof row.js!=='string'))throw new Error('备份规则订阅损坏');
}
export function parseSubscriptions(text:string):SourceSubscription[] {
  const ids=new WeakMap<object,string>();
  const raw=JSON.parse(text,function(this:object,key:string,value:any,context?:{source?:string}) {
    if(key==='id'&&typeof value==='number'&&!Number.isSafeInteger(value)&&context?.source&&/^-?\d+$/.test(context.source))ids.set(this,context.source);
    return value;
  });
  const rows=Array.isArray(raw)?raw.map(row=>row&&typeof row==='object'&&ids.has(row)?{...row,id:ids.get(row)!}:row):raw;
  validateSubscriptions(rows);
  return rows;
}
export function serializeSubscriptions(entries:SourceSubscription[]) {
  return JSON.stringify(entries.map(row=>typeof row.id==='string'&&/^(0|-?[1-9]\d*)$/.test(row.id)?{...row,id:(JSON as any).rawJSON(row.id)}:row));
}
export function mergeSubscriptions(current:SourceSubscription[],incoming:SourceSubscription[]) {
  const entries=new Map(current.map(row=>[subscriptionKey(row),row]));
  for(const row of incoming)entries.set(subscriptionKey(row),row);
  return [...entries.values()];
}
export function migrateSourceSubscriptions(preferences:Record<string,any>) {
  const current:unknown=preferences.sourceSubscriptions;
  if(current!==undefined)validateSubscriptions(current);
  if(preferences.sourceSubscriptionsVersion===1)return;
  const archived=preferences.legacyBackupFiles?.['sourceSub.json'];
  const legacy=archived?parseSubscriptions(new TextDecoder().decode(Uint8Array.from(atob(archived),char=>char.charCodeAt(0)))):preferences.legacyMigration?.tables?.ruleSubs;
  if(legacy!==undefined) {
    validateSubscriptions(legacy);
    if(current===undefined)preferences.sourceSubscriptions=legacy;
    else {
      const mapped=current.map(row=>({...legacy.find(original=>row.id!==undefined?subscriptionKey(original)===subscriptionKey(row):original.url===row.url&&(original.type??0)===(row.type??0)),...row}));
      const retained=legacy.filter(row=>!isBookSubscription(row)||mapped.some(entry=>subscriptionKey(entry)===subscriptionKey(row)));
      preferences.sourceSubscriptions=mergeSubscriptions(retained,mapped);
    }
  }
  if(preferences.sourceSubscriptions!==undefined)preferences.sourceSubscriptionsVersion=1;
}
export function updateBookSubscription(entries:SourceSubscription[],url:string,count:number,now=Date.now(),key='') {
  const trimmed=url.trim();
  if(!trimmed)throw new Error(SUBSCRIPTION_ERRORS.emptyUrl);
  const matches:number[]=[];
  for(let index=0;index<entries.length;index++) {
    const row=entries[index];
    if(key?subscriptionKey(row)===key:isBookSubscription(row)&&row.url.trim()===trimmed)matches.push(index);
  }
  if(key&&!matches.length)throw new Error(SUBSCRIPTION_ERRORS.notFound);
  if(matches.length>1)throw new Error(SUBSCRIPTION_ERRORS.ambiguousKey);
  const index=matches.length===1?matches[0]:-1,old=index>=0?entries[index]:undefined;
  if(old&&(!isBookSubscription(old)||!canUpdateSubscription(old)))throw new Error('暂不支持此规则订阅更新');
  const id=old?.id??nextSubscriptionId(entries,now);
  const customOrder=old?.customOrder!==undefined&&Number.isFinite(old.customOrder)?old.customOrder:nextSubscriptionOrder(entries);
  const entry:SourceSubscription={...old,id,name:old?.name??trimmed,type:old?.type??0,customOrder,autoUpdate:old?.autoUpdate??false,url:trimmed,updated:now,update:now,count};
  validateSubscriptions([entry]);
  return index>=0?entries.map((row,i)=>i===index?entry:row):[...entries,entry];
}
export function recordSubscriptionImport(entries:SourceSubscription[],key:string,count:number,now=Date.now()) {
  const matches=matchingIndexes(entries,key);
  if(!matches.length)throw new Error(SUBSCRIPTION_ERRORS.notFound);
  if(matches.length>1)throw new Error(SUBSCRIPTION_ERRORS.ambiguousKey);
  const target=matches[0];
  return entries.map((row,index)=>index===target?{...row,update:now,updated:now,count}:row);
}
