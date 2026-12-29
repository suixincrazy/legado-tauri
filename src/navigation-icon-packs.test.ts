import 'fake-indexeddb/auto';
import {openDB} from 'idb';
import {unzipSync,zipSync} from 'fflate';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';
import {importIconPack} from './navigation-icon-pack-import';
import {BUILTIN_ICON_PACK,MAX_ICON_PACKS,buildIconPackArchive,displayNavigationIcons,iconPackName,removeIconPack,saveIconPack,withAssignedIcon} from './navigation-icon-packs';
import {extractIconImages,inspectZip} from './local-zip-runtime';
import {ICON_PACK_ZIP_LIMIT} from './local-zip-model';
import {DEFAULT_SETTINGS} from './model';
import * as storage from './storage';

const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMoyV34HwAFXQKCQwXHOAAAAABJRU5ErkJggg==';
const bytes=Uint8Array.from(atob(png.split(',')[1]),c=>c.charCodeAt(0));
const icons={profile:{selected:png},discover:{normal:png}};
const personal={books:{normal:png}},empty=DEFAULT_SETTINGS.navigationIconPacks;
const first=saveIconPack(empty,{name:'花园',icons});
const source=(zip:Uint8Array)=>({name:'夏至.ZIP',read:async()=>zip});

beforeEach(async()=>{
  const db=await openDB('legado-reader');
  for(const store of db.objectStoreNames)await db.clear(store);
  db.close();
  class Picture{
    naturalWidth=30;naturalHeight=30;onload:(()=>void)|null=null;
    set src(_image:string){queueMicrotask(()=>this.onload?.());}
  }
  vi.stubGlobal('Image',Picture);
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue({drawImage:vi.fn()} as any);
  vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockReturnValue(png);
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

it('previews image members and exports only explicit assignments under canonical slot names',async()=>{
  const zip=zipSync({'夏/BOOKSHELF_SELECTED.PNG':bytes,'Home_normal.png':bytes,'notes_selected.png':bytes,
    'settings_normal.png':bytes,'任意.png':bytes,'__MACOSX/._任意.png':bytes,'备注.txt':bytes});
  const draft=await importIconPack(source(zip),new AbortController().signal,vi.fn());
  expect(draft).toMatchObject({name:'夏至',icons:{books:{selected:png},discover:{normal:png},subscriptions:{selected:png},profile:{normal:png}}});
  expect(draft.images).toHaveLength(5);
  const edited=withAssignedIcon(withAssignedIcon(draft.icons,'books','selected'),'profile','selected',draft.images.at(-1)!.src);
  const saved=saveIconPack(empty,{...draft,icons:edited}).items[0];
  expect(saved).not.toHaveProperty('images');
  const exported=buildIconPackArchive(saved),entries=unzipSync(exported);
  expect(Object.keys(entries).sort()).toEqual(['home_normal.png','notes_selected.png','settings_normal.png','settings_selected.png']);
  expect([...entries['home_normal.png']]).toEqual([...bytes]);
  const again=await importIconPack(source(exported),new AbortController().signal,vi.fn());
  expect(again.icons).toEqual(edited);
});
it('rejects oversized, unsafe and corrupt archives before preparing a draft',async()=>{
  const load=(data:Uint8Array)=>extractIconImages(data);
  expect(()=>load(new Uint8Array(ICON_PACK_ZIP_LIMIT+1))).toThrow('16 MB');
  expect(()=>load(zipSync({'readme.txt':bytes}))).toThrow('没有');
  expect(()=>load(zipSync({'../test.png':bytes}))).toThrow('路径');
  expect(()=>load(zipSync(Object.fromEntries(Array.from({length:65},(_,n)=>[n+'.png',bytes]))))).toThrow('64 项');
  for(const [declared,reason] of [[5*1024*1024+1,'大小'],[32*1024*1024+1,'总量']] as const){
    const zip=zipSync({'大图.png':bytes}),view=new DataView(zip.buffer,zip.byteOffset,zip.length);
    view.setUint32(22,declared,true);view.setUint32(view.getUint32(zip.length-6,true)+24,declared,true);
    expect(()=>load(zip)).toThrow(reason);
  }
  const damaged=zipSync({'图.png':bytes},{level:0});damaged[inspectZip(damaged)[0].offset]^=1;
  expect(()=>load(damaged)).toThrow('CRC');
  const broken=zipSync({'good.png':bytes,'bad.png':Uint8Array.of(1,2,3)});
  await expect(importIconPack(source(broken),new AbortController().signal,vi.fn())).rejects.toThrow('bad.png');
  const cancel=new AbortController();
  await expect(importIconPack(source(broken),cancel.signal,msg=>{if(msg.includes('图片'))cancel.abort();})).rejects.toMatchObject({name:'AbortError'});
});
it('preserves each selection when renaming and keeps personal icons out of incomplete packs',()=>{
  const second=saveIconPack(first,{name:'花园',icons:personal});
  expect(second.items.map(row=>row.name)).toEqual(['花园','花园 (2)']);
  const prefs={navigationIcons:personal,navigationIconPacks:first};
  expect(displayNavigationIcons(prefs)).toEqual(icons);
  expect(displayNavigationIcons({...prefs,navigationIconPacks:{...first,active:BUILTIN_ICON_PACK}})).toEqual({});
  const edited=saveIconPack(second,{name:'新图',icons},first.active!);
  expect(edited.active).toBe(second.active);
  const renamed=saveIconPack(edited,{name:'夏',icons},second.active!);
  expect(renamed.items[1].id).toBe(renamed.active);
  const remaining=removeIconPack(renamed,first.active!);
  expect(remaining.active).toBe(second.active);
  const removed=removeIconPack(remaining,second.active!);
  expect(removed.active).toBeNull();
  expect(displayNavigationIcons({...prefs,navigationIconPacks:removed})).toEqual(personal);
});
it('keeps archive filenames bounded and refuses new packs beyond the limit',()=>{
  expect(iconPackName('  ..NUL.zip ..  ')).toBe('_NUL.zip');
  expect(new TextEncoder().encode(iconPackName('📚'.repeat(80))+'.zip').length).toBeLessThanOrEqual(244);
  let many=empty;
  for(let n=0;n<MAX_ICON_PACKS;n++)many=saveIconPack(many,{name:'📚'.repeat(80),icons});
  expect(new Set(many.items.map(pack=>pack.name)).size).toBe(MAX_ICON_PACKS);
  expect(()=>saveIconPack(many,{name:'下一套',icons})).toThrow('最多');
  expect(saveIconPack(many,{name:'我的图标',icons},many.active!).active).toBe(many.active);
});
it('round trips the active pack and personal icons in clean JSON and ZIP backups',async()=>{
  await storage.put('settings','reader',{navigationIconPacks:first,navigationIcons:personal,layout:'grid'});
  const json=await storage.backup(),zip=await readBackupArchive(await createBackupArchive());
  const noSettings=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
  await storage.put('settings','reader',{navigationIconPacks:{...empty,active:BUILTIN_ICON_PACK},navigationIcons:icons,layout:'compact'});
  await storage.restoreData(noSettings);
  expect(await storage.settings()).toMatchObject({navigationIconPacks:{...empty,active:BUILTIN_ICON_PACK},navigationIcons:icons,layout:'compact'});
  await storage.restoreData(zip,['reader']);
  expect(await storage.settings()).toMatchObject({navigationIconPacks:{...empty,active:BUILTIN_ICON_PACK},navigationIcons:icons,layout:'grid'});
  await storage.put('settings','reader',{layout:'compact'});
  await storage.restoreData(zip,['layout','theme']);
  expect(await storage.settings()).toMatchObject({navigationIconPacks:first,navigationIcons:personal,layout:'compact'});
  await storage.restoreData({...zip,settings:{navigationIcons:personal}});
  expect(await storage.settings()).toMatchObject({navigationIconPacks:empty,navigationIcons:personal});
  await storage.restore(json);
  expect(await storage.settings()).toMatchObject({navigationIconPacks:first,navigationIcons:personal,layout:'grid'});
});
it('rejects invalid sets and undecodable images before changing the library',async()=>{
  await storage.put('settings','reader',{navigationIconPacks:first,navigationIcons:personal});
  const snapshot=await storage.backupData(),pack=first.items[0];
  const corruptions=[null,{...first,active:'0'.repeat(32)},{...first,items:[pack,pack]},
    {...first,items:[{...pack,icons:{}}]},{...first,items:[{...pack,icons:{books:{normal:'https://public.test/i.png'}}}]}];
  const restore=(set:unknown)=>storage.restoreData({...snapshot,
    settings:{...snapshot.settings,navigationIconPacks:set},feeds:[{id:'sample',url:'https://public.test/rss'}]});
  for(const bad of corruptions)await expect(restore(bad)).rejects.toThrow(/图标损坏|图集损坏/);
  class BrokenPicture{
    onerror:(()=>void)|null=null;
    set src(_data:string){queueMicrotask(()=>this.onerror?.());}
  }
  vi.stubGlobal('Image',BrokenPicture);
  await expect(storage.restoreData({...snapshot,settings:{...snapshot.settings,navigationIcons:{}},
    feeds:[{id:'sample',url:'https://public.test/rss'}]})).rejects.toThrow('备份底栏图集图片无法读取');
  expect(await storage.all('feeds')).toEqual([]);
  expect(await storage.settings()).toMatchObject({navigationIconPacks:first,navigationIcons:personal});
});
