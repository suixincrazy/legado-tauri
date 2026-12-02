import {useEffect,useRef,useState} from 'react';
import {Modal} from './ui';
import * as storage from './storage';
import {FILENAME_RULE_KEY,FILENAME_RULE_LIMIT,previewFilename,validateFilenameRule,type FilenamePreview} from './filename-rule';
import './filename-rule.css';

export function FilenameRuleSettings({close,notify}:{close:()=>void;notify:(text:string)=>void}) {
  const [script,setScript]=useState(''),[filename,setFilename]=useState('《公开样例》作者：示例作者.txt'),[result,setResult]=useState<FilenamePreview|null>(null);
  const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[previewing,setPreviewing]=useState(false),[error,setError]=useState('');
  const active=useRef<AbortController|null>(null),alive=useRef(true),savingRef=useRef(false);
  useEffect(()=>{alive.current=true;storage.preference(FILENAME_RULE_KEY,'').then(value=>{if(alive.current)setScript(validateFilenameRule(value));}).catch(error=>{if(alive.current)setError(String(error));}).finally(()=>{if(alive.current)setLoading(false);});return()=>{alive.current=false;active.current?.abort();};},[]);
  const invalidate=()=>{active.current?.abort();active.current=null;setPreviewing(false);setResult(null);setError('');};
  const leave=()=>{if(!savingRef.current){active.current?.abort();close();}};
  const preview=async()=>{
    invalidate();const controller=new AbortController();active.current=controller;setPreviewing(true);
    try{const value=await previewFilename(filename,script,controller.signal);if(alive.current&&active.current===controller)setResult(value);}
    catch(error){if(alive.current&&!controller.signal.aborted)setError(String(error));}
    finally{if(active.current===controller){active.current=null;if(alive.current)setPreviewing(false);}}
  };
  const save=async()=>{
    if(loading||savingRef.current)return;savingRef.current=true;setSaving(true);setError('');
    try{await storage.put('settings',FILENAME_RULE_KEY,validateFilenameRule(script));if(alive.current){notify(script.trim()?'文件名规则已保存':'已恢复默认文件名解析');close();}}
    catch(error){if(alive.current)setError(error instanceof Error?error.message:String(error));}
    finally{savingRef.current=false;if(alive.current)setSaving(false);}
  };
  return <Modal title="文件名解析规则" close={leave} bodyClassName="filename-rule-body">
    <div className="filename-rule-scroll">
      <p>用于新导入的 TXT 和文字 EPUB，支持单文件、目录、ZIP 成员与远程导入。已有书籍不会改名，原文件保持不变。</p>
      <p>脚本接收去掉扩展名的 <code>src</code>，将书名与作者赋给 <code>name</code>、<code>author</code>。留空使用默认解析。异常、超时或空书名回退默认结果。</p>
      <label>文件名脚本<textarea aria-label="文件名脚本" disabled={loading||saving} spellCheck={false} maxLength={FILENAME_RULE_LIMIT} value={script} placeholder={'var name = src;\nvar author = "";'} onChange={event=>{invalidate();setScript(event.target.value);}}/></label>
      <div className="filename-rule-tools"><button disabled={loading||saving} onClick={()=>{invalidate();setScript('');}}>清空规则</button><button disabled={loading||saving} onClick={()=>{invalidate();setScript('var parts = src.split(" - ");\nvar name = parts[0];\nvar author = parts.slice(1).join(" - ");');setFilename('公开样例 - 示例作者.txt');}}>填入示例</button></div>
      <label>预览文件名<input aria-label="预览文件名" disabled={loading||saving} value={filename} maxLength={1024} onChange={event=>{invalidate();setFilename(event.target.value);}}/></label>
      <div className="filename-rule-tools"><button disabled={loading||saving||!filename.trim()} onClick={()=>previewing?invalidate():void preview()}>{previewing?'取消预览':'预览解析结果'}</button><span role="status">{loading?'正在读取规则':previewing?'正在预览':result?result.custom?'已使用脚本解析':'已使用默认解析':''}</span></div>
      {result&&<div className="filename-rule-result" aria-label="文件名预览结果"><p>输入：{result.src}</p><p>书名：<strong>{result.name}</strong></p><p>作者：<strong>{result.author||'未知作者'}</strong></p>{result.warning&&<p role="status">{result.warning}</p>}</div>}
      <p>EPUB 的内置书名和作者优先，缺少时才使用文件名解析结果。预览只分析文件名，不读取书籍。规则只支持同步 JavaScript，不提供网络、文件或书源接口。</p>
      {error&&<p role="alert">{error}</p>}
    </div>
    <div className="filename-rule-actions"><button disabled={saving} onClick={leave}>取消</button><button className="primary" disabled={loading||saving} onClick={()=>void save()}>{saving?'正在保存':'保存规则'}</button></div>
  </Modal>;
}
