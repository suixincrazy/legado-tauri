import {useEffect,useRef,useState} from 'react';
import {sourceCheckDependencies,sourceCheckOptionLabels,validateSourceCheckOptions,type SourceCheckOptions} from './source-check-options';
import {saveSourceCheckOptions} from './storage';

export function SourceCheckConfig({options,close,saved}:{options:SourceCheckOptions;close:()=>void;saved:(options:SourceCheckOptions,changed:boolean)=>void}){
  const [draft,setDraft]=useState(options),[timeout,setTimeoutValue]=useState(String(options.timeoutSeconds)),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const active=useRef(true),controller=useRef<AbortController|null>(null);
  useEffect(()=>{active.current=true;return()=>{active.current=false;controller.current?.abort();};},[]);
  const cancel=()=>{controller.current?.abort();close();};
  const save=async()=>{
    const next=new AbortController();controller.current=next;setError('');
    try{
      if(!/^\d+$/.test(timeout))throw Error('校验超时必须是 1–300 秒的整数');
      const value=validateSourceCheckOptions({...draft,timeoutSeconds:Number(timeout)});setBusy(true);
      const changed=await saveSourceCheckOptions(value,next.signal);if(active.current&&!next.signal.aborted)saved(value,changed);
    }catch(error){if(active.current&&!next.signal.aborted)setError(error instanceof Error?error.message:String(error));}
    finally{if(active.current&&!next.signal.aborted)setBusy(false);}
  };
  return <div className="source-tool-dialog source-check source-check-config" role="dialog" aria-label="校验设置" onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();cancel();}}}>
    <h3>校验设置</h3><label className="source-check-timeout">每个书源超时（秒）<input aria-label="校验超时秒数" inputMode="numeric" value={timeout} disabled={busy} onChange={event=>setTimeoutValue(event.target.value)}/></label>
    <p className="subtle">1–300 秒。单次请求和脚本运行仍受各自时限保护。</p>
    <div className="source-check-options">{sourceCheckOptionLabels.map(([key,label])=><label className="check-line" key={key}><input type="checkbox" aria-label={'校验'+label} checked={draft[key]} disabled={busy||(key==='info'&&!draft.search&&!draft.discovery)||(key==='toc'&&!draft.info)||(key==='content'&&!draft.toc)} onChange={event=>setDraft(sourceCheckDependencies({...draft,[key]:event.target.checked}))}/>{label}</label>)}</div>
    <p className="subtle">域名检查源站的 HTTP 连通性。发现未配置或已停用时跳过；没有实际检查项目会报告失败。</p>
    {error&&<p role="alert" className="warning">{error}</p>}<div className="source-check-actions"><button className="text-button" onClick={cancel}>取消</button><button className="outlined" disabled={busy} onClick={()=>void save()}>保存设置</button></div>
  </div>;
}
