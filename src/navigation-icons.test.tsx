import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {MainNavigationBar,MainNavigationSettings,useMainNavigation} from './MainNavigation';
import {DEFAULT_SETTINGS,type Settings} from './model';
import {isNavigationIcon,prepareNavigationIcon} from './navigation-icons';
import {pickFiles} from './files';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import * as storage from './storage';

vi.mock('./files',()=>({pickFiles:vi.fn()}));
const pick=vi.mocked(pickFiles);
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMoyV34HwAFXQKCQwXHOAAAAABJRU5ErkJggg==';
const bytes=Uint8Array.from(atob(png.split(',')[1]),c=>c.charCodeAt(0));
const file={name:'public.png',bytes};
const icons={discover:{normal:png},profile:{selected:png}};
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;

beforeEach(async()=>{
  const db=await openDB('legado-reader');
  for(const store of db.objectStoreNames)await db.clear(store);
  db.close();pick.mockReset();
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

function imageDecoder(width=240,height=60,broken=false){
  class FakeImage{
    naturalWidth=width;naturalHeight=height;onload:(()=>void)|null=null;onerror:(()=>void)|null=null;
    set src(_value:string){queueMicrotask(()=>broken?this.onerror?.():this.onload?.());}
  }
  vi.stubGlobal('Image',FakeImage);
  const drawImage=vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage} as any);
  vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockReturnValue(png);
  return drawImage;
}
async function fixture(initial:Partial<Settings>={}){
  const host=document.body.appendChild(document.createElement('div')),root=createRoot(host),save=vi.fn();
  let replace:(set:(p:Settings)=>Settings)=>void=()=>{};
  function Fixture(){
    const [prefs,setPrefs]=useState({...DEFAULT_SETTINGS,...initial});replace=setPrefs;
    const nav=useMainNavigation(prefs,true);
    return <><MainNavigationBar tabs={nav.tabs} tab={nav.tab} labels={prefs.navigationLabels} icons={prefs.navigationIcons} onSelect={nav.setTab}/>
      <MainNavigationSettings prefs={prefs} save={next=>{save(next);setPrefs(next);}}/></>;
  }
  await act(async()=>root.render(<Fixture/>));
  const button=(name:string)=>host.querySelector<HTMLButtonElement>('button[aria-label="'+name+'"]')!;
  const textButton=(name:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===name)!;
  const click=(node:HTMLButtonElement)=>act(async()=>node.click());
  const back=()=>act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'})));
  const close=async()=>{await act(async()=>root.unmount());host.remove();};
  return {host,button,textButton,click,save,back,close,change:(p:Partial<Settings>)=>act(async()=>replace(prev=>({...prev,...p})))};
}
it('scales a local image proportionally before storing it and rejects oversized or corrupted files',async()=>{
  const draw=imageDecoder();
  expect(await prepareNavigationIcon(bytes,new AbortController().signal)).toBe(png);
  expect(draw).toHaveBeenCalledWith(expect.any(Image),0,0,120,30);
  await expect(prepareNavigationIcon(new Uint8Array(5*1024*1024+1),new AbortController().signal)).rejects.toThrow('5 MB');
  await expect(prepareNavigationIcon(Uint8Array.of(4),new AbortController().signal)).rejects.toThrow('PNG');
});
it('binds ordinary and selected pictures to entry identity and uses accessible names and safe fallbacks',async()=>{
  const f=await fixture({navigationIcons:icons,navigationOrder:['profile','discover','subscriptions','books'],navigationLabels:'selected'});
  try{
    const image=(name:string)=>f.button(name).querySelector('img');
    expect(image('我的')?.style.opacity).toBe('0.4');expect(image('发现')?.style.opacity).toBe('1');
    expect(image('书架')).toBeNull();
    await f.click(f.button('我的'));expect(image('我的')?.style.opacity).toBe('1');expect(f.button('我的').getAttribute('aria-current')).toBe('page');
    await f.click(f.button('发现'));expect(image('发现')?.getAttribute('src')).toBe(png);
    await act(async()=>image('发现')!.dispatchEvent(new Event('error')));
    expect(image('发现')).toBeNull();expect(f.button('发现').querySelector('.legado-icon')).toBeTruthy();
    await f.change({navigationIcons:{discover:{normal:'https://public.example/image.png'}}});expect(image('发现')).toBeNull();
  }finally{await f.close();}
});
it('replaces and deletes only the targeted slot and keeps hidden entries editable',async()=>{
  imageDecoder();
  const f=await fixture({navigationIcons:icons,showDiscovery:false});
  try{
    await f.click(f.button('导航栏图标'));expect(f.host.querySelector('.nav-icon-row small')?.textContent).toBe('已隐藏');
    await f.click(f.button('编辑发现未选中图标'));pick.mockResolvedValueOnce([{name:'bad.png',bytes:Uint8Array.of(7)}]);
    await f.click(f.textButton('更换图片'));expect(f.host.querySelector('[role=alert]')?.textContent).toContain('PNG');expect(f.save).not.toHaveBeenCalled();
    await f.click(f.button('编辑发现未选中图标'));await f.click(f.textButton('删除图标'));
    expect(f.save).toHaveBeenLastCalledWith(expect.objectContaining({navigationIcons:{profile:{selected:png}},showDiscovery:false}));
    pick.mockResolvedValueOnce([file]);await f.click(f.button('添加发现已选中图标'));
    expect(f.save).toHaveBeenLastCalledWith(expect.objectContaining({navigationIcons:{discover:{selected:png},profile:{selected:png}}}));
    await f.back();expect(f.host.querySelector('[aria-label="导航栏图标"][role=dialog]')).toBeNull();
  }finally{await f.close();}
});
it('drops a late choice after close and keeps settings that change while reading',async()=>{
  imageDecoder();
  const f=await fixture();
  try{
    let finish!:(files:Awaited<ReturnType<typeof pickFiles>>)=>void;
    pick.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    await f.click(f.button('导航栏图标'));await f.click(f.button('添加书架未选中图标'));
    await f.back();await act(async()=>finish([file]));expect(f.save).not.toHaveBeenCalled();
    pick.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    await f.click(f.button('导航栏图标'));await f.click(f.button('添加订阅已选中图标'));
    await f.change({navigationLabels:'labeled',showRss:false,navigationIcons:icons});
    await act(async()=>finish([file]));
    expect(f.save).toHaveBeenLastCalledWith(expect.objectContaining({navigationLabels:'labeled',showRss:false,navigationIcons:{...icons,subscriptions:{selected:png}}}));
  }finally{await f.close();}
});
it('round trips icons in JSON and ZIP and honors restore exclusions and missing fields',async()=>{
  imageDecoder(1,1);
  await storage.put('settings','reader',{navigationIcons:icons,layout:'grid'});
  const full=await readBackupArchive(await createBackupArchive()),json=await storage.backup();
  const excluded=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  const local={books:{selected:png}};
  await storage.put('settings','reader',{navigationIcons:local,layout:'compact'});
  await storage.restoreData(excluded);expect((await storage.settings()).navigationIcons).toEqual(local);
  await storage.restoreData(full,['reader']);expect((await storage.settings()).navigationIcons).toEqual(local);
  await storage.restoreData(full,['layout']);expect(await storage.settings()).toMatchObject({navigationIcons:icons,layout:'grid'});
  await storage.put('settings','reader',{navigationIcons:local,layout:'compact'});
  await storage.restoreData(full,['layout']);expect(await storage.settings()).toMatchObject({navigationIcons:icons,layout:'compact'});
  await storage.restoreData({...full,settings:{}});expect((await storage.settings()).navigationIcons).toEqual({});
  await storage.restore(json);expect((await storage.settings()).navigationIcons).toEqual(icons);
});
it('rejects unrecognized slots and malformed or undecodable PNGs before writing any records',async()=>{
  const size=atob(png.split(',')[1]),wide='data:image/png;base64,'+btoa(size.slice(0,19)+'\x79'+size.slice(20));
  expect(isNavigationIcon(wide)).toBe(false);
  const snapshot=await storage.backupData();
  for(const invalid of [null,[],{home:{normal:png}},{books:{}},{books:{hover:png}},{books:{normal:''}},
    {books:{normal:wide}},{books:{selected:'data:image/png;base64,%%%'}},{books:{normal:'file:///no.png'}}]){
    await expect(storage.restoreData({...snapshot,settings:{navigationIcons:invalid},feeds:[{id:'bad',url:'https://public.example/rss'}]})).rejects.toThrow('备份导航栏图标损坏');
  }
  imageDecoder(1,1,true);
  await expect(storage.restoreData({...snapshot,settings:{navigationIcons:icons},feeds:[{id:'bad',url:'https://public.example/rss'}]})).rejects.toThrow('备份导航栏图标无法读取');
  expect(await storage.all('feeds')).toEqual([]);expect((await storage.settings()).navigationIcons).toEqual({});
});
