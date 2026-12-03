import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {RssSourceDebugger} from './RssSourceDebugger';
import type {Feed} from './model';
import * as storage from './storage';
import {debugRssSource,type RssDebugResult} from './rss-debug';

vi.mock('./rss-debug',async original=>({...await original<typeof import('./rss-debug')>(),debugRssSource:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const feed:Feed={id:'public-debug',name:'Public debug',url:'https://rss.test/source',legacy:{sourceUrl:'https://rss.test/source',ruleContent:'main@text'}};
const categories:RssDebugResult={categories:[{name:'News',url:'https://rss.test/list'}]};
const article={sourceUrl:feed.url,sourceName:feed.name,url:'https://rss.test/body',title:'Public article',content:'Summary'};
let dispose:(()=>Promise<void>)|undefined;
beforeEach(async()=>{await storage.all('feeds');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();vi.mocked(debugRssSource).mockReset();await storage.put('feeds',feed.id,feed);});
afterEach(async()=>{await dispose?.();dispose=undefined;});
async function page(){
 const host=document.createElement('div');document.body.append(host);const root=createRoot(host),close=vi.fn();
 await act(async()=>root.render(<RssSourceDebugger feed={feed} close={close}/>));
 dispose=async()=>{await act(async()=>root.unmount());host.remove();};
 const el=(label:string)=>[...host.querySelectorAll<HTMLElement>('button,input,select')].find(n=>n.getAttribute('aria-label')===label||n.textContent===label)!;
 const click=async(label:string)=>act(async()=>el(label).click());
 const choose=async(label:string,value:string)=>act(async()=>{const node=el(label) as HTMLSelectElement;node.value=value;node.dispatchEvent(new Event('change',{bubbles:true}));});
 const fill=async(value:string)=>act(async()=>{const node=el('订阅调试输入') as HTMLInputElement;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));});
 return {host,close,el,click,choose,fill};
}
function pending(){let resolve!:(value:RssDebugResult)=>void;const promise=new Promise<RssDebugResult>(done=>resolve=done);vi.mocked(debugRssSource).mockReturnValueOnce(promise);return resolve;}

it('waits for explicit start and re-reads the latest saved source',async()=>{
 const f=await page();expect(debugRssSource).not.toHaveBeenCalled();
 const latest={...feed,name:'Latest',legacy:{...feed.legacy!,sortUrl:'Changed::/changed'}};await storage.put('feeds',feed.id,latest);
 vi.mocked(debugRssSource).mockResolvedValue(categories);await f.click('开始调试');expect(vi.mocked(debugRssSource).mock.calls[0][0]).toEqual(latest);
 expect(f.host.textContent).toContain('调试完成');
});
it('does not resurrect a source removed while the debugger is open',async()=>{
 const f=await page();await storage.remove('feeds',feed.id);await f.click('开始调试');expect(debugRssSource).not.toHaveBeenCalled();expect(f.host.textContent).toContain('订阅源已移除');expect(await storage.all('feeds')).toEqual([]);
});
it.each(['停止调试','清空调试','关闭'])('aborts on %s and ignores late events and results',async action=>{
 const f=await page(),resolve=pending();await f.click('开始调试');const execution=vi.mocked(debugRssSource).mock.calls[0][3]!;
 await f.click(action);expect(execution.signal!.aborted).toBe(true);
 await act(async()=>{execution.onEvent?.({type:'log',phase:'explore',time:1,text:'Late event'});resolve(categories);});
 expect(f.host.textContent).not.toContain('Late event');expect(f.host.textContent).not.toContain('调试完成');expect(f.close).toHaveBeenCalledTimes(action==='关闭'?1:0);
});
it('unmount cancels in-flight work',async()=>{const f=await page(),resolve=pending();await f.click('开始调试');const execution=vi.mocked(debugRssSource).mock.calls[0][3]!;await dispose!();dispose=undefined;expect(execution.signal!.aborted).toBe(true);await act(async()=>resolve(categories));});
it('restart replaces the session and isolates an earlier response',async()=>{
 const f=await page(),resolve=pending();await f.click('开始调试');const first=vi.mocked(debugRssSource).mock.calls[0][3]!;
 vi.mocked(debugRssSource).mockResolvedValue({categories:[{name:'Latest result',url:'/latest'}]});await f.click('重新开始');
 const second=vi.mocked(debugRssSource).mock.calls[1][3]!;expect(first.signal!.aborted).toBe(true);expect(second.session).not.toBe(first.session);
 await act(async()=>resolve(categories));expect(f.host.textContent).toContain('Latest result');expect(f.host.textContent).not.toContain('News');
});
it('changing the target aborts pending work without sending a new request',async()=>{const f=await page(),resolve=pending();await f.click('开始调试');const signal=vi.mocked(debugRssSource).mock.calls[0][3]!.signal;await f.choose('订阅调试目标','content');expect(signal!.aborted).toBe(true);await act(async()=>resolve(categories));expect(debugRssSource).toHaveBeenCalledTimes(1);expect(f.host.textContent).not.toContain('News');});
it('selecting categories and articles only fills the next target',async()=>{
 const f=await page();vi.mocked(debugRssSource).mockResolvedValueOnce(categories);await f.click('开始调试');
 await act(async()=>f.host.querySelector<HTMLButtonElement>('.rss-debug-results button')!.click());expect(debugRssSource).toHaveBeenCalledTimes(1);expect((f.el('订阅调试输入') as HTMLInputElement).value).toBe('https://rss.test/list');
 vi.mocked(debugRssSource).mockResolvedValueOnce({list:{sourceName:feed.name,notice:'',articles:[article],next:null}});await f.click('开始调试');await f.click('调试正文 Public article');expect(debugRssSource).toHaveBeenCalledTimes(2);expect((f.el('订阅调试输入') as HTMLInputElement).value).toBe(article.url);
});
it('continues pagination with the committed query and session despite changed input or saved source',async()=>{
 const f=await page();await f.choose('订阅调试目标','search');await f.fill('original');
 const next={url:'https://rss.test/list?page=2',page:2,visited:[]};vi.mocked(debugRssSource).mockResolvedValueOnce({list:{sourceName:feed.name,notice:'',articles:[article],next}});
 await f.click('开始调试');const initial=vi.mocked(debugRssSource).mock.calls[0];await f.fill('changed');await storage.put('feeds',feed.id,{...feed,name:'Changed'});
 vi.mocked(debugRssSource).mockResolvedValueOnce({list:{sourceName:feed.name,notice:'',articles:[],next:null}});await f.click('调试下一页');const second=vi.mocked(debugRssSource).mock.calls[1];expect(second[0]).toEqual(initial[0]);expect(second[2]).toBe('original');expect(second[3]!.session).toBe(initial[3]!.session);expect(second[4]).toEqual(next);
});
it('bounds logs, filters them, and renders HTML responses only as text',async()=>{
 const f=await page();vi.mocked(debugRssSource).mockImplementation(async(_f,_t,_i,execution)=>{for(let i=0;i<230;i++)execution!.onEvent!({type:'log',phase:'explore',time:i,text:'Line '+i});execution!.onEvent!({type:'response',phase:'explore',time:231,url:'https://rss.test',status:200,body:'<img src=x onerror=alert(1)>Public text'});return categories;});
 await f.click('开始调试');expect(f.host.querySelectorAll('.rss-debug-log button')).toHaveLength(200);await f.choose('订阅调试日志筛选','response');expect(f.host.querySelectorAll('.rss-debug-log button')).toHaveLength(1);await act(async()=>f.host.querySelector<HTMLButtonElement>('.rss-debug-log button')!.click());expect(f.host.querySelector('.rss-debug-detail pre')!.textContent).toBe('<img src=x onerror=alert(1)>Public text');expect(f.host.querySelector('.rss-debug-detail img')).toBeNull();
});
it('reports failures and does not alter the complete saved payload',async()=>{const before=await storage.backupData(),f=await page();vi.mocked(debugRssSource).mockRejectedValue(new Error('Public failure'));await f.click('开始调试');expect(f.host.querySelector('[role=alert]')!.textContent).toBe('Public failure');const after=await storage.backupData();expect({...after,created:before.created}).toEqual(before);});
