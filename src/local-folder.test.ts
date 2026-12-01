import 'fake-indexeddb/auto';
import {expect,it,vi,afterEach} from 'vitest';
import {File as NodeFile} from 'node:buffer';
import {browserLocalFolder,localPath,scanLocalFolder,visibleLocalFiles,validateLocalEntry,LOCAL_BOOK_LIMIT,pickLocalFolder,type LocalFolder,type LocalFolderEntry} from './local-folder';
import {invoke,isTauri} from '@tauri-apps/api/core';

vi.mock('@tauri-apps/api/core',()=>({invoke:vi.fn(),isTauri:vi.fn(()=>false)}));
afterEach(()=>{vi.restoreAllMocks();vi.mocked(isTauri).mockReturnValue(false);vi.mocked(invoke).mockReset();});
const entry=(path:string[],directory=false,size=20):LocalFolderEntry=>({path,name:path.at(-1)!,directory,size,modified:1000});
const file=(path:string,body='Public body')=>{const value=new NodeFile([body],path.split('/').pop()!,{lastModified:1000});Object.defineProperty(value,'webkitRelativePath',{value:path});return value as unknown as File;};
const folder=(list:LocalFolder['list']):LocalFolder=>({name:'Public',note:'Fixture',list,read:async()=>new Uint8Array(),close:async()=>{}});

