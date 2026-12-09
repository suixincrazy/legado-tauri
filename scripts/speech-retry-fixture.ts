import {HTTP_TTS_KEY,type HttpTtsRule} from '../src/http-tts-rules';
import {defaultSpeechSettings,speechChunks,speechCommand,type SpeechEngine} from '../src/read-aloud';
import {httpTtsSessionKey} from '../src/http-tts-session';
import {runHttpTtsLogin} from '../src/http-tts-login';
import {createBackupArchive,readBackupArchive,defaultContent} from '../src/backup-archive';
import * as storage from '../src/storage';

export function retrySpeechRule(base:string,mode='normal'):HttpTtsRule{
  const endpoint=base+'/auto-audio?mode='+mode;
  return {id:128,name:'公开有界重试朗读',lastUpdateTime:1,contentType:'audio/wav',concurrentRate:mode==='normal'?'6000':'0',
    url:'@js:java.ajax('+JSON.stringify(base+'/auto-prepare?mode='+mode)+');source.put("prepared",Number(source.get("prepared")||0)+1);'+JSON.stringify(endpoint)+'+","+JSON.stringify({method:"POST",retry:2,headers:{"X-Retry-Prepared":String(source.get("prepared"))},body:{text:speakText,speed:speakSpeed}})',
    loginUi:'[{"name":"user"}]',loginUrl:'function login(){source.putLoginHeader({Authorization:"Bearer public-retry"})}',
    loginCheckJs:'if(result.code()===401)throw Error("重试后登录失效");if(result.code()!==200)throw Error("重试耗尽 "+result.code());if(result.header("X-Public")!=="retry")throw Error("无效响应");source.put("checked",Number(source.get("checked")||0)+1);result'};
}
let seededKey='';
async function seed(mode='normal'){
  await speechCommand('stop');const rule=retrySpeechRule(location.origin,mode);seededKey=httpTtsSessionKey(rule);
  await storage.put('settings',HTTP_TTS_KEY,[rule]);await storage.clearSourceState(httpTtsSessionKey(rule));
  await storage.put('settings','speechSettings',{...defaultSpeechSettings,engine:'http:128'});
  const engines=await speechCommand<SpeechEngine[]>('engines');await speechCommand('settings',{settings:await storage.preference('speechSettings',defaultSpeechSettings)});
  return {unavailable:engines.find(row=>row.id==='http:128')?.unavailable};
}
async function restore(){
  await speechCommand('stop');const before=await storage.backupData(),zip=await createBackupArchive({...defaultContent,sourceState:true,cookies:true},'public-retry-backup');
  await storage.put('settings',HTTP_TTS_KEY,[]);await storage.restoreData(await readBackupArchive(zip,'public-retry-backup'));
  const after=await storage.backupData();if(JSON.stringify({...before,created:''})!==JSON.stringify({...after,created:''}))throw Error('Retry restore mismatch');return {restored:true,bytes:zip.length};
}
Object.assign(window,{
  seedRetrySpeech:seed,restoreRetrySpeech:restore,
  startRetrySpeech:()=>speechCommand('start',{bookId:'public-retry',bookName:'公开有界重试朗读',chunks:speechChunks('重试甲&乙。',0,'公开章'),settings:{...defaultSpeechSettings,engine:'http:128'}}),
  loginRetrySpeech:()=>runHttpTtsLogin(128,{user:'reader'}),
  invalidateRetrySpeech:async()=>{const rows=await storage.preference<HttpTtsRule[]>(HTTP_TTS_KEY,[]);await storage.put('settings',HTTP_TTS_KEY,rows.map(row=>({...row,lastUpdateTime:row.lastUpdateTime+1})));window.dispatchEvent(new CustomEvent('legado-http-tts-change'));},
  retrySpeechState:async()=>{const rows=await storage.preference<HttpTtsRule[]>(HTTP_TTS_KEY,[]);return storage.sourceState(seededKey||httpTtsSessionKey(rows[0]));}
});
