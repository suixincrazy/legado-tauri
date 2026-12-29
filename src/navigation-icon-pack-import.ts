import {checkBackupCancelled} from './backup-transport';
import {readIconImages} from './local-zip';
import type {ZipSource} from './local-zip-picker';
import type {NavigationIconPack,NavigationIcons} from './model';
import {iconPackName,iconPackSlot,withAssignedIcon} from './navigation-icon-packs';
import {prepareNavigationIcon} from './navigation-icons';

export type IconPackImage={name:string;src:string};
export type IconPackDraft=Pick<NavigationIconPack,'name'|'icons'>&{images:IconPackImage[];id?:string};

export async function importIconPack(source:ZipSource,signal:AbortSignal,onProgress:(text:string)=>void):Promise<IconPackDraft>{
  const bytes=await source.read(signal,read=>onProgress('正在读取 ZIP：'+Math.ceil(read/1024)+' KB'));
  onProgress('正在检查 ZIP…');
  const entries=await readIconImages(bytes,signal);
  const images:IconPackImage[]=[];
  let icons:NavigationIcons={};
  for(const {name,bytes} of entries){
    checkBackupCancelled(signal);
    onProgress('正在读取图片 '+(images.length+1)+' / '+entries.length);
    let src:string;
    try{src=await prepareNavigationIcon(bytes,signal);}
    catch(error){
      checkBackupCancelled(signal);
      throw new Error(name+'：'+(error instanceof Error?error.message:'无法读取图片'));
    }
    const slot=iconPackSlot(name.split('/').at(-1)!);
    if(slot&&!icons[slot.page]?.[slot.state])icons=withAssignedIcon(icons,slot.page,slot.state,src);
    images.push({name,src});
  }
  checkBackupCancelled(signal);
  return {name:iconPackName(source.name.replace(/\.zip$/i,'')),icons,images};
}
