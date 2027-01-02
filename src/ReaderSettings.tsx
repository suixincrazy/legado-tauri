import { useState, type CSSProperties, type ReactNode } from 'react';
import { UNDERLINE_DISTANCE, UNDERLINE_MODES, UNDERLINE_WIDTH, type Settings } from './model';
import './reader-underline.css';
import { Modal } from './ui';
import {readerColors} from './theme-model';
import { pickFiles } from './files';

function Slider({label,value,min,max,step=1,change}:{label:string;value:number;min:number;max:number;step?:number;change:(value:number)=>void}) {
  return <div className="detail-seekbar"><span>{label}</span><button aria-label={`减小${label}`} disabled={value<=min} onClick={()=>change(Math.max(min,+(value-step).toFixed(2)))}>−</button><input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={e=>change(+e.target.value)}/><output>{Number(value.toFixed(2))}</output><button aria-label={`增大${label}`} disabled={value>=max} onClick={()=>change(Math.min(max,+(value+step).toFixed(2)))}>+</button></div>;
}
export async function assetData(extensions:string[],mime:string) {
  const files=await pickFiles(extensions);if(!files[0])return;
  if(files[0].bytes.length>20*1024*1024)throw new Error('文件请小于 20 MB');
  const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(new Blob([new Uint8Array(files[0].bytes)],{type:mime==='image'?`image/${files[0].name.split('.').pop()?.replace('jpg','jpeg')}`:mime}));});
  return {data,name:files[0].name};
}
export function underlinedText(prefs:Settings,part:'body'|'title',content:ReactNode){
  const enabled=part==='title'?prefs.underlineTitleEnabled&&prefs.titleAlign!=='hidden':prefs.underlineBodyEnabled;
  if(!enabled||prefs.underlineMode==='off'||!prefs.underlineWidth)return content;
  return <span className="reader-underline" data-underline={prefs.underlineMode}>{content}</span>;
}

export function underlineStyle(prefs:Settings){
  return {
    '--underline-width':prefs.underlineWidth+'px',
    '--underline-distance':prefs.underlineDistance+'px',
    '--underline-color':prefs.underlineColor||'currentColor',
  } as CSSProperties;
}

const underlineLabels:Record<Settings['underlineMode'],string>={
  off:'关闭',solid:'实线',dashed:'虚线',dotted:'点线',double:'双实线',wavy:'波浪线','double-dashed':'双虚线',
};

function UnderlineSettings({prefs,save,close}:{prefs:Settings;save:(prefs:Settings)=>void;close:()=>void}){
  const colors=readerColors(prefs);
  const ink=colors.readerTextColor||{paper:'#3e3d3b',white:'#292929',green:'#344331',night:'#adadad'}[prefs.readerTheme];
  const patch=(value:Partial<Settings>)=>save({...prefs,...value});
  return <div className="underline-sheet">
    <Modal page={false} title="文字下划线" close={close}>
      <div className={`underline-preview ${prefs.readerTheme}`} style={{...underlineStyle(prefs),color:ink,backgroundColor:colors.readerBackgroundColor||undefined}}>
        {underlinedText(prefs,'title',<strong>山行</strong>)}
        <div>{underlinedText(prefs,'body','白云深处有人家。')}</div>
      </div>
      <label className="setting-row"><span>下划线样式</span>
        <select aria-label="下划线样式" value={prefs.underlineMode} onChange={e=>patch({underlineMode:e.target.value as Settings['underlineMode']})}>
          {UNDERLINE_MODES.map(value=><option key={value} value={value}>{underlineLabels[value]}</option>)}
        </select>
      </label>
      <div className="underline-scopes">
        <label>正文<input type="checkbox" role="switch" aria-label="正文下划线" checked={prefs.underlineBodyEnabled} onChange={e=>patch({underlineBodyEnabled:e.target.checked})}/></label>
        <label>标题<input type="checkbox" role="switch" aria-label="标题下划线" checked={prefs.underlineTitleEnabled} onChange={e=>patch({underlineTitleEnabled:e.target.checked})}/></label>
      </div>
      <div className="underline-color-row">
        <label>颜色<input type="color" aria-label="下划线颜色" value={prefs.underlineColor||ink.slice(0,7)} onChange={e=>patch({underlineColor:e.target.value})}/></label>
        <button className="text-button" aria-pressed={!prefs.underlineColor} onClick={()=>patch({underlineColor:''})}>跟随文字颜色</button>
      </div>
      <Slider label="下划线粗细" {...UNDERLINE_WIDTH} value={prefs.underlineWidth} change={underlineWidth=>patch({underlineWidth})}/>
      <Slider label="下划线距离" {...UNDERLINE_DISTANCE} value={prefs.underlineDistance} change={underlineDistance=>patch({underlineDistance})}/>
    </Modal>
  </div>;
}

