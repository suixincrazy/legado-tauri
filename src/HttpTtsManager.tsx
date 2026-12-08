import {useEffect,useState} from 'react';
import * as storage from './storage';
import {HTTP_TTS_KEY,HTTP_TTS_NOTICE,type HttpTtsRule} from './http-tts-rules';
import {Modal} from './ui';
import {HttpTtsLogin} from './HttpTtsLogin';
import './http-tts-manager.css';

export function HttpTtsManager({close,notify}:{close:()=>void;notify:(text:string)=>void}){
  const [rules,setRules]=useState<HttpTtsRule[]>([]),[detail,setDetail]=useState<HttpTtsRule|null>(null),[removing,setRemoving]=useState<HttpTtsRule|null>(null),[busy,setBusy]=useState(false),[ready,setReady]=useState(false);
  const [login,setLogin]=useState<HttpTtsRule|null>(null);
  useEffect(()=>{void storage.preference<HttpTtsRule[]>(HTTP_TTS_KEY,[]).then(rows=>{setRules(rows);setReady(true);}).catch(error=>notify(String(error)));},[notify]);
  return <div className="http-tts-manager"><Modal title="HTTP朗读规则" close={close}><p>{HTTP_TTS_NOTICE}</p><p>通过书源管理的书源订阅，选择自动识别并确认导入。</p>{ready&&!rules.length&&<p>暂无 HTTP 朗读规则</p>}{rules.map(row=><div className="http-tts-row" key={row.id}><button className="setting-row" aria-label={`查看 ${row.name}`} onClick={()=>setDetail(row)}><span>{row.name}<small>{row.url}</small></span></button><button aria-label={`删除 ${row.name}`} onClick={()=>setRemoving(row)}>删除</button></div>)}</Modal>
    {detail&&<Modal title="HTTP朗读规则详情" page={false} centered close={()=>setDetail(null)}><p>{HTTP_TTS_NOTICE}</p>{!!(detail.loginUrl||detail.loginUi)&&<button onClick={()=>setLogin(detail)}>登录此规则</button>}<textarea readOnly aria-label="规则内容" value={JSON.stringify(detail,null,2)}/></Modal>}
    {login&&<HttpTtsLogin rule={login} close={()=>setLogin(null)}/>}
    {removing&&<Modal title="删除HTTP朗读规则" page={false} centered close={()=>{if(!busy)setRemoving(null);}}><p>删除“{removing.name}”？</p><div className="source-actions"><button disabled={busy} onClick={()=>setRemoving(null)}>取消</button><button disabled={busy} onClick={async()=>{if(busy)return;setBusy(true);try{setRules(await storage.removeHttpTtsRule(removing.id));setRemoving(null);}catch(error){notify(String(error));}finally{setBusy(false);}}}>确定</button></div></Modal>}
  </div>;
}
