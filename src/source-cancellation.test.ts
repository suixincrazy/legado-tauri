import 'fake-indexeddb/auto';
import {afterEach,expect,it,vi} from 'vitest';
import {searchSource,exploreKinds} from './sources';
import {exploreUi} from './source-explore';
import {fetchText} from './network';
import {SourceRuntime} from './source-runtime';
import * as storage from './storage';
import type {Source} from './model';

vi.mock('./network',()=>({fetchText:vi.fn()}));
afterEach(()=>vi.resetAllMocks());
const source:Source={bookSourceUrl:'https://cancel.test',bookSourceName:'Public cancel',searchUrl:'/slow',ruleSearch:{bookList:'a',name:'text',bookUrl:'href'}};
for(const mode of ['rule','mainJs','library','category','action','viewName'] as const)it(`cancels ${mode} network work through the actual runtime and preserves explicit saves`,async()=>{
  const controller=new AbortController();let started!:()=>void;const ready=new Promise<void>(resolve=>{started=resolve;});
  vi.mocked(fetchText).mockImplementation((_request,signal)=>new Promise((_resolve,reject)=>{if(mode==='category')expect(signal).toBeInstanceOf(AbortSignal);else expect(signal).toBe(controller.signal);signal!.addEventListener('abort',()=>reject(new DOMException('Public cancel','AbortError')),{once:true});started();}));
  const fixture={...source,bookSourceUrl:source.bookSourceUrl+'/'+mode};const execution={signal:controller.signal};
  const task=mode==='rule'?searchSource(fixture,'public',false,undefined,1,execution):mode==='mainJs'?searchSource({...fixture,mainJs:'function search(){java.ajax("/slow");return []}'},'public',false,undefined,1,execution):mode==='library'?searchSource({...fixture,jsLib:JSON.stringify({public:fixture.bookSourceUrl+'/lib.js'})},'public',false,undefined,1,execution):mode==='category'?exploreKinds({...fixture,exploreUrl:'@js:java.ajax("/slow")'},execution):exploreUi(fixture,mode==='viewName'?[{title:'Public',viewName:'java.ajax("/slow")'}]:[],mode==='action'?{title:'Action',action:'infoMap.put("kept","saved");infoMap.saveNow();java.ajax("/slow");infoMap.put("late","bad");infoMap.saveNow();'}:undefined,execution);
  const rejected=expect(task).rejects.toMatchObject({name:'AbortError'});await ready;controller.abort();await rejected;
  expect(fetchText).toHaveBeenCalledTimes(1);
  const vm=new SourceRuntime(fixture);try{await vm.initialize();if(mode==='action'){expect(await vm.evaluate('infoMap.get("kept")')).toBe('saved');expect(await vm.evaluate('infoMap.get("late")')).not.toBe('bad');}}finally{await vm.close();}
  vi.mocked(fetchText).mockResolvedValue({url:fixture.bookSourceUrl,body:'<a href="/fresh">Fresh</a>',status:200});
  expect((await searchSource(fixture,'fresh',false,undefined,1,{signal:new AbortController().signal}))[0].name).toBe('Fresh');
});
it('rejects already aborted work before creating any request or writing discovery defaults',async()=>{
  const before=await storage.sourceState(source.bookSourceUrl);const controller=new AbortController();controller.abort();
  await expect(searchSource(source,'ignored',false,undefined,1,{signal:controller.signal})).rejects.toMatchObject({name:'AbortError'});
  await expect(exploreUi(source,[{title:'Order',type:'select',default:'new'}],undefined,{signal:controller.signal})).rejects.toMatchObject({name:'AbortError'});
  expect(fetchText).not.toHaveBeenCalled();expect(await storage.sourceState(source.bookSourceUrl)).toEqual(before);
});
