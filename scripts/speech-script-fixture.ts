import {HTTP_TTS_KEY,type HttpTtsRule} from '../src/http-tts-rules';
import {defaultSpeechSettings,speechChunks,speechCommand,type SpeechEngine} from '../src/read-aloud';
import {httpTtsSessionKey} from '../src/http-tts-session';
import {createBackupArchive,readBackupArchive,defaultContent} from '../src/backup-archive';
import * as storage from '../src/storage';

const chunks=[...speechChunks('甲&乙。\n第二段。',0,'第一章'),...speechChunks('第三段。',1,'第二章')];
export function scriptSpeechRule(base:string,path='/script-token'):HttpTtsRule{
  return {id:125,name:'公开动态朗读',lastUpdateTime:1,contentType:'audio/wav',pauseDuration:750,concurrentRate:'2/4000',
    jsLib:JSON.stringify({public:base+'/script-library'}),
    url:'@js:var token=java.ajax('+JSON.stringify(base+path)+');source.put("speechToken",token);speechEndpoint('+JSON.stringify(base)+',speakText,token)+","+JSON.stringify({method:"POST",body:{speed:speakSpeed,voice:currentToneID,emotion:currentEmotionTag}})',
    speakersJson:'[{"name":"公开语音","toneID":"voice"}]',emotionsJson:'[{"name":"平静","tag":"calm"}]'};
}
async function seed(path='/script-token'){
  await speechCommand('stop');const rule=scriptSpeechRule(location.origin,path);
  await storage.put('settings',HTTP_TTS_KEY,[rule]);await storage.clearSourceState(httpTtsSessionKey(rule));
  await storage.put('settings','speechSettings',{...defaultSpeechSettings,engine:'http:125',httpSelections:{'http:125':{speaker:'voice',emotion:'calm'}}});
  await speechCommand('engines');await speechCommand('settings',{settings:await storage.preference('speechSettings',defaultSpeechSettings)});
  return {unavailable:(await speechCommand<SpeechEngine[]>('engines')).find(row=>row.id==='http:125')?.unavailable};
}
async function start(){return speechCommand('start',{bookId:'public-script',bookName:'公开动态朗读',chunks,settings:await storage.preference('speechSettings',defaultSpeechSettings),timer:{minutes:2}});}
async function restore(){
  await speechCommand('stop');const before=await storage.backupData(),archive=await createBackupArchive({...defaultContent,sourceState:true,cookies:true},'public-script-backup');
  await storage.put('settings',HTTP_TTS_KEY,[]);await storage.put('settings','speechSettings',defaultSpeechSettings);await storage.restoreData(await readBackupArchive(archive,'public-script-backup'));
  const after=await storage.backupData();if(JSON.stringify({...before,created:''})!==JSON.stringify({...after,created:''}))throw Error('Dynamic speech restore changed payload');return {restored:true,bytes:archive.length};
}
Object.assign(window,{seedScriptSpeech:seed,startScriptSpeech:start,restoreScriptSpeech:restore,scriptSpeechData:()=>storage.backupData()});
