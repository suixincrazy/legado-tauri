import React from 'react';
import {createRoot} from 'react-dom/client';
import {ReadAloudPanel,useReadAloud} from '../src/ReadAloud';
import {HttpTtsLogin} from '../src/HttpTtsLogin';
import {defaultSpeechSettings,speechChunks,speechCommand} from '../src/read-aloud';
import {httpSpeechRequest} from '../src/http-read-aloud';
import {createHttpTtsSession,savedHttpTtsRule} from '../src/http-tts-session';
import {loadHttpTtsLogin,runHttpTtsLogin,clearHttpTtsLogin} from '../src/http-tts-login';
import {HTTP_TTS_KEY,parseHttpTtsRules} from '../src/http-tts-rules';
import {createBackupArchive,readBackupArchive,defaultContent} from '../src/backup-archive';
import * as storage from '../src/storage';
import {publicHttpTtsRule} from './http-tts-login-fixture';
import '../src/styles.css';
import '../src/legado.css';
import '../src/read-aloud.css';

const chunks=speechChunks('Public first paragraph.\nPublic second paragraph.',0,'Public chapter');
const prefs={...defaultSpeechSettings,engine:'http:122',httpSelections:{'http:122':{speaker:'public-female',emotion:'happy'}}};
let root:ReturnType<typeof createRoot>|undefined,base=location.origin;
const notify=(text:string)=>{(window as any).fixtureNotice=text;};
function Panel(){const controller=useReadAloud(notify);return <ReadAloudPanel controller={controller} bookId="public" start={()=>controller.start('public','Public HTTP login',chunks)} close={()=>{}} toc={()=>{}} menu={()=>{}} background={()=>{}} navigate={()=>{}} notify={notify}/>;}
function render(value:React.ReactNode){root??=createRoot(document.getElementById('root')!);root.render(value);}
async function seed(address=location.origin){
  base=address;await speechCommand('stop');
  const response=await fetch(base+'/catalog'),rules=parseHttpTtsRules(await response.text());
  await storage.put('settings',HTTP_TTS_KEY,rules);await clearHttpTtsLogin(122);await storage.put('settings','speechSettings',{...defaultSpeechSettings,engine:'http:122'});
}
async function prepared(){
  const rule=await savedHttpTtsRule(122),settings=await storage.preference('speechSettings',prefs),session=await createHttpTtsSession(rule);
  try{return session.audio(httpSpeechRequest(rule,chunks[0].text,settings.rate,settings.followSystem,settings.httpSelections?.['http:122']));}finally{session.close();}
}
async function backupRestore(){
  await speechCommand('stop');const regular=await readBackupArchive(await createBackupArchive()),before=await storage.backupData();
  if(JSON.stringify(regular).includes('Bearer public')||JSON.stringify(regular).includes('public-password'))throw Error('Credentials leaked to regular ZIP');
  const bytes=await createBackupArchive({...defaultContent,sourceState:true,cookies:true},'public-backup-password'),saved=await readBackupArchive(bytes,'public-backup-password');
  await clearHttpTtsLogin(122);await storage.put('settings','speechSettings',defaultSpeechSettings);await storage.restoreData(saved);
  const after=await storage.backupData();if(JSON.stringify({...before,created:''})!==JSON.stringify({...after,created:''}))throw Error('Own encrypted restore differs');
  return {encryptedBytes:bytes.length,defaultExcludesCredentials:true,restored:true};
}
Object.assign(window,{
  speechCommand,seedHttpLogin:seed,showHttpLoginPanel:()=>render(<Panel/>),
  showHttpLogin:async()=>render(<HttpTtsLogin rule={await savedHttpTtsRule(122)} close={()=>render(<Panel/>)}/>),
  httpLoginData:()=>storage.backupData(),httpLoginPrepared:prepared,httpLoginBackupRestore:backupRestore,
  httpLoginSettings:()=>storage.preference('speechSettings',prefs),
  httpLoginRule:()=>savedHttpTtsRule(122),
  changeHttpLoginRule:async(path:string)=>{const rule=await savedHttpTtsRule(122);await storage.put('settings',HTTP_TTS_KEY,[{...rule,loginUrl:rule.loginUrl!.replace('/login',path)}]);},
  httpLoginNativeFlow:async(address:string)=>{
    await seed(address);await loadHttpTtsLogin(122);await runHttpTtsLogin(122,{user:'reader',password:'public-password'});await storage.put('settings','speechSettings',prefs);
    const request=await prepared(),backup=await backupRestore();return {request,chunks,settings:prefs,backup};
  },
  httpLoginFixture:()=>publicHttpTtsRule(base),
});
(window as any).webkit?.messageHandlers?.httpLogin?.postMessage({ready:'http-login'});
