import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {newBook,DEFAULT_SETTINGS,type Book,type ReadingRecord} from './model';
import {BookDetails} from './BookDetails';
import {bookRecordHistory} from './book-record-history';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import * as storage from './storage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const book:Book={...newBook('Twin Atlas','txt',[{title:'Current chapter',content:'Public text'}],'Harbor'),id:'copy-a',readingRecordEnabled:false};
const other:Book={...book,id:'copy-b',kind:'epub'};
const time=(day:number,hour=12,minute=0)=>new Date(2026,10,day,hour,minute).getTime();
const record=(id:string,started=time(29),seconds=10):ReadingRecord=>({id,bookId:book.id,bookName:book.name,author:book.author,chapter:'Saved '+id,started,seconds});
const initial:ReadingRecord[]=[
  {...record('a',time(29,0,1),10.5),display:{name:'Edited Atlas',author:'Public'}},
  record('b',time(28,23,59),6.25),
  {...record('c',time(29,0,1),99),bookId:other.id,display:{name:'Edited Atlas',author:'Public'}},
  {...record('d',time(30),111),bookId:'removed'},
  {...record('e',time(30),222),bookId:''},
];
const backup=async()=>readBackupArchive(await createBackupArchive());
let cleanup:(()=>Promise<void>)|undefined;
beforeEach(async()=>{
  await storage.all('records');const db=await openDB('legado-reader');
  for(const name of db.objectStoreNames)await db.clear(name);db.close();
  await storage.saveBook(book);await storage.saveBook(other);
  for(const item of initial)await storage.put('records',item.id,item);
});
afterEach(async()=>{await cleanup?.();cleanup=undefined;vi.restoreAllMocks();});

it('scopes by exact copy ID across same names, display merges, removed copies and unowned history',()=>{
  const before=JSON.stringify(initial),result=bookRecordHistory(initial,book.id);
  expect(result.seconds).toBe(16.75);expect(result.days.flatMap(d=>d.sessions.map(r=>r.id))).toEqual(['a','b']);
  expect(bookRecordHistory(initial,other.id).seconds).toBe(99);
  expect(bookRecordHistory(initial,'').days).toEqual([]);expect(bookRecordHistory(initial,'new').seconds).toBe(0);
  expect(JSON.stringify(initial)).toBe(before);
});
it('keeps snapshots after the book and display names change without borrowing the current chapter',()=>{
  const changed=initial.map(r=>({...r,bookName:'Earlier title',author:'Earlier author',display:{name:'Merged display',author:'Merged'}}));
  const history=bookRecordHistory(changed,{...book,name:'Renamed book',author:'New author'}.id);
  expect(history.seconds).toBe(16.75);expect(history.days[0].sessions[0].chapter).toBe('Saved a');
});
it('groups by local start date across midnight and sorts days and sessions newest first',()=>{
  const rs=[record('late',time(28,23,59)),record('first',time(29,0,1)),record('newest',time(29,23,59)),record('older',time(27))];
  const before=rs.map(r=>r.id),history=bookRecordHistory(rs,book.id);
  expect(history.days.map(d=>d.date)).toEqual(['2026-11-29','2026-11-28','2026-11-27']);
  expect(history.days[0].sessions.map(r=>r.id)).toEqual(['newest','first']);expect(rs.map(r=>r.id)).toEqual(before);
});
it('keeps undated sessions and their durations after dated sessions without inventing timestamps',()=>{
  const rows=[record('zero',0,3.25),record('future',9e15,4.5),record('good'),record('negative',-1,2.25)];
  const result=bookRecordHistory(rows,book.id);expect(result.seconds).toBe(20);
  expect(result.days.map(d=>d.date)).toEqual(['2026-11-29','']);expect(result.days[1].sessions.map(r=>r.id)).toEqual(['zero','future','negative']);
});

