import './speech-retry-fixture';
import React from 'react';
import './speech-timing-fixture';
import './speech-script-fixture';
import './speech-response-fixture';
import './speech-request-fixture';
import {createRoot} from 'react-dom/client';
import {ReadAloudPanel,useReadAloud} from '../src/ReadAloud';
import App from '../src/App';
import {DEFAULT_SETTINGS,newBook} from '../src/model';
import {defaultSpeechSettings,speechChunks,speechCommand} from '../src/read-aloud';
import * as storage from '../src/storage';
import {HTTP_TTS_KEY} from '../src/http-tts-rules';
import {createBackupArchive,readBackupArchive} from '../src/backup-archive';
import '../src/legado.css';
import '../src/read-aloud.css';
import '../src/styles.css';

const settings={...defaultSpeechSettings,engine:'http:121'},chunks=speechChunks('Public first paragraph.\nPublic second paragraph.',0,'Public chapter');
const rule=(path='/audio')=>({id:121,name:'Public HTTP voice',url:location.origin+path+'?text={{speakText}}&speed={{speakSpeed}}',lastUpdateTime:1});
async function seed(path='/audio'){await speechCommand('stop');await storage.put('settings',HTTP_TTS_KEY,[rule(path)]);await storage.put('settings','speechSettings',settings);}
let root:ReturnType<typeof createRoot>|undefined;
const ignore=()=>{};
const audioEvents:{type:string;at:number}[]=[];
class ObservedAudio extends Audio {
  constructor(src?:string){super(src);for(const type of ['playing','ended'])this.addEventListener(type,()=>audioEvents.push({type,at:Date.now()}));}
}
Object.assign(window,{Audio:ObservedAudio,speechTimingAudioEvents:audioEvents});
function Panel(){const controller=useReadAloud(ignore);return <ReadAloudPanel controller={controller} bookId="public" start={()=>controller.start('public','Public book',chunks)} close={ignore} toc={ignore} menu={ignore} background={ignore} navigate={ignore} notify={ignore}/>;}
Object.assign(window,{
  speechCommand,seedSpeech:seed,
  startSpeech:()=>speechCommand('start',{bookId:'public',bookName:'Public book',chunks,settings}),
  showSpeechPanel:()=>{if(!root)root=createRoot(document.getElementById('root')!);root.render(<Panel/>);},
  showSpeechApp:async()=>{
    await seed();await storage.put('settings',HTTP_TTS_KEY,[rule(),{...rule('/retry'),id:122,name:'Public retry voice'}]);
    await storage.put('settings','speechSettings',defaultSpeechSettings);
    await storage.put('settings','reader',{...DEFAULT_SETTINGS,welcomeShowTime:0,readingRecordEnabled:false,twoPage:false});
    const book={...newBook('Public HTTP reader','txt',[{title:'Public chapter',content:'Public first paragraph.\nPublic second paragraph.'}],'Public author'),id:'public-reader'};
    await storage.put('books',book.id,book);
    if(!root)root=createRoot(document.getElementById('root')!);root.render(<App/>);
  },
  speechData:()=>storage.backupData(),
  changeSpeechRule:async()=>storage.put('settings',HTTP_TTS_KEY,[{...rule(),lastUpdateTime:2}]),
  restoreSpeech:async()=>{await speechCommand('stop');const before=await storage.backupData(),zip=await createBackupArchive();await storage.put('settings',HTTP_TTS_KEY,[]);await storage.put('settings','speechSettings',defaultSpeechSettings);await storage.restoreData(await readBackupArchive(zip));const after=await storage.backupData();if(JSON.stringify({...before,created:''})!==JSON.stringify({...after,created:''}))throw Error('HTTP speech backup restore differs');return {bytes:zip.length,restored:true};},
});
