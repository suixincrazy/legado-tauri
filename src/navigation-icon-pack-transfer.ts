import {invoke,isTauri} from '@tauri-apps/api/core';
import {bytesToBase64} from './backup-archive';
import {saveBytes} from './files';
import {shareBytes} from './sharing';
import type {NavigationIconPack} from './model';
import {buildIconPackArchive} from './navigation-icon-packs';

export async function sendIconPack(pack:NavigationIconPack,share:boolean){
  const name=pack.name+'.zip',bytes=buildIconPackArchive(pack);
  const ios=/iPhone|iPad|iPod/i.test(navigator.userAgent)||/Macintosh/i.test(navigator.userAgent)&&navigator.maxTouchPoints>1;
  if(isTauri()&&ios){
    const request={mode:'iconPack',action:share?'share':'export',name,base64:bytesToBase64(bytes)};
    const result=await invoke<{json:string}>('source_browser',{request});
    return JSON.parse(result.json).value===true;
  }
  return share?shareBytes(name,'application/zip',bytes,'分享底栏图集'):saveBytes(name,bytes);
}
