import {zipSync} from 'fflate';
import {createId,MAIN_PAGES,type MainPage,type NavigationIconPack,type NavigationIconPacks,type NavigationIcons,type Settings} from './model';
import {NAVIGATION_ICON_STATES,decodeNavigationIcons,validateNavigationIcons,type NavigationIconState} from './navigation-icons';

export const MAX_ICON_PACKS=12;
export const BUILTIN_ICON_PACK='builtin';
const fileSlots={books:'bookshelf',discover:'home',subscriptions:'notes',profile:'settings'} as const;
// Leave room for the extension even when each code point takes four UTF-8 bytes.
export const ICON_PACK_NAME_LIMIT=60;

export function iconPackName(name:string){
  const clean=name.replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]/gu,'_').trim().replace(/^[.\s]+|[.\s]+$/gu,'');
  const bounded=Array.from(clean).slice(0,ICON_PACK_NAME_LIMIT).join('').replace(/[.\s]+$/u,'');
  return /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(bounded)?'_'+Array.from(bounded).slice(0,ICON_PACK_NAME_LIMIT-1).join('').replace(/[.\s]+$/u,''):bounded||'底栏图集';
}

export function iconPackFilename(page:MainPage,state:NavigationIconState){
  return fileSlots[page]+'_'+state+'.png';
}

export function iconPackSlot(name:string):{page:MainPage;state:NavigationIconState}|undefined {
  const match=/^(bookshelf|home|notes|settings)_(normal|selected)\.(?:png|jpe?g|webp)$/i.exec(name);
  if(!match)return;
  const page=MAIN_PAGES.find(p=>fileSlots[p]===match[1].toLowerCase())!;
  return {page,state:match[2].toLowerCase() as NavigationIconState};
}

export function displayNavigationIcons(prefs:Pick<Settings,'navigationIcons'|'navigationIconPacks'>):NavigationIcons {
  const packs=prefs.navigationIconPacks;
  if(packs?.active===BUILTIN_ICON_PACK)return {};
  return packs?.items.find(pack=>pack.id===packs.active)?.icons??prefs.navigationIcons;
}

export function withAssignedIcon(icons:NavigationIcons,page:MainPage,state:NavigationIconState,src?:string):NavigationIcons {
  const next={...icons},row={...icons[page]};
  if(src)row[state]=src;else delete row[state];
  if(row.normal||row.selected)next[page]=row;else delete next[page];
  return next;
}

export function saveIconPack(packs:NavigationIconPacks,draft:Pick<NavigationIconPack,'name'|'icons'>,id?:string):NavigationIconPacks {
  if(id===undefined&&packs.items.length>=MAX_ICON_PACKS)throw new Error('最多保存 '+MAX_ICON_PACKS+' 套底栏图集');
  if(id!==undefined&&!packs.items.some(pack=>pack.id===id))throw new Error('图集已不存在，请重新选择');
  const base=iconPackName(draft.name),used=new Set(packs.items.filter(pack=>pack.id!==id).map(pack=>pack.name.toLowerCase()));
  used.add('内置图标');used.add('个人图标');
  let name=base;
  for(let n=2;used.has(name.toLowerCase());n++){
    const suffix=' ('+n+')';
    name=Array.from(base).slice(0,ICON_PACK_NAME_LIMIT-suffix.length).join('').trimEnd()+suffix;
  }
  const pack={id:id??createId(),name,icons:draft.icons};
  const next={items:id===undefined?[...packs.items,pack]:packs.items.map(row=>row.id===id?pack:row),active:id===undefined?pack.id:packs.active};
  validateNavigationIconPacks(next);
  return next;
}

export function removeIconPack(packs:NavigationIconPacks,id:string):NavigationIconPacks{
  return {items:packs.items.filter(pack=>pack.id!==id),active:packs.active===id?null:packs.active};
}

export function validateNavigationIconPacks(value:unknown):asserts value is NavigationIconPacks {
  const invalid=()=>new Error('备份底栏图集损坏');
  const packSet=value as NavigationIconPacks;
  if(!packSet||typeof value!=='object'||Array.isArray(value)||!Array.isArray(packSet.items)||packSet.items.length>MAX_ICON_PACKS||
    !Object.keys(packSet).every(k=>k==='items'||k==='active'))throw invalid();
  const ids=new Set<string>(),names=new Set<string>();
  for(const pack of packSet.items){
    if(!pack||typeof pack!=='object'||Object.keys(pack).length!==3||typeof pack.id!=='string'||!/^[a-f0-9]{32}$/.test(pack.id)||ids.has(pack.id)||
      typeof pack.name!=='string'||!pack.name||pack.name.length>2*ICON_PACK_NAME_LIMIT||iconPackName(pack.name)!==pack.name||names.has(pack.name.toLowerCase()))throw invalid();
    validateNavigationIcons(pack.icons);
    if(!Object.keys(pack.icons).length)throw invalid();
    ids.add(pack.id);names.add(pack.name.toLowerCase());
  }
  if(packSet.active!==null&&packSet.active!==BUILTIN_ICON_PACK&&!ids.has(packSet.active))throw invalid();
}

export async function decodeNavigationIconPacks(packs:NavigationIconPacks){
  try{
    for(const pack of packs.items)await decodeNavigationIcons(pack.icons);
  }catch{
    throw new Error('备份底栏图集图片无法读取');
  }
}

export function buildIconPackArchive(pack:NavigationIconPack):Uint8Array {
  validateNavigationIconPacks({items:[pack],active:pack.id});
  const rows:Record<string,Uint8Array>={};
  for(const page of MAIN_PAGES)for(const state of NAVIGATION_ICON_STATES){
    const data=pack.icons[page]?.[state];
    if(data)rows[iconPackFilename(page,state)]=Uint8Array.from(atob(data.slice(data.indexOf(',')+1)),c=>c.charCodeAt(0));
  }
  // PNG is already compressed. Storing the entries also keeps a file share inside the tap event.
  return zipSync(rows,{level:0});
}
