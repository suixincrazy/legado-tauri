import {useEffect,useRef,useState} from 'react';
import {Plus,Sparkles,Trash2} from 'lucide-react';
import type {ShelfTagColor} from './model';
import {generateTagColors,isTagColor,tagColorFromText} from './shelf-tag-colors';
import {cssColor,dayTheme} from './theme-model';
import {IconButton,Modal} from './ui';

type Props={
  primary:string;
  colors:ShelfTagColor[];
  close:()=>void;
  save:(colors:ShelfTagColor[])=>void;
};

export function ShelfTagColors({primary,colors,close,save}:Props){
  const base=cssColor(primary).slice(0,7);
  const generate=()=>generateTagColors(isTagColor(base)?base:dayTheme.primaryColor);
  const [draft,setDraft]=useState(colors);
  const list=useRef<HTMLDivElement>(null);
  const pendingFocus=useRef<number|null>(null);
  useEffect(()=>{
    const index=pendingFocus.current;
    if(index===null)return;
    pendingFocus.current=null;
    const row=list.current?.children.item(index);
    const target=row?.querySelector('input')??list.current?.closest('.modal')?.querySelector<HTMLButtonElement>('[aria-label="添加颜色"]');
    target?.focus();
    target?.scrollIntoView({block:'nearest'});
  },[draft]);
  const focusRow=(index:number)=>{pendingFocus.current=index;};
  const add=()=>{
    const palette=generate();
    setDraft([...draft,palette[draft.length%palette.length]]);
    focusRow(draft.length);
  };
  const remove=(index:number)=>{
    setDraft(draft.filter((_,i)=>i!==index));
    focusRow(Math.min(index,draft.length-2));
  };
  const edit=(index:number,text:string)=>{
    setDraft(draft.map((pair,i)=>i!==index?pair:isTagColor(text)?tagColorFromText(text):{...pair,text}));
  };
  const invalid=draft.some(pair=>!isTagColor(pair.text));
  const actions=<>
    <IconButton label="按主题生成" onClick={()=>{setDraft(generate());focusRow(0);}}><Sparkles/></IconButton>
    <IconButton label="添加颜色" onClick={add}><Plus/></IconButton>
  </>;
  return <div className="shelf-tag-colors"><Modal title="管理标签颜色" page={false} actions={actions} close={close}>
    <p>按主题生成 8 组颜色，或逐个添加。每本书从第一组开始循环使用。</p>
    <div ref={list}>
      {draft.map(({text,background},i)=>{
        const valid=isTagColor(text),label='标签 '+(i+1);
        return <div className="tag-color-row" key={i}>
          <span style={valid?{color:text,backgroundColor:background}:undefined}>{label}</span>
          <input type="color" aria-label={label+' 选色'} value={valid?text:'#000000'} onChange={e=>edit(i,e.target.value)}/>
          <input aria-label={label+' 文字色'} type="text" aria-invalid={!valid} placeholder="#RRGGBB" spellCheck={false}
            autoCapitalize="none" autoComplete="off" value={text} onChange={e=>edit(i,e.target.value)}/>
          <IconButton label={'删除'+label} onClick={()=>remove(i)}><Trash2/></IconButton>
        </div>;
      })}
    </div>
    {!draft.length&&<p>暂无自定义颜色，标签使用默认配色。</p>}
    {invalid&&<p role="alert">请输入 # 和六位十六进制颜色值，例如 #795548。</p>}
    <footer><button onClick={close}>取消</button><button disabled={invalid} onClick={()=>save(draft)}>确定</button></footer>
  </Modal></div>;
}
