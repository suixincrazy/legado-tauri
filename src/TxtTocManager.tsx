import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LegadoIcon } from './LegadoIcon';
import { defaultTxtRules, parseTxtRules, applyTxtRule, reparseTxtBook, type TxtTocRule } from './txt-rules';
import { pickFiles, saveFile } from './files';
import { decodeText } from './import';
import { fetchText } from './network';
import type { Book } from './model';
import * as storage from './storage';
import './txt-toc-manager.css';

const sample={
  rule:'^第[一二三四五六七八九十]+[卷章].*$',
  volumeRule:'^第[一二三四五六七八九十]+卷',
  example:'第一卷 山行\n第一章 清晨\n薄雾散去。\n第二卷 归途',
};
const fields=[['name','名称'],['rule','章节正则'],['volumeRule','分卷正则'],['replacement','JS处理'],['example','示例']] as const;
const showResult=(node:HTMLElement|null)=>node?.scrollIntoView?.({block:'nearest'});

function checkedRule(draft:TxtTocRule,preview=false) {
  if(!preview&&!draft.name.trim())throw new Error('请填写规则名称');
  if(!draft.rule.trim()&&(draft.volumeRule?.trim()||!defaultTxtRules.some(rule=>rule.id===draft.id&&!rule.rule)))
    throw new Error('请填写章节正则，需同时匹配卷名和章名');
  try{return parseTxtRules(JSON.stringify({...draft,name:draft.name.trim()?draft.name:'测试'}))[0];}
  catch(error){
    if(error instanceof SyntaxError)throw new Error('章节正则格式错误，请检查表达式');
    throw error;
  }
}

