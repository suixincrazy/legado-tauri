import 'fake-indexeddb/auto';
import {act,StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import App from './App';
import {newBook} from './model';
import * as storage from './storage';
import * as speech from './read-aloud';
import * as cloud from './webdav-books';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const local={...newBook('示例','txt',[{title:'首章',content:'本地正文'},{title:'第二章',content:'下一章'}]),lastRead:10};
const remote={...cloud.bookProgress(local),durChapterTime:20,durChapterIndex:1,durChapterTitle:'第二章'};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
const start=()=>act(async()=>root.render(<StrictMode><App/></StrictMode>));
const ready=async(check:()=>void)=>vi.waitFor(async()=>{await act(async()=>{await storage.settings();});check();});
beforeEach(async()=>{
  const db=await openDB('legado-reader');
  for(const name of db.objectStoreNames)await db.clear(name);
  db.close();
  await storage.put('books',local.id,local);
  await storage.put('settings','reader',{welcomeShowTime:0,startPage:'discover',startRecentReading:true});
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();});

it('asks once for newer cloud progress and keeps the chosen home page on dismissal',async()=>{
  const check=vi.spyOn(cloud,'newerBookProgress').mockResolvedValue(remote);
  await start();
  await ready(()=>expect(host.querySelector('[aria-label="发现云端阅读进度"]')).toBeTruthy());
  expect(host.querySelector('.reader')).toBeNull();
  await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="关闭"]')!.click());
  expect(host.querySelector('.bottom-nav [aria-current]')?.getAttribute('aria-label')).toBe('发现');
  expect(check).toHaveBeenCalledTimes(1);
  expect(await storage.get('books',local.id)).toEqual(local);
});

it('cancels the launch on manual navigation even if a late progress check returns',async()=>{
  let finish!:(value:cloud.CloudProgress)=>void;
  const check=vi.spyOn(cloud,'newerBookProgress').mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  await start();
  await ready(()=>expect(check).toHaveBeenCalledTimes(1));
  const signal=check.mock.calls[0][2]!;
  expect(signal.aborted).toBe(false);
  await act(async()=>host.querySelector<HTMLButtonElement>('nav [aria-label="订阅"]')!.click());
  expect(signal.aborted).toBe(true);
  await act(async()=>finish(remote));
  expect(host.querySelector('.bottom-nav [aria-current]')?.getAttribute('aria-label')).toBe('订阅');
  expect(host.querySelector('.reader,[role=dialog],[role=alert]')).toBeNull();
  expect(await storage.get('books',local.id)).toEqual(local);
});

it('leaves another book playing without interrupting or opening the reader',async()=>{
  const status=vi.spyOn(speech,'speechCommand').mockResolvedValue({...speech.idleSpeechState,bookId:'other',state:'playing'});
  const check=vi.spyOn(cloud,'newerBookProgress');
  await start();
  await ready(()=>expect(status).toHaveBeenCalledWith('status'));
  expect(status).toHaveBeenCalledTimes(1);
  expect(check).not.toHaveBeenCalled();
  expect(host.querySelector('.reader')).toBeNull();
});
