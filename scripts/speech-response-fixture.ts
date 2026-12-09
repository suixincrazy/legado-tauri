import {HTTP_TTS_KEY,type HttpTtsRule} from '../src/http-tts-rules';
import {defaultSpeechSettings,speechChunks,speechCommand,type SpeechEngine} from '../src/read-aloud';
import {httpTtsSessionKey} from '../src/http-tts-session';
import {runHttpTtsLogin} from '../src/http-tts-login';
import {createBackupArchive,readBackupArchive,defaultContent} from '../src/backup-archive';
import * as storage from '../src/storage';

export function responseSpeechRule(base:string,mode='normal'):HttpTtsRule{
  return {id:126,name:'公开音频响应校验',lastUpdateTime:1,contentType:'audio/wav',url:base+'/response-audio?mode='+mode+'&text={{speakText}}',
    loginUi:'[{"name":"user"}]',loginUrl:'function login(){source.putLoginHeader({Authorization:"Bearer public-response"})}',
    loginCheckJs:'if(result.code()===401)throw Error("登录已失效，请重新登录后播放");if(result.code()!==200)throw Error("响应状态 "+result.code());'+
      (mode==='cancel'?'java.ajax('+JSON.stringify(base+'/response-slow')+');':'')+
      'if(result.header("X-Public")!=="response"||result.body().bytes().slice(0,4).join(",")!=="82,73,70,70")throw Error("音频校验失败");source.put("responseChecked",speakText);'+(mode==='reject'?'throw Error("公开拒绝响应");':'result')};
}
async function seed(mode='normal'){
  await speechCommand('stop');const rule=responseSpeechRule(location.origin,mode);
  await storage.put('settings',HTTP_TTS_KEY,[rule]);await storage.clearSourceState(httpTtsSessionKey(rule));
  await storage.put('settings','speechSettings',{...defaultSpeechSettings,engine:'http:126'});
  const engines=await speechCommand<SpeechEngine[]>('engines');await speechCommand('settings',{settings:await storage.preference('speechSettings',defaultSpeechSettings)});
  return {unavailable:engines.find(row=>row.id==='http:126')?.unavailable};
}
async function start(){return speechCommand('start',{bookId:'public-response',bookName:'公开音频响应校验',chunks:speechChunks('响应第一段。\n响应第二段。',0,'公开章'),settings:await storage.preference('speechSettings',defaultSpeechSettings)});}
async function restore(){
  await speechCommand('stop');const before=await storage.backupData(),zip=await createBackupArchive({...defaultContent,sourceState:true,cookies:true},'public-response-backup');
  await storage.put('settings',HTTP_TTS_KEY,[]);await storage.restoreData(await readBackupArchive(zip,'public-response-backup'));
  const after=await storage.backupData();if(JSON.stringify({...before,created:''})!==JSON.stringify({...after,created:''}))throw Error('Response check restore mismatch');return {restored:true,bytes:zip.length};
}
Object.assign(window,{seedResponseSpeech:seed,startResponseSpeech:start,restoreResponseSpeech:restore,loginResponseSpeech:()=>runHttpTtsLogin(126,{user:'reader'}),responseSpeechState:async()=>{
  const rules=await storage.preference<HttpTtsRule[]>(HTTP_TTS_KEY,[]);return storage.sourceState(httpTtsSessionKey(rules[0]));
}});