export function TxtTocManager({notify,book,saveBook,done}:{notify:(text:string)=>void;book?:Book;saveBook?:(book:Book)=>Promise<void>;done?:()=>void}) {
  const [rules,setRules]=useState<TxtTocRule[]>([]),[draft,setDraft]=useState<TxtTocRule|null>(null),[selected,setSelected]=useState(new Set<number>());
  const [toolbar,setToolbar]=useState<HTMLElement|null>(null),[popup,setPopup]=useState(''),[url,setUrl]=useState(''),[output,setOutput]=useState(''),[busy,setBusy]=useState(false);
  const [chosen,setChosen]=useState(book?.txtTocRuleId),[discard,setDiscard]=useState(false);
  const [error,setError]=useState(''),[testing,setTesting]=useState(false);
  const previewId=useRef(0),saving=useRef(false);
  const editor=useRef<HTMLDivElement>(null),editing=!!draft;
  useEffect(()=>{
    const root=editor.current;
    if(!root||!editing)return;
    root.scrollIntoView?.({block:'start'});
    // WebKit can shrink only the visual viewport when the keyboard appears.
    const viewport=window.visualViewport;
    const reveal=()=>{
      const overlap=viewport?Math.max(0,window.innerHeight-viewport.height-viewport.offsetTop):0;
      root.style.setProperty('--txt-keyboard',overlap+'px');
      const active=document.activeElement;
      if(active instanceof HTMLTextAreaElement&&root.contains(active))active.scrollIntoView?.({block:'nearest'});
    };
    reveal();
    viewport?.addEventListener('resize',reveal);
    window.addEventListener('resize',reveal);
    return ()=>{viewport?.removeEventListener('resize',reveal);window.removeEventListener('resize',reveal);};
  },[editing]);
  const edit=(next:TxtTocRule|null)=>{
    previewId.current++;
    setDraft(next);setDiscard(false);setTesting(false);setOutput('');setError('');
  };
  const persist=async(next:TxtTocRule[])=>{next=next.sort((a,b)=>a.serialNumber-b.serialNumber);await storage.put('settings','txtTocRules',next);setRules(next);};
  const run=async(action:()=>Promise<void>)=>{setBusy(true);try{await action();}catch(error){notify(String(error));}finally{setBusy(false);}};
  useEffect(()=>{setToolbar(document.getElementById('txt-rule-toolbar'));storage.preference<TxtTocRule[]>('txtTocRules',defaultTxtRules).then(setRules);},[]);
  const leave=()=>{if(draft && JSON.stringify(draft)!==JSON.stringify(rules.find(rule=>rule.id===draft.id)))setDiscard(true);else edit(null);};
  useEffect(()=>{
    const page=toolbar?.closest('[role="dialog"]');
    const back=(event:Event)=>{if(saving.current){event.preventDefault();return;}if(discard)setDiscard(false);else if(popup)setPopup('');else if(draft)leave();else return;event.preventDefault();};
    page?.addEventListener('legado-page-back',back);return ()=>page?.removeEventListener('legado-page-back',back);
  },[toolbar,draft,rules,popup,discard]);
  const merge=async(incoming:TxtTocRule[])=>{const map=new Map(rules.map(rule=>[rule.id,rule]));incoming.forEach(rule=>map.set(rule.id,rule));await persist([...map.values()]);notify(`已导入 ${incoming.length} 条目录规则`);setPopup('');};
  const save=async()=>{
    if(!draft||busy||saving.current)return;
    saving.current=true;setBusy(true);edit(draft);
    try{
      const rule=checkedRule(draft);
      await persist([...rules.filter(item=>item.id!==rule.id),rule]);
      edit(null);
    }catch(err){setError(err instanceof Error?err.message:'未能保存目录规则，请重试');}
    finally{saving.current=false;setBusy(false);}
  };
  const test=async()=>{
    if(!draft||busy||testing)return;
    const id=++previewId.current;
    setOutput('');setError('');setTesting(true);
    try{
      const rule=checkedRule(draft,true);
      if(!rule.example.trim())throw new Error('请填写用于测试的示例文本');
      const chapters=await applyTxtRule(rule.example,rule,book);
      if(previewId.current===id)setOutput(chapters.map(chapter=>(chapter.isVolume?'分卷':'章节')+'　'+chapter.title).join('\n'));
    }catch(err){
      if(previewId.current===id)setError(err instanceof Error?err.message:'目录测试失败，请检查规则');
    }finally{if(previewId.current===id)setTesting(false);}
  };
  return <div className="txt-rule-manager">
    {toolbar && createPortal(<><span className="source-manager-title">{draft?'编辑目录规则':'TXT目录规则'}</span>{draft?<button className="text-button" disabled={busy} onClick={save}>保存</button>:<><button className="icon-button" aria-label="添加目录规则" onClick={()=>setDraft({id:Date.now(),name:'',rule:'',replacement:'',example:'',enable:true,serialNumber:rules.length})}><LegadoIcon name="ic_add"/></button><button className="icon-button" aria-label="目录规则菜单" onClick={()=>setPopup(popup?'':'menu')}><LegadoIcon name="ic_more_vert"/></button></>}</>,toolbar)}
    {draft?<div className="rule-editor-page txt-rule-editor" ref={editor}>
      {fields.map(([key,label])=><label className="field" key={key}>
        {label}{key==='volumeRule'&&<span>（可选）</span>}
        <textarea aria-label={label} spellCheck={false} autoCapitalize="off" autoCorrect="off" disabled={busy}
          rows={key==='example'?4:key==='name'?1:2} value={draft[key]??''}
          placeholder={key==='replacement'?'可选，处理匹配到的标题':key==='name'?undefined:sample[key]}
          aria-describedby={key==='volumeRule'?'txt-volume-help':undefined}
          onFocus={e=>e.currentTarget.scrollIntoView?.({block:'nearest'})} onChange={e=>edit({...draft,[key]:e.target.value})}/>
        {key==='volumeRule'&&<small id="txt-volume-help">先用章节正则识别卷名和章名，再用分卷正则从这些标题中找出卷名。留空时不额外标记分卷。</small>}
      </label>)}
      <div className="txt-rule-actions">
        {!draft.rule&&!draft.volumeRule&&!draft.example&&!draft.replacement&&<button className="text-button" disabled={busy} onClick={()=>edit({...draft,...sample})}>填入分卷示例</button>}
        <button className="text-button" disabled={busy||testing} onClick={test}>测试</button>
      </div>
      {testing&&<p role="status">正在测试目录规则…</p>}
      {error&&<p role="alert" ref={showResult}>{error}</p>}
      {output&&<pre className="replace-preview" aria-label="目录测试结果" aria-live="polite" ref={showResult}>{output}</pre>}
    </div>:<>{rules.map(rule=><div className="txt-rule-row" key={rule.id}><div><label><input type={book?'radio':'checkbox'} name={book?'book-toc-rule':undefined} aria-label={`选择 ${rule.name}`} checked={book?chosen===rule.id:selected.has(rule.id)} onChange={()=>book?setChosen(rule.id):setSelected(old=>{const next=new Set(old);next.has(rule.id)?next.delete(rule.id):next.add(rule.id);return next;})}/><span>{rule.name}</span></label><label className="source-enable"><input type="checkbox" role="switch" aria-label={`启用 ${rule.name}`} checked={rule.enable} disabled={busy} onChange={e=>run(()=>persist(rules.map(item=>item.id===rule.id?{...item,enable:e.target.checked}:item)))}/></label><button className="icon-button" aria-label={`编辑 ${rule.name}`} onClick={()=>setDraft({...rule})}><LegadoIcon name="ic_edit"/></button><button className="icon-button" aria-label={`目录规则操作 ${rule.name}`} onClick={()=>{setSelected(new Set([rule.id]));setPopup('item');}}><LegadoIcon name="ic_more_vert"/></button></div><small>{rule.example}</small></div>)}
      {book?<div className="library-batch"><button className="text-button" disabled={busy||chosen===undefined} onClick={()=>run(async()=>{const rule=rules.find(item=>item.id===chosen);if(rule&&saveBook){await saveBook(await reparseTxtBook(book,rule));done?.();}})}>确认使用此规则</button></div>:selected.size>0&&<div className="library-batch source-actions"><button onClick={()=>setSelected(new Set(rules.map(rule=>rule.id)))}>全选</button><button onClick={()=>setSelected(new Set(rules.filter(rule=>!selected.has(rule.id)).map(rule=>rule.id)))}>反选</button><button onClick={()=>run(()=>persist(rules.map(rule=>selected.has(rule.id)?{...rule,enable:true}:rule)))}>启用</button><button onClick={()=>run(()=>persist(rules.map(rule=>selected.has(rule.id)?{...rule,enable:false}:rule)))}>禁用</button><button onClick={()=>setPopup('delete')}>删除</button><button onClick={()=>run(async()=>{await saveFile('txtTocRule.json',JSON.stringify(rules.filter(rule=>selected.has(rule.id)),null,2));})}>导出</button></div>}
    </>}
    {['menu','item'].includes(popup)&&<><button className="source-panel-dismiss" aria-label="关闭目录规则菜单" onClick={()=>setPopup('')}/><div className="source-popup">{popup==='menu'?<><button onClick={()=>run(async()=>{const files=await pickFiles(['json']);if(files[0])await merge(parseTxtRules(decodeText(files[0].bytes)));})}>本地导入</button><button onClick={()=>setPopup('import')}>网络导入</button><button onClick={()=>run(()=>merge(defaultTxtRules))}>导入默认规则</button><button onClick={()=>setPopup('help')}>帮助</button></>:<><button onClick={()=>run(async()=>{const original=rules.find(rule=>selected.has(rule.id));if(original)setDraft({...original,id:Date.now(),name:original.name+' 副本',serialNumber:rules.length});setPopup('');})}>复制</button><button onClick={()=>setPopup('delete')}>删除</button><button onClick={()=>run(async()=>{await saveFile('txtTocRule.json',JSON.stringify(rules.filter(rule=>selected.has(rule.id)),null,2));setPopup('');})}>导出</button></>}</div></>}
    {['import','delete','help'].includes(popup)&&<div className="dialog-overlay"><div className="material-dialog" role="dialog" aria-label={popup==='import'?'网络导入':popup==='delete'?'删除目录规则':'目录规则帮助'}><h3>{popup==='import'?'网络导入':popup==='delete'?'删除目录规则':'TXT目录规则'}</h3>{popup==='import'?<input aria-label="目录规则网址" type="url" value={url} onChange={e=>setUrl(e.target.value)}/>:popup==='delete'?<p>删除选中的 {selected.size} 条目录规则？</p>:<>
        <p>章节正则先匹配所有目录标题，包括卷名和章名。例如 <code>{sample.rule}</code> 可匹配“第一卷 山行”和“第一章 清晨”。</p>
        <p>分卷正则可留空。例如填写 <code>{sample.volumeRule}</code>，即可把“第一卷 山行”标为分卷。卷名下若有正文，目录会保留同名章节供阅读。</p>
        <p>在示例中粘贴原文，点“测试”预览目录。JS处理接收 result、index、prevTitle、prevLength、lastVolumeTitle、book，可用 java.putVolume(title) 添加分卷。返回空字符串时忽略该标题。</p>
        <p>导入默认规则会恢复内置规则并保留自定义规则。</p>
      </>}<footer><button onClick={()=>setPopup('')}>取消</button>{popup!=='help'&&<button disabled={busy} onClick={()=>run(async()=>{if(popup==='import')await merge(parseTxtRules((await fetchText({url})).body));else {await persist(rules.filter(rule=>!selected.has(rule.id)));setSelected(new Set());setPopup('');}})}>确定</button>}</footer></div></div>}
    {discard&&<div className="dialog-overlay"><div className="material-dialog" role="dialog" aria-label="保存目录规则"><h3>保存修改</h3><p>目录规则已修改，是否保存？</p><footer><button onClick={()=>edit(null)}>不保存</button><button onClick={()=>setDiscard(false)}>取消</button><button disabled={busy} onClick={save}>保存</button></footer></div></div>}
    {busy&&<p role="status">正在处理目录规则…</p>}
  </div>;
}
