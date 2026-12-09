import {HTTP_TTS_KEY,type HttpTtsRule} from '../src/http-tts-rules';
import {defaultSpeechSettings,speechChunks,speechCommand,type SpeechEngine} from '../src/read-aloud';
import {httpTtsSessionKey} from '../src/http-tts-session';
import {runHttpTtsLogin} from '../src/http-tts-login';
import {createBackupArchive,readBackupArchive,defaultContent} from '../src/backup-archive';
import * as storage from '../src/storage';

export function requestSpeechRule(base:string,mode='normal'):HttpTtsRule{
  const rewrite=(mode==='cancel'?'java.ajax('+JSON.stringify(base+'/request-slow')+');':'')+'source.put("rewrite",result);result.replace("/request-seed/chain","/request-audio")+"&rewrite=yes"';
  const options='{method:"POST",charset:"UTF-8",headers:{"X-Request-Speed":String(speakSpeed),"X-Request-Chain":"shared"},body:'+
    (mode==='form'?'"text="+encodeURIComponent(speakText)+"&speed="+speakSpeed':'{text:speakText,speed:speakSpeed}')+',js:'+JSON.stringify(rewrite)+'}';
  return {id:127,name:'公开混合请求朗读',lastUpdateTime:1,contentType:'audio/wav',
    jsLib:'function requestOptions(){return '+options+'}',
    url:base+'/request-seed<js>result+"/chain"</js>@result<js>source.put("chain",speakText);result+"?mode='+mode+'&text="+encodeURIComponent(speakText)+","+JSON.stringify(requestOptions())</js>@result',
    loginUi:'[{"name":"user"}]',loginUrl:'function login(){source.putLoginHeader({Authorization:"Bearer public-request"})}',
    loginCheckJs:'if(result.code()===401)throw Error("登录已失效，请重新登录后播放");if(result.code()!==200)throw Error("请求状态 "+result.code());if(result.header("X-Public")!=="request")throw Error("请求未校验");result'};
}
async function seed(mode='normal'){
  await speechCommand('stop');const rule=requestSpeechRule(location.origin,mode);
  await storage.put('settings',HTTP_TTS_KEY,[rule]);await storage.clearSourceState(httpTtsSessionKey(rule));
  await storage.put('settings','speechSettings',{...defaultSpeechSettings,engine:'http:127'});
  const engines=await speechCommand<SpeechEngine[]>('engines');await speechCommand('settings',{settings:await storage.preference('speechSettings',defaultSpeechSettings)});
  return {unavailable:engines.find(row=>row.id==='http:127')?.unavailable};
}
async function start(){return speechCommand('start',{bookId:'public-request',bookName:'公开混合请求朗读',chunks:speechChunks('请求甲&乙。\n请求第二段。',0,'公开章'),settings:await storage.preference('speechSettings',defaultSpeechSettings)});}
async function restore(){
  await speechCommand('stop');const before=await storage.backupData(),zip=await createBackupArchive({...defaultContent,sourceState:true,cookies:true},'public-request-backup');
  await storage.put('settings',HTTP_TTS_KEY,[]);await storage.restoreData(await readBackupArchive(zip,'public-request-backup'));
  const after=await storage.backupData();if(JSON.stringify({...before,created:''})!==JSON.stringify({...after,created:''}))throw Error('Request chain restore mismatch');return {restored:true,bytes:zip.length};
}
Object.assign(window,{seedRequestSpeech:seed,startRequestSpeech:start,restoreRequestSpeech:restore,loginRequestSpeech:()=>runHttpTtsLogin(127,{user:'reader'}),requestSpeechState:async()=>{
  const rules=await storage.preference<HttpTtsRule[]>(HTTP_TTS_KEY,[]);return storage.sourceState(httpTtsSessionKey(rules[0]));
}});
