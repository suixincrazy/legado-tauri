import {decodeLocalImage,localImageData} from './local-image';
import {MAIN_PAGES,type NavigationIcons} from './model';

export const MAIN_PAGE_LABELS={books:'书架',discover:'发现',subscriptions:'订阅',profile:'我的'} as const;
export const MAIN_PAGE_ICON_NAMES={books:'books',discover:'explore',subscriptions:'rss_feed',profile:'person'} as const;
export const NAVIGATION_ICON_STATES=['normal','selected'] as const;
export const NAVIGATION_ICON_STATE_LABELS={normal:'未选中',selected:'已选中'} as const;
export type NavigationIconState=typeof NAVIGATION_ICON_STATES[number];

const edge=120;
const prefix='data:image/png;base64,';
const maxBytes=96*1024;

export function isNavigationIcon(value:unknown):value is string {
  if(typeof value!=='string'||!value.startsWith(prefix)||value.length>prefix.length+4*maxBytes/3)return false;
  const encoded=value.slice(prefix.length);
  if(encoded.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))return false;
  const raw=atob(encoded);
  if(!raw.startsWith('\x89PNG\r\n\x1a\n\0\0\0\rIHDR')||!raw.endsWith('\0\0\0\0IEND\xaeB\x60\x82'))return false;
  const size=new DataView(Uint8Array.from(raw.slice(16,24),c=>c.charCodeAt(0)).buffer);
  return [size.getUint32(0),size.getUint32(4)].every(n=>n>0&&n<=edge);
}

export function validateNavigationIcons(icons:unknown):void {
  const invalid=()=>new Error('备份导航栏图标损坏');
  if(!icons||typeof icons!=='object'||Array.isArray(icons))throw invalid();
  for(const [page,pair] of Object.entries(icons)){
    if(!MAIN_PAGES.some(key=>key===page)||!pair||typeof pair!=='object'||Array.isArray(pair)||!Object.keys(pair).length)throw invalid();
    for(const [state,image] of Object.entries(pair)){
      if(state!=='normal'&&state!=='selected'||!isNavigationIcon(image))throw invalid();
    }
  }
}

export async function decodeNavigationIcons(icons:NavigationIcons){
  const images=new Set(Object.values(icons).flatMap(pair=>Object.values(pair)));
  try{
    await Promise.all([...images].map(data=>decodeLocalImage(data)));
  }catch{
    throw new Error('备份导航栏图标无法读取');
  }
}

export async function prepareNavigationIcon(bytes:Uint8Array,signal:AbortSignal){
  const image=await decodeLocalImage(localImageData(bytes),signal);
  const scale=Math.min(1,edge/Math.max(image.naturalWidth,image.naturalHeight));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
  canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  const ctx=canvas.getContext('2d');
  if(!ctx)throw new Error('无法生成图标，请重新选择');
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const data=canvas.toDataURL('image/png');
  if(!isNavigationIcon(data))throw new Error('无法生成图标，请重新选择');
  return data;
}
