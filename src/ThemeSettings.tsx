import {isTauri} from '@tauri-apps/api/core';
import { useEffect,useState } from 'react';
import { NAVIGATION_ANIMATIONS,type CoverConfig,type Settings,type ThemeConfig } from './model';
import { cssColor,dayTheme,nightTheme,defaultThemes,defaultCover,parseThemes } from './theme-model';
import { assetData } from './ReaderSettings';
import { Modal,Cover } from './ui';
import {NavigationIconPacksSetting} from './NavigationIconPacksSetting';
import { pickFiles,saveFile } from './files';
import { decodeText } from './import';
import * as storage from './storage';

const animationNames={default:'默认',miuix:'Miuix',scale:'缩放'};

export function ThemeSettings({prefs,save,savePacks,welcome,notify}:{prefs:Settings;save:(prefs:Settings)=>void;savePacks:(packs:Settings['navigationIconPacks'])=>Promise<void>;welcome:()=>void;notify:(text:string)=>void}) {
  const [panel,setPanel]=useState(''),[themes,setThemes]=useState<ThemeConfig[]>(defaultThemes),[name,setName]=useState(''),[night,setNight]=useState(false),[json,setJson]=useState(''),[remove,setRemove]=useState(-1);
  useEffect(()=>{storage.preference<ThemeConfig[]>('themeConfigs',defaultThemes).then(setThemes);},[]);
  const run=async(action:()=>Promise<void>)=>{try{await action();}catch(error){notify(String(error));}};
  const persist=async(items:ThemeConfig[])=>{await storage.put('settings','themeConfigs',items);setThemes(items);};
  const change=(isNight:boolean,patch:Partial<ThemeConfig>)=>save({...prefs,[isNight?'themeNight':'themeDay']:{...(isNight?prefs.themeNight||nightTheme:prefs.themeDay||dayTheme),...patch}});
  const importJson=(text:string)=>run(async()=>{await persist([...themes,...parseThemes(text)]);setPanel('list');setJson('');});
  return <div className="preference-list"><button className="setting-row" onClick={welcome}><span>启动界面样式<small>启动界面图片和是否显示文字等</small></span></button><label className="setting-row"><span>工具栏阴影<small>显示顶部和底部工具栏阴影</small></span><input type="checkbox" role="switch" checked={prefs.barElevation!==false} onChange={e=>save({...prefs,barElevation:e.target.checked})}/></label><button className="setting-row" onClick={()=>setPanel('cover')}><span>封面设置<small>默认封面、书名和作者</small></span></button><button className="setting-row" onClick={()=>setPanel('list')}><span>主题配置<small>导入、应用和管理主题</small></span></button>
    <label className="setting-row">
      <span>显示导航栏<small id="bottom-navigation-hint">关闭后仍可左右滑动，或点左上角菜单切换页面</small></span>
      <input type="checkbox" role="switch" aria-label="显示导航栏" aria-describedby="bottom-navigation-hint"
        checked={prefs.showBottomNavigation!==false} onChange={e=>save({...prefs,showBottomNavigation:e.target.checked})}/>
    </label>
    <label className="setting-row">
      <span>悬浮底栏<small id="floating-bar-hint">{prefs.showBottomNavigation===false?'重新显示导航栏后生效':'底栏以胶囊样式悬浮在页面下方，可拖动选中项切换页面'}</small></span>
      <input type="checkbox" role="switch" aria-label="悬浮底栏" aria-describedby="floating-bar-hint"
        checked={prefs.floatingBottomBar===true} onChange={e=>save({...prefs,floatingBottomBar:e.target.checked})}/>
    </label>
    <label className="setting-row">
      <span>导航动画<small id="navigation-animation-hint">打开和返回全屏页面时的过渡效果</small></span>
      <select className="navigation-animation" aria-label="导航动画" aria-describedby="navigation-animation-hint"
        value={prefs.navigationAnimation} onChange={event=>save({...prefs,navigationAnimation:event.target.value as Settings['navigationAnimation']})}>
        {NAVIGATION_ANIMATIONS.map(value=><option key={value} value={value}>{animationNames[value]}</option>)}
      </select>
    </label>
    <NavigationIconPacksSetting prefs={prefs} save={savePacks}/>
    {[false,true].map(isNight=>{const theme=isNight?prefs.themeNight||nightTheme:prefs.themeDay||dayTheme;return <div key={String(isNight)}><h3 className="preference-category">{isNight?'夜间':'白天'}</h3>{([['primaryColor','主色调'],['accentColor','强调色'],['backgroundColor','背景颜色'],['bottomBackground','底部背景颜色']] as const).map(([key,label])=><label className="setting-row" key={key}><span>{label}<small>{theme[key]}</small></span><input type="color" aria-label={`${isNight?'夜间':'白天'}${label}`} value={cssColor(theme[key]).slice(0,7)} onChange={e=>change(isNight,{[key]:e.target.value})}/></label>)}<button className="setting-row" onClick={()=>{setNight(isNight);setPanel('background');}}><span>背景图片<small>{theme.backgroundImgPath?'已设置':'未设置'}</small></span></button><label className="setting-row"><span>底部导航栏透明</span><input type="checkbox" checked={!!theme.transparentNavBar} onChange={e=>change(isNight,{transparentNavBar:e.target.checked})}/></label><button className="setting-row" onClick={()=>{setNight(isNight);setName('');setPanel('save');}}><span>保存主题配置</span></button></div>;})}
    {panel==='cover'&&<Modal title="封面设置" close={()=>setPanel('')}><CoverSettings prefs={prefs} save={save} notify={notify}/></Modal>}
    {panel==='list'&&<Modal title="主题配置" close={()=>setPanel('')} page={false} centered><div className="source-actions"><button onClick={()=>run(async()=>{const files=await pickFiles(['json']);if(files[0])await importJson(decodeText(files[0].bytes));})}>本地导入</button><button onClick={()=>setPanel('import')}>粘贴导入</button><button onClick={()=>run(async()=>{await saveFile('themeConfig.json',JSON.stringify(themes,null,2));})}>导出</button></div>{themes.map((theme,index)=><div className="theme-list-row" key={index}><button onClick={()=>{save({...prefs,dark:theme.isNightTheme,themeMode:theme.isNightTheme?'night':'day',[theme.isNightTheme?'themeNight':'themeDay']:theme});setPanel('');}}><span className="theme-color-sample" style={{background:cssColor(theme.primaryColor),borderColor:cssColor(theme.accentColor)}}/>{theme.themeName}</button><button className="icon-button" aria-label={`删除主题 ${theme.themeName}`} onClick={()=>setRemove(index)}>×</button></div>)}</Modal>}
    {['save','import','background'].includes(panel)&&<Modal title={panel==='save'?'保存主题配置':panel==='import'?'导入主题':'背景图片'} close={()=>setPanel('')} page={false}>{panel==='save'?<input aria-label="主题名称" placeholder="主题名称" value={name} onChange={e=>setName(e.target.value)}/>:panel==='import'?<textarea aria-label="主题JSON" value={json} onChange={e=>setJson(e.target.value)}/>:<><button className="setting-row" onClick={()=>run(async()=>{const asset=await assetData(['png','jpg','jpeg','webp'],'image');if(asset)change(night,{backgroundImgPath:asset.data});})}><span>选择图片</span></button><label className="preference-range">模糊程度<input aria-label="背景模糊" type="range" min={0} max={25} value={(night?prefs.themeNight:prefs.themeDay)?.backgroundImgBlur||0} onChange={e=>change(night,{backgroundImgBlur:+e.target.value})}/></label><button className="setting-row" onClick={()=>change(night,{backgroundImgPath:'',backgroundImgBlur:0})}><span>清除背景</span></button></>}<div className="source-actions"><button onClick={()=>setPanel('')}>取消</button>{panel!=='background'&&<button disabled={panel==='save'?!name.trim():!json.trim()} onClick={()=>panel==='import'?importJson(json):run(async()=>{const theme=night?prefs.themeNight||nightTheme:prefs.themeDay||dayTheme;await persist([...themes,{...theme,themeName:name.trim()}]);setPanel('');})}>确定</button>}</div></Modal>}
    {remove>=0&&<Modal title="删除主题" close={()=>setRemove(-1)} page={false} centered><p>{themes[remove]?.themeName}</p><div className="source-actions"><button onClick={()=>setRemove(-1)}>取消</button><button onClick={()=>run(async()=>{await persist(themes.filter((_,index)=>index!==remove));setRemove(-1);})}>确定</button></div></Modal>}
  </div>;
}
function CoverSettings({prefs,save,notify}:{prefs:Settings;save:(prefs:Settings)=>void;notify:(text:string)=>void}) {
  const config={...defaultCover,...prefs.coverConfig};const change=(patch:Partial<CoverConfig>)=>save({...prefs,coverConfig:{...config,...patch}});
  const run=async(action:()=>Promise<void>)=>{try{await action();}catch(error){notify(String(error));}};
  return <div className="preference-list"><label className="setting-row"><span>仅 WiFi<small>仅在 WiFi 下加载网络封面</small></span><input type="checkbox" role="switch" aria-label="仅 WiFi" checked={config.onlyWifi===true} onChange={e=>change({onlyWifi:e.target.checked})}/></label>{config.onlyWifi&&!isTauri()&&<p className="subtle">浏览器未报告网络类型时，搜索和发现仅显示可用的本地封面。</p>}{([['useDefault','总是使用默认封面'],['horizontal','横排书名'],['adaptive','自适应书名字号'],['keepPunctuation','保留书名标点']] as const).map(([key,label])=><label className="setting-row" key={key}><span>{label}</span><input type="checkbox" checked={config[key]} onChange={e=>change({[key]:e.target.checked})}/></label>)}<button className="setting-row" onClick={()=>run(async()=>{const asset=await assetData(['ttf','otf','woff','woff2'],'font/ttf');if(asset){await new FontFace('LegadoCover',`url(${JSON.stringify(asset.data)})`).load();change({fontData:asset.data,fontName:asset.name});}})}><span>封面字体<small>{config.fontName||'系统字体'}</small></span></button>{config.fontData&&<button className="setting-row" onClick={()=>change({fontData:'',fontName:''})}><span>恢复系统字体</span></button>}<label className="setting-row"><span>自定义字号</span><input type="checkbox" checked={config.customSize} onChange={e=>change({customSize:e.target.checked})}/></label>{config.customSize&&(['titleLarge','titleSmall','authorLarge','authorSmall'] as const).map((key,index)=><label className="preference-range" key={key}>{['书名大字号','书名小字号','作者大字号','作者小字号'][index]} {Math.round(config[key])}%<input type="range" aria-label={['书名大字号','书名小字号','作者大字号','作者小字号'][index]} min={50} max={200} value={config[key]} onChange={e=>change({[key]:+e.target.value})}/></label>)}
    {[false,true].map(night=><div key={String(night)}><h3 className="preference-category">{night?'夜间':'白天'}</h3><button className="setting-row" onClick={()=>run(async()=>{const asset=await assetData(['png','jpg','jpeg','webp'],'image');if(asset)change({[night?'imageDark':'image']:asset.data});})}><span>默认封面</span></button>{config[night?'imageDark':'image']&&<button className="setting-row" onClick={()=>change({[night?'imageDark':'image']:''})}><span>恢复默认封面</span></button>}{([['showName','showNameDark','显示书名'],['showAuthor','showAuthorDark','显示作者']] as const).map(([day,dark,label])=><label className="setting-row" key={day}><span>{label}</span><input type="checkbox" checked={config[night?dark:day]} onChange={e=>change({[night?dark:day]:e.target.checked})}/></label>)}</div>)}<div className="cover-preview"><Cover book={{name:'阅读万千故事',author:'阅读'}}/></div>
  </div>;
}