export function ReaderStyleSettings({prefs,save,notify}:{prefs:Settings;save:(prefs:Settings)=>void;notify:(text:string)=>void}) {
  const [panel,setPanel]=useState('');
  const colors=readerColors(prefs);
  const changeColors=(patch:Partial<Settings>)=>save({...prefs,readerBackground:colors.readerBackground||'',readerBackgroundColor:colors.readerBackgroundColor||'',readerTextColor:colors.readerTextColor||'',readerColors:undefined,...patch});
  const run=async(action:()=>Promise<void>)=>{try{await action();}catch(error){notify(String(error));}};
  return <div className="reader-settings original-read-style">
    <div className="reader-style-toolbar"><button aria-pressed={prefs.readBold||prefs.readThin} onClick={()=>save({...prefs,readBold:!prefs.readBold&&!prefs.readThin,readThin:prefs.readBold})}>{prefs.readBold?'粗体':prefs.readThin?'细体':'正常'}</button><button onClick={()=>setPanel('font')}>字体</button><button onClick={()=>setPanel('indent')}>缩进</button><button onClick={()=>save({...prefs,chineseConversion:prefs.chineseConversion==='none'?'simple':prefs.chineseConversion==='simple'?'traditional':'none'})}>{prefs.chineseConversion==='none'?'原文':prefs.chineseConversion==='simple'?'简体':'繁体'}</button><button onClick={()=>setPanel('padding')}>边距</button><button onClick={()=>setPanel('info')}>信息</button></div>
    <button className="underline-entry" aria-label="下划线" aria-haspopup="dialog" onClick={()=>setPanel('underline')}>
      <span>下划线</span><span>{underlineLabels[prefs.underlineMode]}</span>
    </button>
    <Slider label="字号" value={prefs.fontSize} min={5} max={100} change={fontSize=>save({...prefs,fontSize})}/>
    <Slider label="字距" value={prefs.letterSpacing} min={-.5} max={.5} step={.01} change={letterSpacing=>save({...prefs,letterSpacing})}/>
    <Slider label="行距" value={prefs.lineHeight} min={1} max={3} step={.05} change={lineHeight=>save({...prefs,lineHeight})}/>
    <Slider label="段距" value={prefs.paragraphSpace} min={0} max={2} step={.1} change={paragraphSpace=>save({...prefs,paragraphSpace})}/>
    <div className="read-style-section"><p>翻页动画</p><div className="page-anim-options">{([['cover','覆盖'],['slide','滑动'],['simulation','仿真'],['scroll','滚动'],['none','无']] as const).map(([value,label])=><button key={value} aria-pressed={value==='scroll'?prefs.pageMode==='scroll':prefs.pageMode==='pages'&&prefs.pageAnimation===value} onClick={()=>save({...prefs,pageMode:value==='scroll'?'scroll':'pages',pageAnimation:value==='scroll'?prefs.pageAnimation:value})}>{label}</button>)}</div></div>
    <div className="read-style-section"><p>背景文字样式<button className="text-button" onClick={()=>setPanel('colors')}>编辑</button></p><div className="read-background-options">{(['paper','white','green','night'] as const).map((theme,i)=><button key={theme} aria-label={['默认','白色','绿色','夜间'][i]} aria-pressed={prefs.readerTheme===theme&&!colors.readerBackground&&!colors.readerBackgroundColor} className={`theme-swatch ${theme}`} onClick={()=>changeColors({readerTheme:theme,readerBackground:'',readerBackgroundColor:'',readerTextColor:''})}>文字</button>)}<button className="theme-swatch" onClick={()=>run(async()=>{const asset=await assetData(['png','jpg','jpeg','webp'],'image');if(asset)changeColors({readerBackground:asset.data,readerBackgroundColor:''});})}>图片</button></div></div>
    {panel==='underline'?<UnderlineSettings prefs={prefs} save={save} close={()=>setPanel('')}/>:panel&&<Modal page={false} title={{font:'字体',indent:'缩进',padding:'边距',info:'信息',colors:'背景文字样式'}[panel]||''} close={()=>setPanel('')}>
      {panel==='font'?<><button className="setting-row" onClick={()=>save({...prefs,font:'sans',fontData:'',fontName:''})}><span>系统字体</span>{prefs.font==='sans'&&!prefs.fontData&&'✓'}</button><button className="setting-row" onClick={()=>save({...prefs,font:'serif',fontData:'',fontName:''})}><span>系统衬线字体</span>{prefs.font==='serif'&&!prefs.fontData&&'✓'}</button><button className="setting-row" onClick={()=>run(async()=>{const asset=await assetData(['ttf','otf','woff','woff2'],'font/ttf');if(asset){const face=new FontFace('LegadoReadFont',`url(${JSON.stringify(asset.data)})`);await face.load();save({...prefs,fontData:asset.data,fontName:asset.name});}})}><span>导入字体<small>{prefs.fontName}</small></span></button></>:panel==='indent'?<div className="preference-list">{[0,1,2,3,4].map(count=><label className="setting-row" key={count}><span>{count} 字符</span><input type="radio" name="indent" checked={prefs.textIndent===count} onChange={()=>save({...prefs,textIndent:count})}/></label>)}</div>:panel==='padding'?<>{([['readerPaddingTop','上边距'],['readerPaddingBottom','下边距'],['readerPaddingLeft','左边距'],['readerPaddingRight','右边距']] as const).map(([key,label])=><Slider key={key} label={label} value={prefs[key]} min={0} max={100} change={value=>save({...prefs,[key]:value})}/>)}</>:panel==='info'?<div className="preference-list"><label className="setting-row"><span>显示页眉</span><input type="checkbox" checked={prefs.showHeader} onChange={e=>save({...prefs,showHeader:e.target.checked})}/></label><label className="setting-row"><span>显示页脚</span><input type="checkbox" checked={prefs.showFooter} onChange={e=>save({...prefs,showFooter:e.target.checked})}/></label><label className="setting-row"><span>章节标题位置</span><select aria-label="章节标题位置" value={prefs.titleAlign} onChange={e=>save({...prefs,titleAlign:e.target.value as Settings['titleAlign']})}>{[['left','居左'],['center','居中'],['right','居右'],['hidden','隐藏']].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><Slider label="标题字号" value={prefs.titleSize} min={5} max={100} change={titleSize=>save({...prefs,titleSize})}/></div>:<div className="preference-list"><label className="setting-row"><span>文字颜色</span><input aria-label="文字颜色" type="color" value={(colors.readerTextColor||'#3e3d3b').slice(0,7)} onChange={e=>changeColors({readerTextColor:e.target.value})}/></label><label className="setting-row"><span>背景颜色</span><input aria-label="背景颜色" type="color" value={(colors.readerBackgroundColor||'#eeeeee').slice(0,7)} onChange={e=>changeColors({readerBackgroundColor:e.target.value,readerBackground:''})}/></label><button className="setting-row" onClick={()=>changeColors({readerTextColor:'',readerBackground:'',readerBackgroundColor:''})}><span>恢复默认</span></button></div>}
    </Modal>}
  </div>;
}
export function ReaderSettings({prefs,save,configureMenu}:{prefs:Settings;save:(prefs:Settings)=>void;configureMenu?:()=>void}) {
  return <div className="preference-list">{configureMenu&&<button className="setting-row" onClick={configureMenu}><span>自定义阅读菜单<small>选择和调整阅读页右上角菜单中的操作</small></span></button>}<label className="setting-row"><span>屏幕方向</span><select aria-label="屏幕方向" value={prefs.screenOrientation} onChange={e=>save({...prefs,screenOrientation:e.target.value as Settings['screenOrientation']})}><option value="auto">跟随系统</option><option value="portrait">竖屏</option><option value="landscape">横屏</option></select></label><label className="setting-row"><span>保持屏幕常亮</span><input type="checkbox" role="switch" checked={prefs.keepScreenOn} onChange={e=>save({...prefs,keepScreenOn:e.target.checked})}/></label><label className="setting-row"><span>横屏双页</span><input type="checkbox" role="switch" checked={prefs.twoPage} onChange={e=>save({...prefs,twoPage:e.target.checked})}/></label><label className="setting-row"><span>下拉切换书签<small>适用于翻页模式；滚动模式仅在章节顶部触发</small></span><input type="checkbox" role="switch" checked={prefs.pullToToggleBookmark} onChange={e=>save({...prefs,pullToToggleBookmark:e.target.checked})}/></label><label className="setting-row"><span>下拉书签阈值<small>下拉触发距离，0 为默认值</small></span><input className="pull-bookmark-distance" aria-label="下拉书签阈值" type="number" min={0} max={9999} step={1} value={prefs.pullBookmarkDistance} onChange={e=>{const value=e.target.valueAsNumber;if(Number.isInteger(value)&&value>=0&&value<=9999)save({...prefs,pullBookmarkDistance:value});}}/> px</label><label className="setting-row"><span>进度条行为</span><select aria-label="进度条行为" value={prefs.progressBarBehavior||'page'} onChange={e=>save({...prefs,progressBarBehavior:e.target.value as 'page'|'chapter'})}><option value="page">调整本章页数</option><option value="chapter">调整章节位置</option></select></label><Slider label="自动阅读间隔（秒）" value={prefs.autoPageSeconds} min={2} max={120} change={autoPageSeconds=>save({...prefs,autoPageSeconds})}/><label className="setting-row"><span>显示亮度调节</span><input type="checkbox" role="switch" checked={prefs.showBrightnessView!==false} onChange={e=>save({...prefs,showBrightnessView:e.target.checked})}/></label><label className="setting-row"><span>亮度跟随系统</span><input type="checkbox" role="switch" checked={prefs.brightness===-1} onChange={e=>save({...prefs,brightness:e.target.checked?-1:.5})}/></label>{prefs.brightness>=0&&<Slider label="亮度" value={Math.round(prefs.brightness*100)} min={1} max={100} change={value=>save({...prefs,brightness:value/100})}/>}</div>;
}
