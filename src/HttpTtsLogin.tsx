import {useEffect,useRef,useState} from 'react';
import type {HttpTtsRule} from './http-tts-rules';
import type {LoginField} from './source-login';
import {Modal} from './ui';
import {loadHttpTtsLogin,runHttpTtsLogin,clearHttpTtsLogin} from './http-tts-login';
import {safeSourceError} from './source-management';

export function HttpTtsLogin({rule,close}:{rule:HttpTtsRule;close:()=>void}){
  const [fields,setFields]=useState<LoginField[]>([]),[values,setValues]=useState<Record<string,string>>({}),[dynamic,setDynamic]=useState(false);
  const [busy,setBusy]=useState(false),[ready,setReady]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState(''),[confirm,setConfirm]=useState(false);
  const current=useRef(0),controller=useRef<AbortController|null>(null),pressTime=useRef(0);
  useEffect(()=>{const id=++current.current;void loadHttpTtsLogin(rule.id).then(value=>{if(current.current===id){setFields(value.fields);setValues(value.values);setDynamic(value.dynamic);setReady(true);}},error=>{if(current.current===id)setError(safeSourceError(error));});return()=>{++current.current;controller.current?.abort();};},[rule.id]);
  function stop(){++current.current;controller.current?.abort();controller.current=null;setBusy(false);setStatus('已取消登录');}
  async function run(action?:string,prepare=false,isLongClick=false,input=values){
    if(controller.current)return;const abort=new AbortController(),id=++current.current;controller.current=abort;setBusy(true);setError('');setStatus(prepare?'正在加载登录界面':'正在登录');
    try{
      const result=await runHttpTtsLogin(rule.id,input,{action,prepare,isLongClick,signal:abort.signal});if(id!==current.current)return;
      if(result.fields){setFields(result.fields);setValues(result.values);setStatus('登录界面已加载');}else setStatus('登录动作已完成，请回到朗读页选择引擎并播放');
    }catch(error){if(id===current.current){setError(safeSourceError(error));setStatus('登录失败');}}
    finally{if(id===current.current){controller.current=null;setBusy(false);}}
  }
  async function clear(){
    if(controller.current)return;const id=++current.current;setBusy(true);setError('');
    try{await clearHttpTtsLogin(rule.id);if(id===current.current){setValues({});setConfirm(false);setStatus('已清除此朗读规则登录状态');}}
    catch(error){if(id===current.current)setError(safeSourceError(error));}
    finally{if(id===current.current)setBusy(false);}
  }
  return <Modal title="HTTP 朗读登录" wide close={()=>{stop();close();}} bodyClassName="rss-source-login http-tts-login">
    <p><strong>{rule.name}</strong></p><p className="subtle">填写后主动登录。语音与情绪在朗读引擎中选择。取消丢弃本次应用会话；网页已提交的操作不会回退。登录状态默认不进入备份，需要时勾选登录状态或 Cookie 并设置加密密码。</p>
    {dynamic&&<button disabled={!ready||busy} onClick={()=>void run(undefined,true)}>加载登录界面</button>}
    <form onSubmit={event=>{event.preventDefault();void run();}}>
      {fields.map((field,index)=>{
        const label=field.viewName||field.name,options=field.chars||field.options||[],value=values[field.name]??'';
        const change=(value:string,perform=false)=>{const next={...values,[field.name]:value};setValues(next);if(perform&&field.action)void run(field.action,false,false,next);};
        if(field.type==='label')return <p key={index}>{label}</p>;
        if(field.type==='button')return <button type="button" key={index} disabled={busy} onPointerDown={()=>{pressTime.current=Date.now();}} onContextMenu={event=>event.preventDefault()} onClick={event=>void run(field.action,false,event.detail>0&&Date.now()-pressTime.current>=666)}>{label}</button>;
        if(field.type==='select')return <label key={index} className="field">{label}<select aria-label={label} disabled={busy} value={value} onChange={event=>change(event.target.value,true)}>{options.map((option,i)=><option key={i}>{option}</option>)}</select></label>;
        if(field.type==='toggle')return <button type="button" key={index} disabled={busy} onClick={()=>change(options[(options.indexOf(value)+1)%Math.max(1,options.length)]||(value==='true'?'false':'true'),true)}>{label}: {value}</button>;
        return <label key={index} className="field">{label}<input aria-label={label} placeholder={field.hint} type={field.type==='password'?'password':'text'} autoComplete={field.type==='password'?'current-password':'off'} disabled={busy} value={value} onChange={event=>change(event.target.value)} onBlur={event=>{if(field.action&&!(event.relatedTarget instanceof HTMLButtonElement))void run(field.action);}}/></label>;
      })}
      <div className="favorite-controls"><button type="submit" className="primary" disabled={!ready||busy}>登录</button><button type="button" disabled={!busy} onClick={stop}>取消登录</button><button type="button" disabled={!ready||busy} onClick={()=>setConfirm(true)}>清除登录状态</button></div>
    </form>
    {confirm&&<div><p>清除此朗读规则保存的登录信息、请求头、变量和 Cookie？系统网页登录中同一网站的 Cookie 也会清除。</p><div className="favorite-controls"><button disabled={busy} onClick={()=>void clear()}>确认清除登录</button><button disabled={busy} onClick={()=>setConfirm(false)}>保留登录</button></div></div>}
    <p role="status">{status}</p>{error&&<p role="alert">{error}</p>}
  </Modal>;
}
