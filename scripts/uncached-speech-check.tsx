import './speech-retry-fixture';
import React from 'react';
import './speech-timing-fixture';
import './speech-script-fixture';
import './speech-response-fixture';
import './speech-request-fixture';
import App from '../src/App';
import {checkStartRecentReading} from './start-recent-reading-check';
import {checkReaderUnderline} from './reader-underline-check';
import {checkTxtVolumeRule} from './txt-volume-check';
import {checkShelfOrientation,checkShelfListColumns,checkShelfGridSizing,checkShelfImmersive,checkShelfTitleLines,checkShelfCoverShadow,checkShelfTitleSmallFont,checkShelfTitleCenter,checkShelfListCoverWidth,checkShelfListCoverCenter,checkShelfListDivider,checkShelfCompactDetails,checkShelfMoreInfo,checkShelfGroupMenu,checkShelfSelectedGroup,checkShelfSearchAction,checkShelfUpdateTime,checkShelfUpdateBadge,checkShelfUpdateLimit,checkShelfWaitUpCount,checkShelfGroupBookCount,checkShelfListCardColors,checkShelfDrag} from './shelf-orientation-check';
import {checkFloatingBottomBar,checkMainNavigationTransition,checkBottomNavigationVisibility,checkMainPageSwipe,checkNavigationIconPacks,checkMainNavigationIcons,checkMainNavigationLabels,checkMainNavigationOrder} from './main-navigation-order-check';
import {createRoot} from 'react-dom/client';
import * as storage from '../src/storage';
import {newBook,type Book,type Source} from '../src/model';
import {newReplaceRule} from '../src/replacement-engine';
import {speechBookQueue} from '../src/speech-book';
import {speechCommand,defaultSpeechSettings} from '../src/read-aloud';
import {ReadAloudPanel,useReadAloud} from '../src/ReadAloud';
import {createBackupArchive,readBackupArchive,defaultContent} from '../src/backup-archive';
import '../src/styles.css';
import '../src/legado.css';
const prefs={...defaultSpeechSettings,engine:'http:123'},id='public-uncached-speech';
let base=location.origin,root:ReturnType<typeof createRoot>|undefined;
const notify=(text:string)=>{document.documentElement.dataset.notice=text;};
async function start(){const book=(await storage.get<Book>('books',id))!,chapter=book.chapters[book.chapter],queue=await speechBookQueue(book,chapter.title+'\n'+(chapter.content||''),0);return speechCommand('start',{bookId:id,bookName:book.name,...queue,settings:prefs,timer:{minutes:5}});}
function Panel(){const controller=useReadAloud(notify);return <ReadAloudPanel controller={controller} bookId={id} start={start} close={()=>{}} toc={()=>{}} menu={()=>{}} background={()=>{}} navigate={()=>{}} notify={notify}/>;}
async function until(selector:string){
  const end=Date.now()+8000;
  while(!document.querySelector(selector)){
    if(Date.now()>end)throw Error('Missing reader element '+selector);
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  return document.querySelector<HTMLElement>(selector)!;
}
async function openPublicBook(){
  if(!root){
    root=createRoot(document.getElementById('root')!);root.render(<App/>);
    (await until('[data-book-id="'+id+'"] .book-open')).click();
  }
  await until('.chapter-body p span');
}
async function selectSpeechText(){
  await openPublicBook();
  const text=(await until('.chapter-body p span')).firstChild!,range=document.createRange(),selection=window.getSelection()!;
  const offset=text.textContent!.indexOf('正文');
  range.setStart(text,offset);range.setEnd(text,offset+2);
  selection.removeAllRanges();selection.addRange(range);
  await until('.reader-selection');
  return {selected:selection.toString()};
}
async function openReaderSearch(){
  await openPublicBook();
  (await until('[aria-label="正文搜索"]')).click();
  return until('.reader-search input[aria-label="正则表达式"]:enabled') as Promise<HTMLInputElement>;
}
async function checkReaderRegex(){
  await seed();
  const regex=await openReaderSearch(),input=await until('.reader-search input[type=search]');
  const type=(value:string)=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  };
  if(regex.checked)throw Error('Regex enabled by default');
  type('[');
  await until('.reader-search .legado-empty');
  regex.click();
  const invalid=(await until('.reader-search [role=alert]')).textContent;
  type('已有正.|净化成.。');
  await until('.reader-search-result mark');
  (await until('[aria-label="搜索时启用替换规则"]')).click();
  await until('.reader-search-result + .reader-search-result');
  const matches=[...document.querySelectorAll('.reader-search-result mark')].map(node=>node.textContent).join('|');
  (await until('.reader-search-result + .reader-search-result')).click();
  const hit=(await until('.chapter-body .reader-search-hit')).textContent;
  const remembered=(await openReaderSearch()).checked;
  return {invalid,matches,hit,remembered};
}
Object.assign(window,{selectSpeechText,checkReaderRegex,openReaderSearch,checkReaderUnderline,checkTxtVolumeRule,checkStartRecentReading,checkShelfOrientation,checkShelfListColumns,checkShelfGridSizing,checkShelfImmersive,checkShelfTitleLines,checkShelfCoverShadow,checkShelfTitleSmallFont,checkShelfTitleCenter,checkShelfListCoverWidth,checkShelfListCoverCenter,checkShelfListDivider,checkShelfCompactDetails,checkShelfMoreInfo,checkShelfGroupMenu,checkShelfSelectedGroup,checkShelfSearchAction,checkShelfUpdateTime,checkShelfUpdateBadge,checkShelfUpdateLimit,checkShelfWaitUpCount,checkShelfGroupBookCount,checkShelfListCardColors,checkShelfDrag,checkFloatingBottomBar,checkMainNavigationTransition,checkBottomNavigationVisibility,checkMainPageSwipe,checkNavigationIconPacks,checkMainNavigationIcons,checkMainNavigationLabels,checkMainNavigationOrder});
async function seed(path='/chapter',address=location.origin){
  base=address;await speechCommand('stop');
  const source:Source={bookSourceUrl:base+'/source',bookSourceName:'公开连续朗读书源',mainJs:"function getContent(chapter){cache.put('chapter','temporary');return java.ajax(chapter.url);}"};
  const book={...newBook('公开连续朗读','online',[{title:'缓存章',content:'已有正文。'},{title:'分卷',isVolume:true},{title:'下一章',url:base+path},{title:'末章',content:'末章\n我來到\n窗前。'}]),id,url:base+'/book',sourceUrl:source.bookSourceUrl,reSegment:true};
  await storage.put('sources',source.bookSourceUrl,source);await storage.remove('sourceState',source.bookSourceUrl);await storage.saveSourceState(source.bookSourceUrl,{'source:loginHeader':{value:'{"Authorization":"Bearer public-source"}'}});
  await storage.saveBook(book);await storage.put('settings','reader',{chineseConversion:'simple',replaceEnableDefault:true});
  await storage.put('settings','replaceRules',[{...newReplaceRule(),id:123,pattern:'我来到窗前',replacement:'净化成功',isRegex:false}]);
  await storage.put('settings','httpTtsRules',[{id:123,name:'公开连续语音',url:base+'/audio?text={{speakText}}',header:'{"X-Public-Audio":"voice"}',lastUpdateTime:1}]);
  await storage.put('settings','speechSettings',prefs);
}
async function backupRestore(){
  await speechCommand('stop');const before=await storage.backupData(),plain=await readBackupArchive(await createBackupArchive());
  if(JSON.stringify(plain).includes('public-source'))throw Error('Default ZIP contains source login');
  const bytes=await createBackupArchive({...defaultContent,sourceState:true,cookies:true},'public-speech-password'),saved=await readBackupArchive(bytes,'public-speech-password');
  await storage.remove('books',id);await storage.remove('sourceState',base+'/source');await storage.restoreData(saved);
  const after=await storage.backupData();if(JSON.stringify({...before,created:''})!==JSON.stringify({...after,created:''}))throw Error('Own chapter restore differs');return {bytes:bytes.length,defaultExcluded:true};
}
Object.assign(window,{speechCommand,seedUncachedSpeech:seed,startUncachedSpeech:start,showUncachedPanel:()=>{root??=createRoot(document.getElementById('root')!);root.render(<Panel/>);},showUncachedApp:()=>{root??=createRoot(document.getElementById('root')!);root.render(<App/>);},uncachedData:()=>storage.backupData(),uncachedRestore:backupRestore,
  changeUncachedSource:async()=>{const source=(await storage.get<Source>('sources',base+'/source'))!;await storage.put('sources',source.bookSourceUrl,{...source,bookSourceName:'Changed public source'});},
  uncachedReady:true,
});