async function view({inShelf=true,current=book,records=initial,prefs=DEFAULT_SETTINGS}={}){
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host),save=vi.fn(),open=vi.fn(),close=vi.fn(),setRecording=vi.fn(),add=vi.fn(),remove=vi.fn(),cache=vi.fn(),notify=vi.fn();
  let props={book:current,records,prefs,sources:[],groups:[],inShelf,save,open,close,setRecording,add,remove,cache,notify,login:vi.fn()};
  const render=async(next:Partial<typeof props>={})=>{props={...props,...next};await act(async()=>root.render(<BookDetails {...props}/>));};
  await render();cleanup=async()=>{await act(async()=>root.unmount());host.remove();};
  const button=(text:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent===text);
  const menu=()=>host.querySelector<HTMLButtonElement>('[aria-label="书籍详情菜单"]')!;
  const history=()=>host.querySelector<HTMLElement>('[role="dialog"][aria-label="本书阅读记录"]');
  const show=async()=>{await act(async()=>menu().click());await act(async()=>button('本书阅读记录')!.click());};
  return {host,render,button,menu,history,show,save,open,close,setRecording,add,remove,cache,notify};
}
it('shows history with recording disabled, start time, duration and saved chapter without an end time',async()=>{
  const v=await view({prefs:{...DEFAULT_SETTINGS,readingRecordEnabled:false}});await v.show();
  const panel=v.history()!;expect(panel.textContent).toContain('16 秒');expect(panel.textContent).toContain('Saved a');expect(panel.textContent).not.toContain('Current chapter');
  expect([...panel.querySelectorAll('time')].map(t=>t.textContent)).toEqual(['00:01:00','23:59:00']);
  expect(panel.querySelector('time')?.dateTime).toBe(new Date(time(29,0,1)).toISOString());
  expect(panel.textContent).not.toContain('结束');expect(panel.textContent).not.toContain('Saved c');
});
it('shows empty history for a new copy even when an identical title has history',async()=>{
  const v=await view({current:{...book,id:'empty'}});await v.show();
  expect(v.history()?.textContent).toContain('本书暂无阅读记录');expect(v.history()?.textContent).toContain('0 秒');
});
it('does not offer history on an unshelved preview even with a matching ID and title',async()=>{
  const v=await view({inShelf:false});await act(async()=>v.menu().click());
  expect(v.button('本书阅读记录')).toBeUndefined();expect(v.history()).toBeNull();
});
it('labels unknown start and chapter without synthesizing either from progress or duration',async()=>{
  const v=await view({records:[{...record('unknown',0,3600),chapter:undefined as unknown as string}]});await v.show();
  expect(v.history()?.textContent).toContain('日期未知');expect(v.history()?.textContent).toContain('开始时间未知');expect(v.history()?.textContent).toContain('章节未知');
  expect(v.history()?.querySelector('time')).toBeNull();expect(v.history()?.textContent).not.toContain('Current chapter');
});
it('uses duration preferences for totals and sessions without losing fractional stored values',async()=>{
  const item=record('long',time(29),90061.75),v=await view({records:[item],prefs:{...DEFAULT_SETTINGS,recordDurationUseDays:true,recordDurationShowSeconds:false}});await v.show();
  expect(v.history()?.querySelector('.book-record-summary strong')?.textContent).toBe('1 天 1 小时 1 分钟');
  expect(v.history()?.querySelector('li strong')?.textContent).toBe('1 天 1 小时 1 分钟');expect(item.seconds).toBe(90061.75);
});
it.each(['button','escape'])('closes history using %s before the detail page and returns focus and scroll without writes',async method=>{
  const v=await view(),page=v.host.querySelector<HTMLElement>('[aria-label="书籍详情"] .modal-body')!;page.scrollTop=240;
  const put=vi.spyOn(IDBObjectStore.prototype,'put'),del=vi.spyOn(IDBObjectStore.prototype,'delete');
  await v.show();v.history()!.querySelector('.modal-body')!.scrollTop=500;
  await act(async()=>{
    if(method==='button')v.history()!.querySelector<HTMLButtonElement>('button[aria-label="关闭"]')!.click();
    else document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  });
  expect(v.history()).toBeNull();expect(v.close).not.toHaveBeenCalled();expect(document.activeElement).toBe(v.menu());expect(page.scrollTop).toBe(240);
  for(const fn of [v.save,v.open,v.setRecording,v.add,v.remove,v.cache,put,del])expect(fn).not.toHaveBeenCalled();
  await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));expect(v.close).toHaveBeenCalledOnce();
});
it('reflects current records and copy when detail props change without persisting display state',async()=>{
  const v=await view();await v.show();await v.render({records:[...initial,record('new',time(30),4.25)]});
  expect(v.history()?.querySelector('.book-record-summary strong')?.textContent).toBe('21 秒');
  await v.render({book:other});expect(v.history()?.textContent).toContain('1 分钟 39 秒');expect(v.history()?.textContent).not.toContain('Saved a');
  await v.render({inShelf:false});expect(v.history()).toBeNull();expect(v.save).not.toHaveBeenCalled();
});
it('keeps the full archive unchanged through viewing and rebuilds copy history from the restored app ZIP',async()=>{
  const original=await backup(),v=await view({records:await storage.all<ReadingRecord>('records')});await v.show();
  await act(async()=>v.history()!.querySelector<HTMLButtonElement>('button[aria-label="关闭"]')!.click());
  const after=await backup();for(const k of Object.keys(original).filter(k=>k!=='created'))expect(after[k],k).toEqual(original[k]);
  await storage.remove('records','a');await storage.restore(JSON.stringify(original));const restored=await backup();
  for(const k of Object.keys(original).filter(k=>k!=='created'))expect(restored[k],k).toEqual(original[k]);
  expect(bookRecordHistory(restored.records,book.id).seconds).toBe(16.75);expect(bookRecordHistory(restored.records,other.id).seconds).toBe(99);
});
