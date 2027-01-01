import {useState} from 'react';
import {Check} from 'lucide-react';
import type {Settings} from './model';
import {cardBackground,cardColorLabels,cardPalette,isCardColor,type CardColorKey} from './shelf-card-colors';
import {cssColor,themeColors} from './theme-model';
import {Modal} from './ui';

const day=['#FFFFFF','#F7EEDC','#FBE6E5','#E1EFE4','#E2EDF9','#EDE7F6'];
const night=['#181818','#382D26','#3E2830','#1D342F','#203047','#332B41'];

export function ShelfCardColor({prefs,field,close,save}:{
  prefs:Settings;field:CardColorKey;close:()=>void;save:(value:string|null)=>void;
}){
  const [draft,setDraft]=useState(prefs[field]);
  const dark=field==='shelfCardColorDark';
  const base=themeColors({...prefs,dark,themeMode:dark?'night':prefs.themeMode==='eink'?'eink':'day'}).backgroundColor;
  const color=draft===null?null:'#'+draft.trim().replace(/^#/,'').toUpperCase();
  const invalid=color!==null&&!isCardColor(color);
  const preview=cardPalette(cardBackground(invalid?prefs[field]:color,base));
  const rgb=cssColor(isCardColor(color)?color:base).slice(0,7);
  return <div className="shelf-card-picker"><Modal title={cardColorLabels[field]} page={false} close={close}>
    <div className="card-color-preview" style={{backgroundColor:preview.background,color:preview.text}}>
      <strong>朝花夕拾</strong>
      <span style={{color:preview.secondary}}>鲁迅 · 读到《从百草园到三味书屋》</span>
    </div>
    <div className="card-color-swatches">
      {(dark?night:day).map(value=><button type="button" key={value} aria-label={'选择 '+value}
        aria-pressed={value===color} onClick={()=>setDraft(value)}>
        <span style={{backgroundColor:value,color:cardPalette(value).text}}>{value===color&&<Check size={18}/>}</span>
      </button>)}
    </div>
    <div className="card-color-entry">
      <input type="color" aria-label="选取卡片颜色" value={rgb} onChange={e=>setDraft(e.target.value)}/>
      <input type="text" aria-label="卡片颜色值" placeholder="跟随主题" aria-invalid={invalid}
        aria-describedby="card-color-help" spellCheck={false} autoCapitalize="none" autoComplete="off"
        value={draft??''} onChange={e=>setDraft(e.target.value)}/>
    </div>
    <p id="card-color-help" role={invalid?'alert':undefined}>{invalid?'请输入 6 位或 8 位十六进制颜色值。':'格式：#RRGGBB 或 #AARRGGBB，前两位 AA 表示不透明度。'}</p>
    <footer>
      <button type="button" onClick={()=>setDraft(null)}>跟随主题</button>
      <button type="button" onClick={close}>取消</button>
      <button type="button" disabled={invalid} onClick={()=>save(color)}>确定</button>
    </footer>
  </Modal></div>;
}
