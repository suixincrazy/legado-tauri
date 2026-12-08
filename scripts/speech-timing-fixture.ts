import {createBackupArchive,readBackupArchive} from '../src/backup-archive';
import {HTTP_TTS_KEY,type HttpTtsRule} from '../src/http-tts-rules';
import {defaultSpeechSettings,speechChunks,speechCommand} from '../src/read-aloud';
import * as storage from '../src/storage';

const chunks=[...speechChunks('甲。\n乙。',0,'第一章'),...speechChunks('丙。\n丁。',1,'第二章')];
export async function seedSpeechTiming(path='/timing',concurrentRate='2/2500',pauseDuration=650,id=124){
  await speechCommand('stop');
  const rule:HttpTtsRule={id,name:'公开节奏朗读',url:location.origin+path+'?text={{speakText}}',concurrentRate,pauseDuration,lastUpdateTime:1};
  await storage.put('settings',HTTP_TTS_KEY,[rule]);await storage.put('settings','speechSettings',{...defaultSpeechSettings,engine:'http:'+id});
}
export async function startTimedSpeech(timer:{minutes?:number;chapters?:number}={minutes:2}){
  const settings=await storage.preference('speechSettings',defaultSpeechSettings);
  return speechCommand('start',{bookId:'public',bookName:'公开节奏朗读',settings,chunks,timer});
}
export async function timingRestore(){
  await speechCommand('stop');const before=await storage.backupData(),zip=await createBackupArchive();
  await storage.put('settings',HTTP_TTS_KEY,[]);await storage.put('settings','speechSettings',defaultSpeechSettings);
  await storage.restoreData(await readBackupArchive(zip));const after=await storage.backupData();
  if(JSON.stringify({...before,created:''})!==JSON.stringify({...after,created:''}))throw Error('Restored timing backup differs');
  return {bytes:zip.length,restored:true,rule:(await storage.preference<HttpTtsRule[]>(HTTP_TTS_KEY,[]))[0]};
}
Object.assign(window,{seedSpeechTiming,startTimedSpeech,timingRestore});
