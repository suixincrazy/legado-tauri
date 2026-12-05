import 'fake-indexeddb/auto';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {checkSourceBatch} from './source-check-batch';
import {defaultSourceCheckOptions} from './source-check-options';
import {fetchText} from './network';
import * as storage from './storage';
import type {Source} from './model';

vi.mock('./network',()=>({fetchText:vi.fn()}));
const sources:Source[]=Array.from({length:6},(_,i)=>({bookSourceUrl:'https://public-batch.test/'+i,bookSourceName:'Public '+i,searchUrl:'/search/'+i,ruleSearch:{bookList:'a',name:'text',bookUrl:'href'},respondTime:5,extra:{preserved:i}}));
const options={...defaultSourceCheckOptions,concurrency:2,discovery:false,info:false,toc:false,content:false};
let requests:string[],pending:Map<string,()=>void>,aborted:string[],active:number,peak:number;
const events=()=>({stage:vi.fn(),result:vi.fn(async()=>{})});
beforeEach(async()=>{
  await storage.all('sources');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();await storage.saveSources(sources);
  requests=[];pending=new Map();aborted=[];active=0;peak=0;
  vi.mocked(fetchText).mockImplementation((request,signal)=>new Promise((resolve,reject)=>{
    const id=new URL(request.url).pathname.split('/').at(-1)!;requests.push(id);active++;peak=Math.max(peak,active);
    const finish=()=>{active--;pending.delete(id);signal?.removeEventListener('abort',stop);};
    const stop=()=>{finish();aborted.push(id);reject(new DOMException('Stopped','AbortError'));};
    pending.set(id,()=>{finish();resolve({url:request.url,status:200,body:'<a href="/book">Public</a>'});});
    signal?.addEventListener('abort',stop,{once:true});
  }));
});
afterEach(()=>vi.restoreAllMocks());
const waitRequests=(count:number)=>vi.waitFor(()=>expect(requests).toHaveLength(count),{timeout:3000});
async function start(concurrency=2,timeoutSeconds=180,event=events()){
  const controller=new AbortController(),targets=await storage.sourceCheckTargets(sources);
  const task=checkSourceBatch(targets,'Public',{...options,concurrency,timeoutSeconds},controller.signal,event);
  return {controller,task,event};
}
for(const concurrency of [1,2,4])it('limits overlapping requests to '+concurrency+' and refills completed slots',async()=>{
  const run=await start(concurrency);await waitRequests(concurrency);
  for(let i=0;i<sources.length;i++){await vi.waitFor(()=>expect(pending.has(String(i))).toBe(true));pending.get(String(i))!();await waitRequests(Math.min(sources.length,i+1+concurrency));}
  expect(await run.task).toEqual({saved:6,skipped:0});expect(peak).toBe(concurrency);expect(active).toBe(0);expect(run.event.result.mock.calls).toHaveLength(6);
  expect((await storage.all<Source>('sources')).every(s=>s.checkResult?.status==='ok')).toBe(true);
});
it('persists a fast source while another is pending, then cancels all active work without starting the queue',async()=>{
  const run=await start();const rejected=expect(run.task).rejects.toMatchObject({name:'AbortError'});await waitRequests(2);pending.get('1')!();await waitRequests(3);
  expect((await storage.all<Source>('sources'))[1].checkResult?.status).toBe('ok');run.controller.abort();await rejected;
  expect(aborted.sort()).toEqual(['0','2']);expect(requests).toEqual(['0','1','2']);const stored=await storage.all<Source>('sources');expect(stored.filter((_,i)=>i!==1)).toEqual(sources.filter((_,i)=>i!==1));
});
it('gives a queued source its full deadline and continues after individual timeouts',async()=>{
  const run=await start(2,1);await waitRequests(2);await waitRequests(4);expect(aborted.sort()).toEqual(['0','1']);
  pending.get('2')!();pending.get('3')!();await waitRequests(6);pending.get('4')!();pending.get('5')!();expect(await run.task).toEqual({saved:6,skipped:0});
  const stored=await storage.all<Source>('sources');expect(stored.slice(0,2).map(s=>s.checkResult?.message)).toEqual(['校验超时（1 秒）','校验超时（1 秒）']);expect(stored.slice(2).every(s=>s.checkResult?.status==='ok')).toBe(true);
});
it('rejects concurrent edits, deletion, identical recreation and queued edits without overwriting current values',async()=>{
  const run=await start(4);await waitRequests(4);
  const edited={...sources[0],bookSourceName:'Edited'},queued={...sources[4],extra:{changed:true}};
  await storage.saveSources([edited,queued],[sources[1].bookSourceUrl,sources[2].bookSourceUrl]);await storage.saveSources([sources[2]]);
  for(let i=0;i<6;i++){await vi.waitFor(()=>expect(pending.has(String(i))).toBe(true));pending.get(String(i))!();}
  expect(await run.task).toEqual({saved:2,skipped:4});const stored=await storage.all<Source>('sources');expect(stored.find(s=>s.bookSourceUrl===edited.bookSourceUrl)).toEqual(edited);expect(stored.find(s=>s.bookSourceUrl===sources[1].bookSourceUrl)).toBeUndefined();expect(stored.find(s=>s.bookSourceUrl===sources[2].bookSourceUrl)).toEqual(sources[2]);expect(stored.find(s=>s.bookSourceUrl===queued.bookSourceUrl)).toEqual(queued);
});
it('continues after a normal source failure',async()=>{
  const bad={...sources[0],searchUrl:''};await storage.saveSources([bad]);const targets=await storage.sourceCheckTargets([bad,...sources.slice(1)]),task=checkSourceBatch(targets,'Public',options,new AbortController().signal,events());
  for(let i=1;i<6;i++){await vi.waitFor(()=>expect(pending.has(String(i))).toBe(true));pending.get(String(i))!();}
  expect(await task).toEqual({saved:6,skipped:0});expect((await storage.all<Source>('sources'))[0].checkResult?.status).toBe('error');
});
for(const origin of ['storage','refresh'])it('cancels peers and waits for their release after '+origin+' failure',async()=>{
  let release!:()=>void,slowSignal:AbortSignal|undefined;
  vi.mocked(fetchText).mockImplementationOnce((request,signal)=>new Promise(resolve=>{requests.push('0');slowSignal=signal;release=()=>resolve({url:request.url,status:200,body:'<a href="/book">Public</a>'});}));
  const event=events();if(origin==='storage')vi.spyOn(storage,'saveSourceCheck').mockRejectedValueOnce(Error('Public save failed'));else event.result.mockRejectedValueOnce(Error('Public refresh failed'));
  const run=await start(2,180,event),rejected=expect(run.task).rejects.toThrow('Public');let settled=false;void run.task.then(()=>{settled=true;},()=>{settled=true;});
  await waitRequests(2);pending.get('1')!();await vi.waitFor(()=>expect(slowSignal?.aborted).toBe(true));expect(settled).toBe(false);expect(requests).toEqual(['0','1']);release();await rejected;expect((await storage.all<Source>('sources'))[0]).toEqual(sources[0]);
});
it('serializes refresh notifications while allowing completed results to be committed',async()=>{
  let release!:()=>void;const event=events();event.result.mockImplementationOnce(()=>new Promise<void>(resolve=>{release=resolve;}));
  const run=await start(2,180,event);await waitRequests(2);pending.get('0')!();pending.get('1')!();await vi.waitFor(async()=>expect((await storage.all<Source>('sources')).filter(s=>s.checkResult)).toHaveLength(2));expect(event.result).toHaveBeenCalledTimes(1);
  release();await waitRequests(4);pending.get('2')!();pending.get('3')!();await waitRequests(6);pending.get('4')!();pending.get('5')!();await run.task;expect(event.result.mock.calls.map(call=>(call as unknown[])[3])).toEqual([1,2,3,4,5,6]);
});