it.each([['..'],['.'],[''],['a/b'],['a\\b'],['x\u0000'],Array(65).fill('a'),'root',null])('rejects invalid local paths %j',path=>expect(()=>localPath(path)).toThrow());
it('treats percent and encoded-looking filenames as literal native names',()=>{expect(()=>localPath(['中文 空格%','%2e%2e','%2F.txt'])).not.toThrow();});
it('rejects malformed or unbounded metadata',()=>{
  for(const value of [{...entry(['a.txt']),size:-1},{...entry(['a.txt']),size:NaN},{...entry(['a.txt']),modified:Infinity},{...entry(['a.txt']),name:'b.txt'},{...entry(['a.txt']),directory:1}])expect(()=>validateLocalEntry(value as LocalFolderEntry)).toThrow();
});
it('builds browser relative paths, keeps same names separate and preserves original bytes',async()=>{
  const source=browserLocalFolder([file('Public/中文 空格%/Same.txt','\uFEFF第一章\r\n原文'),file('Public/other/Same.txt','Other'),file('Public/root.txt')]);
  expect((await source.list([])).map(e=>e.name)).toEqual(['中文 空格%','other','root.txt']);
  const result=await scanLocalFolder(source,[],true,new AbortController().signal);
  expect(result.entries.map(e=>e.path.join('/'))).toEqual(['root.txt','中文 空格%/Same.txt','other/Same.txt']);
  expect(new TextDecoder('utf-8',{ignoreBOM:true}).decode(await source.read(result.entries[1]))).toBe('\uFEFF第一章\r\n原文');
  await source.close();await expect(source.list([])).rejects.toThrow('关闭');await expect(source.read(result.entries[0])).rejects.toThrow('关闭');
});
it('rejects duplicate, file-folder collision and multiple browser roots',()=>{
  for(const files of [[file('Root/a.txt'),file('Root/a.txt')],[file('Root/a'),file('Root/a/b.txt')],[file('Root/a/b.txt'),file('Root/a')],[file('A/a.txt'),file('B/b.txt')]])expect(()=>browserLocalFolder(files)).toThrow();
});
it('checks current/recursive range, reports unreadable children and preserves empty folders in current view',async()=>{
  const calls:string[][]=[];const source=folder(async path=>{calls.push(path);if(!path.length)return[entry(['empty'],true),entry(['locked'],true),entry(['a.txt'])];if(path[0]==='locked')throw new Error('权限已失效');return[];});
  expect((await scanLocalFolder(source,[],false,new AbortController().signal)).entries).toHaveLength(3);expect(calls).toEqual([[]]);calls.length=0;
  const result=await scanLocalFolder(source,[],true,new AbortController().signal);expect(result.entries).toEqual([entry(['a.txt'])]);expect(result.errors).toEqual(['locked：权限已失效']);expect(calls).toEqual([[],['empty'],['locked']]);
});
it('rejects out-of-root replies, root permission errors and oversized scans',async()=>{
  await expect(scanLocalFolder(folder(async()=>[entry(['outside','a.txt'])]),[],true,new AbortController().signal)).rejects.toThrow('范围外');
  await expect(scanLocalFolder(folder(async()=>{throw new Error('没有目录权限');}),[],true,new AbortController().signal)).rejects.toThrow('权限');
  await expect(scanLocalFolder(folder(async()=>Array.from({length:10001},(_,i)=>entry([i+'.txt']))),[],true,new AbortController().signal)).rejects.toThrow('10000');
});
it('bounds a repeatedly nested provider and discards late scan results after cancel',async()=>{
  const source=folder(async path=>[entry([...path,'loop'],true)]);const result=await scanLocalFolder(source,[],true,new AbortController().signal);expect(result.scanned).toBe(64);expect(result.errors[0]).toContain('层级');
  let finish!:(items:LocalFolderEntry[])=>void;const controller=new AbortController();const work=scanLocalFolder(folder(()=>new Promise(resolve=>{finish=resolve;})),[],true,controller.signal);controller.abort();finish([entry(['late.txt'])]);await expect(work).rejects.toMatchObject({name:'AbortError'});
});
it('filters literal relative paths and sorts without mutating the scan',()=>{
  const items=[entry(['z','Same.txt'],false,8),entry(['a','Same.txt'],false,12),{...entry(['folder'],true),modified:2}];
  expect(visibleLocalFiles(items,'z/','name')).toEqual([items[0]]);expect(visibleLocalFiles(items,'','size')).toEqual([items[2],items[1],items[0]]);expect(items[0].size).toBe(8);
});
it('rejects changed snapshots and oversized reads before allocating memory',async()=>{
  const source=browserLocalFolder([file('Public/a.txt')]);const [item]=await source.list([]);
  await expect(source.read({...item,size:50})).rejects.toThrow('变化');await expect(source.read({...item,size:LOCAL_BOOK_LIMIT+1})).rejects.toThrow('50 MB');
});
it('returns cancellation and removes the browser chooser without touching files',async()=>{
  const before=document.querySelectorAll('input').length;vi.spyOn(HTMLInputElement.prototype,'click').mockImplementation(function(this:HTMLInputElement){this.dispatchEvent(new Event('cancel'));});
  expect(await pickLocalFolder()).toBeNull();expect(document.querySelectorAll('input')).toHaveLength(before);
});
it('uses mobile sessions and bounded chunks, validates EOF and always closes file handles',async()=>{
  vi.mocked(isTauri).mockReturnValue(true);vi.spyOn(navigator,'userAgent','get').mockReturnValue('Android');
  const calls:any[]=[];let chunks=0;
  vi.mocked(invoke).mockImplementation(async(_command,args:any)=>{const request=JSON.parse(args.payload);calls.push(request);const reply=request.action==='pick'?{directory:'session',name:'Public'}:request.action==='open'?{file:'file',size:4}:request.action==='read'?{base64:++chunks===1?btoa('data'):''}:request.action==='list'?{entries:[entry(['a.txt'],false,4)]}:{};return{json:JSON.stringify(reply)} as any;});
  const source=(await pickLocalFolder())!;const [item]=await source.list([]);expect(new TextDecoder().decode(await source.read(item))).toBe('data');await source.close();
  expect(calls.map(c=>c.action)).toEqual(['pick','list','open','read','read','closeFile','close']);expect(calls.filter(c=>['list','open','read'].includes(c.action)).every(c=>typeof c.requestId==='string')).toBe(true);
});
it('sends mobile cancellation, rejects late bytes and closes the opened file',async()=>{
  vi.mocked(isTauri).mockReturnValue(true);vi.spyOn(navigator,'userAgent','get').mockReturnValue('Android');let finish!:(value:any)=>void;const calls:any[]=[];
  vi.mocked(invoke).mockImplementation(async(_command,args:any)=>{const request=JSON.parse(args.payload);calls.push(request);if(request.action==='read')return new Promise(resolve=>{finish=resolve;});return{json:JSON.stringify(request.action==='pick'?{directory:'session',name:'Public'}:request.action==='open'?{file:'file',size:4}:{})} as any;});
  const source=(await pickLocalFolder())!,controller=new AbortController();const pending=source.read(entry(['a.txt'],false,4),controller.signal);await vi.waitFor(()=>expect(finish).toBeDefined());controller.abort();finish({json:JSON.stringify({base64:btoa('data')})});await expect(pending).rejects.toMatchObject({name:'AbortError'});
  expect(calls.map(c=>c.action)).toEqual(['pick','open','read','cancel','closeFile']);expect(calls[3].requestId).toBe(calls[2].requestId);
});
