import type { CoverConfig,Settings,ThemeConfig } from './model';
import defaults from './default-themes.json';
export const defaultThemes=defaults as ThemeConfig[];
export const dayTheme:ThemeConfig=defaultThemes[0];
export const nightTheme:ThemeConfig={themeName:'默认夜间',isNightTheme:true,primaryColor:'#546e7a',accentColor:'#d84315',backgroundColor:'#212121',bottomBackground:'#303030'};
export const defaultCover:CoverConfig={onlyWifi:false,useDefault:false,horizontal:false,adaptive:true,keepPunctuation:false,showName:true,showAuthor:true,showNameDark:true,showAuthorDark:true,image:'',imageDark:'',fontData:'',fontName:'',customSize:false,titleLarge:100,titleSmall:100,authorLarge:100,authorSmall:100};
export function cssColor(value:string):string {return /^#[\da-f]{8}$/i.test(value)?'#'+value.slice(3)+value.slice(1,3):value;}
export function readerMode(prefs:Settings):'day'|'night'|'eink' {return prefs.readerColors?prefs.themeMode==='system'?(prefs.dark?'night':'day'):prefs.themeMode||(prefs.dark||prefs.readerTheme==='night'?'night':'day'):prefs.readerTheme==='night'?'night':'day';}
export function readerColors(prefs:Settings) {return {...prefs,...prefs.readerColors?.[readerMode(prefs)]};}
export function themeColors(prefs:Settings):ThemeConfig {return prefs.themeMode==='eink'?{...dayTheme,primaryColor:'#ffffff',accentColor:'#000000',backgroundColor:'#ffffff',bottomBackground:'#ffffff'}:prefs.dark?prefs.themeNight||nightTheme:prefs.themeDay||dayTheme;}
export function parseThemes(text:string):ThemeConfig[] {
  const value=JSON.parse(text),items=Array.isArray(value)?value:[value];
  if(!items.length)throw new Error('没有主题');
  return items.map(item=>{
    if(!item||typeof item.themeName!=='string'||!item.themeName.trim())throw new Error('主题缺少名称');
    for(const key of ['primaryColor','accentColor','backgroundColor','bottomBackground'])if(typeof item[key]!=='string'||!/^#([\da-f]{6}|[\da-f]{8})$/i.test(item[key]))throw new Error('主题颜色格式不正确');
    for(const key of ['isNightTheme','transparentNavBar'])if(item[key]!==undefined&&typeof item[key]!=='boolean')throw new Error('主题开关格式不正确');
    if(item.backgroundImgPath!==undefined&&item.backgroundImgPath!==null&&typeof item.backgroundImgPath!=='string'||item.backgroundImgBlur!==undefined&&(!Number.isFinite(item.backgroundImgBlur)||item.backgroundImgBlur<0||item.backgroundImgBlur>25))throw new Error('主题背景格式不正确');
    return {...item,isNightTheme:!!item.isNightTheme};
  });
}
export function themeImportChanged(current:ThemeConfig|undefined,incoming:ThemeConfig):boolean {
  const stable=(value:any):string=>value&&typeof value==='object'?Array.isArray(value)?'['+value.map(stable).join(',')+']':'{'+Object.keys(value).filter(key=>value[key]!==undefined).sort().map(key=>JSON.stringify(key)+':'+stable(value[key])).join(',')+'}':JSON.stringify(value);
  return !current||stable(current)!==stable({...current,...incoming});
}
export function mergeThemeImport(themes:ThemeConfig[],incoming:ThemeConfig[],overwrite=true):{themes:ThemeConfig[];count:number} {
  const result=[...themes];let count=0;
  for(const theme of incoming){
    const index=result.findIndex(current=>current.themeName===theme.themeName);
    if(index<0){result.push(theme);count++;}
    else if(overwrite&&themeImportChanged(result[index],theme)){result[index]={...result[index],...theme};count++;}
  }
  return {themes:result,count};
}
export function relativeLuminance(color:string):number {
  const hex=cssColor(color).slice(1,7),rgb=[0,2,4].map(index=>parseInt(hex.slice(index,index+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
}
export function contrastText(color:string):string {
  return relativeLuminance(color)>.35?'#212121':'#ffffff';
}
