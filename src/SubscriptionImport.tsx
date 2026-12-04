import {useEffect,useRef,useState} from 'react';
import type {Feed,Source,ThemeConfig} from './model';
import type {ReplaceRule} from './replacement-engine';
import type {DictRule} from './dictionary';
import {defaultTxtRules,type TxtTocRule} from './txt-rules-engine';
import {defaultThemes,themeImportChanged} from './theme-model';
import * as storage from './storage';
import {parseRuleSubscriptionImport,readSubscriptionText,rssFeed,rssSourceSupport,ruleSubscriptionImportName,type RuleSubscriptionImport} from './rule-subscription-import';
import {subscriptionKey,subscriptionTypeName,type SourceSubscription} from './source-subscriptions';
import {safeSourceError} from './source-management';
import {Modal} from './ui';
import './subscription-import.css';

export function SubscriptionImport({entry,close,imported}:{entry:SourceSubscription;close:()=>void;imported:(entries:SourceSubscription[])=>Promise<void>}) {
  const [incoming,setIncoming]=useState<RuleSubscriptionImport|null>(null),[selected,setSelected]=useState(new Set<string>()),[existing,setExisting]=useState(new Set<string>()),[error,setError]=useState(''),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[preserve,setPreserve]=useState(true);
  const [attempt,setAttempt]=useState(0),[overwrite,setOverwrite]=useState(true),[stopped,setStopped]=useState(false);
  const request=useRef<AbortController|null>(null),submitting=useRef(false);
  useEffect(()=>{
    let active=true;const controller=new AbortController();request.current=controller;
    setIncoming(null);setSelected(new Set());setExisting(new Set());setError('');setLoading(true);setStopped(false);
    void (async()=>{
      try{
        const data=parseRuleSubscriptionImport(await readSubscriptionText(entry,controller.signal),entry.type??0);
        const old=new Map<string,Source|Feed|ReplaceRule|DictRule|ThemeConfig|TxtTocRule>(data.type===0?(await storage.all<Source>('sources')).map(row=>[row.bookSourceUrl,row]):data.type===1?(await storage.all<Feed>('feeds')).map(row=>[row.id,row]):data.type==='theme'?(await storage.preference<ThemeConfig[]>('themeConfigs',defaultThemes)).map(row=>[row.themeName,row] as const).reverse():data.type==='dictionary'?(await storage.preference<DictRule[]>('dictRules',[])).map(row=>[row.name,row]):data.type==='txt'?(await storage.preference<TxtTocRule[]>('txtTocRules',defaultTxtRules)).map(row=>[String(row.id),row]):(await storage.preference<ReplaceRule[]>('replaceRules',[])).map(row=>[String(row.id),row]));
        const selection=data.type===0?data.items.map(row=>row.bookSourceUrl):data.type===1?data.items.filter(row=>!old.has(row.sourceUrl)||Number((old.get(row.sourceUrl) as Feed).legacy?.lastUpdateTime??0)<(row.lastUpdateTime??0)).map(row=>row.sourceUrl):data.type==='theme'?data.items.filter(row=>themeImportChanged(old.get(row.themeName) as ThemeConfig|undefined,row)).map(row=>row.themeName):data.type==='dictionary'?data.items.filter(row=>!old.has(row.name)).map(row=>row.name):data.items.filter(row=>!old.has(String(row.id))).map(row=>String(row.id));
        if(active&&!controller.signal.aborted){setIncoming(data);setSelected(new Set(selection));setExisting(new Set(old.keys()));}
      }catch(e){if(active&&!controller.signal.aborted)setError(safeSourceError(e));}finally{if(active&&!controller.signal.aborted)setLoading(false);}
    })();
    return()=>{active=false;controller.abort();};
  },[entry,attempt]);
  const rows=incoming?.type===0?incoming.items.map(row=>({key:row.bookSourceUrl,name:row.bookSourceName,detail:row.bookSourceUrl,support:''})):incoming?.type===1?incoming.items.map(row=>({key:row.sourceUrl,name:row.sourceName||row.sourceUrl,detail:row.sourceUrl,support:rssSourceSupport(rssFeed(row))})):incoming?.type==='theme'?incoming.items.map(row=>({key:row.themeName,name:row.themeName,detail:(row.isNightTheme?'夜间':'白天')+' · '+row.primaryColor+' / '+row.accentColor,support:''})):incoming?.type==='dictionary'?incoming.items.map(row=>({key:row.name,name:row.name,detail:row.urlRule,support:''})):incoming?.type==='txt'?incoming.items.map(row=>({key:String(row.id),name:row.name,detail:row.rule,support:row.volumeRule?'分卷正则已保存，暂不参与目录解析':''})):incoming?.items.map(row=>({key:String(row.id),name:row.name,detail:row.pattern,support:''}))||[];
  return <Modal title={incoming?`导入${ruleSubscriptionImportName(incoming)}`:entry.type===3?'自动识别规则':`导入${subscriptionTypeName(entry)}`} page={false} centered close={()=>{if(!submitting.current)close();}}><div className="subscription-import">
    {loading&&<div className="source-progress"><span role="status">正在获取规则</span><button aria-label="停止获取规则" onClick={()=>{request.current?.abort();setLoading(false);setStopped(true);}}>停止</button></div>}{stopped&&<p role="status">规则获取已停止</p>}{error&&<p className="warning" role="alert">{error}</p>}{!loading&&!incoming&&<button className="outlined" onClick={()=>setAttempt(value=>value+1)}>重新获取</button>}{incoming&&<>{entry.type===3&&<p role="status">自动识别为{ruleSubscriptionImportName(incoming)}</p>}<p>共 {rows.length} 项，已有 {rows.filter(row=>existing.has(row.key)).length} 项。</p>{(incoming.type===0||incoming.type==='dictionary'||incoming.type==='theme'||incoming.type==='txt')&&<label className="check-line"><input type="checkbox" disabled={saving} checked={overwrite} onChange={event=>setOverwrite(event.target.checked)}/>{incoming.type==='txt'?'覆盖相同 ID 的目录规则':incoming.type==='theme'?'覆盖同名主题':incoming.type==='dictionary'?'覆盖同名规则':'更新已有书源'}</label>}{incoming.type!==2&&incoming.type!=='theme'&&<label className="check-line"><input type="checkbox" disabled={saving} checked={preserve} onChange={event=>setPreserve(event.target.checked)}/>{incoming.type===1?'保留已有名称、分组、启用状态和排序':incoming.type==='dictionary'||incoming.type==='txt'?'保留已有启用状态和排序':'保留已有启用状态、分组和排序'}</label>}{incoming.type==='theme'&&<p>导入后保存在主题配置中，当前主题保持不变。</p>}<div className="source-actions"><button disabled={saving} onClick={()=>setSelected(new Set(rows.map(row=>row.key)))}>全选</button><button disabled={saving} onClick={()=>setSelected(new Set())}>全不选</button></div>
      {rows.map(row=><label className="source-import-item" key={row.key}><input type="checkbox" aria-label={`选择 ${row.name}`} disabled={saving} checked={selected.has(row.key)} onChange={()=>setSelected(current=>{const next=new Set(current);next.has(row.key)?next.delete(row.key):next.add(row.key);return next;})}/><span><strong>{row.name}</strong><small>{existing.has(row.key)?'已有':'新增'} · {row.detail}</small>{row.support&&<small>{row.support}</small>}</span></label>)}
    </>}<div className="source-actions"><button className="text-button" disabled={saving} onClick={close}>取消导入</button><button className="text-button" disabled={saving||!incoming||!selected.size} onClick={async()=>{if(!incoming||submitting.current)return;submitting.current=true;setSaving(true);setError('');try{const entries=await storage.importSubscribedRules(incoming,selected,subscriptionKey(entry),preserve,entry,overwrite);await imported(entries);close();}catch(e){setError(safeSourceError(e));}finally{submitting.current=false;setSaving(false);}}}>导入选中 {selected.size} 项</button></div>
  </div></Modal>;
}
