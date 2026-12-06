import {openDB} from 'idb';
import type {Source} from './model';
import type {ExploreKind} from './sources';
import {checkSourceCancelled,type SourceExecution} from './source-trace';

let database:ReturnType<typeof openDB>|undefined;
const db=()=>database??=openDB('legado-explore-cache',1,{upgrade(db){db.createObjectStore('categories');}});
const active=new Map<string,Set<{controller:AbortController;fingerprint:string}>>();
const copy=(items:ExploreKind[]):ExploreKind[]=>JSON.parse(JSON.stringify(items));
const fingerprint=(source:Source)=>JSON.stringify(source,(_key,value)=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value);

export async function clearExploreCache(keys?:readonly string[]) {
  const abort=()=>{for(const [key,tasks] of active)if(!keys||keys.includes(key))for(const task of tasks)task.controller.abort();};
  abort();const cache=await db();abort();const tx=cache.transaction('categories','readwrite');
  if(keys)for(const key of new Set(keys))tx.store.delete(key);else tx.store.clear();
  await tx.done;
}

export async function cachedExploreKinds(source:Source,execution:SourceExecution|undefined,load:(execution:SourceExecution)=>Promise<ExploreKind[]>):Promise<ExploreKind[]> {
  checkSourceCancelled(execution?.signal);
  if(execution?.session)return load(execution);
  const key=source.bookSourceUrl,config=fingerprint(source),controller=new AbortController();
  const tasks=active.get(key)??new Set();active.set(key,tasks);
  for(const task of tasks)if(task.fingerprint!==config)task.controller.abort();
  const task={controller,fingerprint:config};tasks.add(task);
  const stop=()=>controller.abort();execution?.signal?.addEventListener('abort',stop,{once:true});
  try{
    const cache=await db();checkSourceCancelled(controller.signal);
    const existing=await cache.get('categories',key);checkSourceCancelled(controller.signal);
    if(existing?.fingerprint===config&&Array.isArray(existing.items))return copy(existing.items);
    if(existing){await cache.delete('categories',key);checkSourceCancelled(controller.signal);}
    const items=await load({...execution,signal:controller.signal});checkSourceCancelled(controller.signal);
    if(!items.some(item=>item.title.startsWith('ERROR:'))){
      const tx=cache.transaction('categories','readwrite');
      const abort=()=>{try{tx.abort();}catch{/* The cache write may already have completed. */}};
      controller.signal.addEventListener('abort',abort,{once:true});
      try{await tx.store.put({fingerprint:config,items:copy(items)},key);await tx.done;}
      catch(error){await tx.done.catch(()=>{});checkSourceCancelled(controller.signal);throw error;}
      finally{controller.signal.removeEventListener('abort',abort);}
    }
    checkSourceCancelled(controller.signal);return copy(items);
  }finally{
    execution?.signal?.removeEventListener('abort',stop);tasks.delete(task);if(!tasks.size&&active.get(key)===tasks)active.delete(key);
  }
}
