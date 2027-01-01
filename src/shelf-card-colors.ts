import type {Settings} from './model';
import {cssColor,relativeLuminance,themeColors} from './theme-model';

export const cardColorLabels={shelfCardColor:'日间卡片背景颜色',shelfCardColorDark:'夜间卡片背景颜色'};
export type CardColorKey=keyof typeof cardColorLabels;
export const isCardColor=(value:unknown):value is string=>
  typeof value==='string'&&/^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value);

export function cardBackground(color:string|null,base:string){
  const surface=cssColor(base).slice(0,7);
  if(!isCardColor(color))return surface;
  if(color.length===7)return color;
  // Composite against the selected theme so a background image cannot change text contrast.
  const alpha=parseInt(color.slice(1,3),16)/255;
  const channel=(hex:string,i:number)=>parseInt(hex.slice(i,i+2),16);
  return '#'+[1,3,5].map(i=>Math.round(channel(color,i+2)*alpha+channel(surface,i)*(1-alpha))
    .toString(16).padStart(2,'0')).join('');
}

export function cardPalette(background:string){
  const light=relativeLuminance(background)+.05;
  const darkInk=light/.05>=1.05/light;
  const readable=(ink:string)=>darkInk?light/(relativeLuminance(ink)+.05)>=4.5:(relativeLuminance(ink)+.05)/light>=4.5;
  const text=darkInk?(readable('#212121')?'#212121':'#000000'):'#ffffff';
  const muted=darkInk?'#555555':'#bdbdbd';
  return {background,text,secondary:readable(muted)?muted:text};
}

export function shelfCardStyle(prefs:Settings,enabled:boolean){
  const color=prefs.dark?prefs.shelfCardColorDark:prefs.shelfCardColor;
  if(!enabled||!isCardColor(color))return;
  const {background,text,secondary}=cardPalette(cardBackground(color,themeColors(prefs).backgroundColor));
  return {'--card-bg':background,'--card-text':text,'--card-secondary':secondary};
}
