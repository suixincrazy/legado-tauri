import {useState} from 'react';
import {LegadoIcon} from './LegadoIcon';

export function GroupCover({cover,name}:{cover?:string;name:string}) {
  const [failed,setFailed]=useState<string>();
  const local=typeof cover==='string'&&/^data:image\/(png|jpeg|webp);base64,/.test(cover),unavailable=!!cover&&(!local||failed===cover);
  const label=unavailable?'封面无法显示，已使用默认图标':cover?'分组封面':'默认分组封面';
  return <span className="group-cover" role="img" aria-label={`${name}：${label}`} title={label}>{local&&!unavailable?<img src={cover} alt="" onError={()=>setFailed(cover)}/>:<LegadoIcon name="ic_folder_outline" size={40}/>}{unavailable?<small className="group-cover-fallback">默认</small>:null}</span>;
}
