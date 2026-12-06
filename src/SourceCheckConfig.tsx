import {useEffect,useRef,useState} from 'react';
import {sourceCheckDependencies,sourceCheckOptionLabels,validateSourceCheckOptions,type SourceCheckOptions} from './source-check-options';
import {saveSourceCheckOptions} from './storage';

export function SourceCheckConfig({options,close,saved}:{options:SourceCheckOptions;close:()=>void;saved:(options:SourceCheckOptions,changed:boolean)=>void}){
  const [draft,setDraft]=useState(options),[timeout,setTimeoutValue]=useState(String(options.timeoutSeconds)),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [concurrency,setConcurrency]=useState(String(options.concurrency));
  const active=useRef(true),controller=useRef<AbortController|null>(null);
  useEffect(()=>{active.current=true;return()=>{active.current=false;controller.current?.abort();};},[]);
  const cancel=()=>{controller.current?.abort();close();};
  const save=async()=>{
    const next=new AbortController();controller.current=next;setError('');
    try{
      if(!/^\d+$/.test(timeout))throw Error('校验超时必须是 1–300 秒的整数');
      if(!/^\d+$/.test(concurrency))throw Error('同时校验书源数必须是 1–4 的整数');
      const value=validateSourceCheckOptions({...draft,timeoutSeconds:Number(timeout),concurrency:Number(concurrency)});setBusy(true);
      const changed=await saveSourceCheckOptions(value,next.signal);if(active.current&&!next.signal.aborted)saved(value,changed);
    }catch(error){if(active.current&&!next.signal.aborted)setError(error instanceof Error?error.message:String(error));}
    finally{if(active.current&&!next.signal.aborted)setBusy(false);}
  };
  return <div className="source-tool-dialog source-check source-check-config" role="dialog" aria-label="校验设置" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancel();}}}>
    <h3>校验设置</h3><label className="source-check-timeout">每个书源超时（秒）<input aria-label="校验超时秒数" inputMode="numeric" value={timeout} disabled={busy} onChange={event=>setTimeoutValue(event.target.value)}/></label>
    <p className="subtle">1–300 秒。单次请求和脚本运行仍受各自时限保护。</p>
    <label className="source-check-timeout">同时校验书源数<input aria-label="同时校验书源数" inputMode="numeric" value={concurrency} disabled={busy} onChange={event=>setConcurrency(event.target.value)}/></label>
    <p className="subtle">1–4 个，默认 1 个。排队时间不计入每个书源的超时；停止时保留已完成结果。</p>
    <label className="check-line"><input type="checkbox" aria-label="快速校验" checked={draft.quickMode} disabled={busy} onChange={event=>setDraft({...draft,quickMode:event.target.checked})}/>快速校验</label>
    <p className="subtle">搜索与发现同时检查，任一失败均报告失败。双分支时最多同时校验 2 个书源；共用每源超时，脚本临时变量独立。默认关闭。</p>
    <div className="source-check-options">{sourceCheckOptionLabels.map(([key,label])=><label className="check-line" key={key}><input type="checkbox" aria-label={'校验'+label} checked={draft[key]} disabled={busy||(key==='info'&&!draft.search&&!draft.discovery)||(key==='toc'&&!draft.info)||(key==='content'&&!draft.toc)} onChange={event=>setDraft(sourceCheckDependencies({...draft,[key]:event.target.checked}))}/>{label}</label>)}</div>
    <p className="subtle">域名检查源站的 HTTP 连通性。发现未配置或已停用时跳过；没有实际检查项目会报告失败。</p>
    <label className="check-line"><input type="checkbox" aria-label="写入校验错误注释" checked={draft.writeSourceComment} disabled={busy} onChange={event=>setDraft({...draft,writeSourceComment:event.target.checked})}/>写入校验错误注释</label>
    <p className="subtle">失败时添加对应阶段的分组，可选写入错误注释。重试会更新本应用生成的标记；保留原有分组和注释，停止不写入未完成结果。</p>
    {error&&<p role="alert" className="warning">{error}</p>}<div className="source-check-actions"><button className="text-button" onClick={cancel}>取消</button><button className="outlined" disabled={busy} onClick={()=>void save()}>保存设置</button></div>
  </div>;
}
