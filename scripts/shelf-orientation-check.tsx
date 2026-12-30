import {createRoot,type Root} from 'react-dom/client';
import App from '../src/App';
import {newBook,type Book} from '../src/model';
import * as storage from '../src/storage';
import {createBackupArchive,defaultContent,readBackupArchive} from '../src/backup-archive';

let root:Root;
const element=(selector:string)=>document.querySelector<HTMLElement>(selector);
const wait=async(test:()=>unknown,description:string)=>{
  const end=Date.now()+6000;
  while(!test()){
    if(Date.now()>end)throw Error('Shelf orientation: '+description+' at '+innerWidth+'×'+innerHeight);
    await new Promise(resolve=>setTimeout(resolve,20));
  }
};
const option=(name:string)=>Array.from(document.querySelectorAll<HTMLInputElement>('[name="shelf-layout"]'))
  .find(input=>input.parentElement?.textContent===name)!;
const heading=()=>element('.shelf-config-columns legend')?.textContent;
const grid=(selector:string,columns:number)=>{
  const node=element(selector+'.grid');
  return node&&getComputedStyle(node).gridTemplateColumns.split(' ').length===columns;
};
const folderToggle=()=>document.querySelector<HTMLInputElement>('[aria-label="文件夹使用独立布局"]')!;
const folderChoice=()=>document.querySelector<HTMLSelectElement>('.shelf-folder-orientation-choice')!;
const checkFolderChoice=(expected:string)=>{
  const select=folderChoice();
  if(select.value!==expected)throw Error(`Folder layout: expected ${expected}, got ${select.value}`);
  const {width,height}=select.getBoundingClientRect();
  if(width<44||height<44)throw Error(`Folder layout touch target: ${width}×${height} at ${innerWidth}×${innerHeight}`);
};
const chooseFolder=(value:string)=>{
  const input=folderChoice();
  input.value=value;
  input.dispatchEvent(new Event('change',{bubbles:true}));
};
const landscapeIndependent=()=>grid('.bookshelf',5)&&grid('.shelf-folders',6);
function mount(){
  root=createRoot(element('#root')!);
  root.render(<App/>);
}

export async function checkShelfOrientation(step:'start'|'landscape'|'restore'|'finish'){
  if(step==='start'){
    const book={...newBook('公开书架','txt',[{title:'首章',content:'第一章'},{title:'续章',content:'第二章'}]),id:'sample',chapter:1,offset:.25,groups:['group']};
    await storage.put('books',book.id,book);
    await storage.put('settings','bookGroups',[{id:'group',name:'示例分组',order:0,show:true,enableRefresh:true}]);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,layout:'compact',shelfGroupStyle:'folder',shelfSort:'name'});
    mount();
    await wait(()=>element('.bookshelf.compact')&&element('.shelf-folders.compact'),'shared compact list');
    element('[aria-label="更多选项"]')!.click();
    await wait(()=>element('.overflow-menu'),'menu');
    Array.from(document.querySelectorAll<HTMLButtonElement>('.overflow-menu button')).find(b=>b.textContent==='书架布局')!.click();
    await wait(()=>heading()==='横竖屏共用布局','shared default');
    const toggle=element('[aria-label="横屏使用独立布局"]')!;
    if(folderToggle().checked||folderChoice())throw Error('Folders should follow the shelf by default');
    if(toggle.parentElement!.offsetHeight<44||option('五列').parentElement!.offsetHeight<44||
       folderToggle().parentElement!.offsetHeight<44)throw Error('Shelf layout touch targets');
    toggle.click();await wait(()=>heading()==='竖屏布局','portrait');
  }else if(step==='landscape'){
    await wait(()=>heading()==='横屏布局','landscape settings');
    if(!option('紧凑列表').checked)throw Error('Landscape layout was not copied');
    option('五列').click();
    await wait(()=>grid('.bookshelf',5)&&grid('.shelf-folders',5),'landscape shelf and folders follow the same layout');
    folderToggle().click();
    await wait(()=>folderChoice()?.getAttribute('aria-label')==='横屏文件夹布局','independent landscape folder layout');
    checkFolderChoice('5');
    chooseFolder('6');await wait(landscapeIndependent,'independent landscape folders');
    const saved=await storage.settings();
    if(saved.layout!=='compact'||saved.shelfLandscapeLayout?.columns!==5||
       saved.shelfFolderLayouts?.portrait.layout!=='compact'||saved.shelfFolderLayouts.landscape.columns!==6)throw Error('Portrait overwritten');
  }else if(step==='restore'){
    await wait(()=>heading()==='竖屏布局'&&option('紧凑列表').checked&&element('.bookshelf.compact')&&
      folderChoice()?.getAttribute('aria-label')==='竖屏文件夹布局'&&element('.shelf-folders.compact'),'portrait selection retained');
    checkFolderChoice('1');
    chooseFolder('0');await wait(()=>element('.bookshelf.compact')&&element('.shelf-folders.list'),'independent portrait folders');
    element('.bookshelf-config footer button')!.click();
    await wait(()=>!element('.bookshelf-config'),'close');
    root.unmount();
    const saved=await readBackupArchive(await createBackupArchive());
    const withoutSettings=await readBackupArchive(await createBackupArchive({...defaultContent,settings:false}));
    const local={...(await storage.settings()),layout:'list',shelfLandscapeLayout:{layout:'grid',columns:2},
      shelfFolderLayouts:{portrait:{layout:'grid',columns:2},landscape:{layout:'grid',columns:3}}};
    await storage.put('settings','reader',local);
    for(const [snapshot,ignore] of [[withoutSettings,[]],[saved,['layout']]] as const){
      await storage.restoreData(snapshot,[...ignore]);
      const kept=await storage.settings();
      if(kept.layout!=='list'||kept.shelfLandscapeLayout?.columns!==2||kept.shelfFolderLayouts?.portrait.columns!==2||
         kept.shelfFolderLayouts.landscape.columns!==3)throw Error('Local shelf and folder layouts not preserved');
    }
    for(const invalid of [{layout:'unknown',columns:4},{layout:'grid',columns:7},{layout:'grid',columns:2.5},false]){
      let rejected=false;
      try{await storage.restoreData({...saved,books:saved.books.map((book:Book)=>({...book,name:'不得写入'})),
        settings:{...saved.settings,shelfLandscapeLayout:invalid}});}
      catch(e){if(!String(e).includes('横屏书架布局损坏'))throw e;rejected=true;}
      if(!rejected||(await storage.settings()).shelfLandscapeLayout?.columns!==2||
         (await storage.get<Book>('books','sample'))?.name!=='公开书架')throw Error('Invalid layout changed current data');
    }
    for(const invalid of [false,{portrait:{layout:'list',columns:2}},
      {portrait:{layout:'list',columns:2},landscape:{layout:'grid',columns:7}}]){
      let rejected=false;
      try{await storage.restoreData({...saved,books:saved.books.map((book:Book)=>({...book,name:'不得写入'})),
        settings:{...saved.settings,shelfFolderLayouts:invalid}});}
      catch(e){if(!String(e).includes('文件夹布局损坏'))throw e;rejected=true;}
      if(!rejected||(await storage.settings()).shelfFolderLayouts?.landscape.columns!==3||
         (await storage.get<Book>('books','sample'))?.name!=='公开书架')throw Error('Invalid folder layout changed current data');
    }
    const beforeFolderLayout={...saved.settings};delete beforeFolderLayout.shelfFolderLayouts;
    await storage.restoreData({...saved,settings:beforeFolderLayout});
    const following=await storage.settings();
    if(following.shelfFolderLayouts!==null||following.shelfLandscapeLayout?.columns!==5)throw Error('Missing folder layouts should follow the current orientation');
    const previous={...beforeFolderLayout};delete previous.shelfLandscapeLayout;
    await storage.restoreData({...saved,settings:previous});
    const shared=await storage.settings();
    if(shared.layout!=='compact'||shared.shelfLandscapeLayout!==null||shared.shelfFolderLayouts!==null)throw Error('Missing landscape layout should use the shared setting');
    await storage.remove('books','sample');await storage.restoreData(saved);
    const data=await storage.backupData(),book=data.books.find(b=>b.id==='sample');
    if(data.settings.layout!=='compact'||data.settings.shelfLandscapeLayout?.columns!==5||
       data.settings.shelfFolderLayouts?.portrait.layout!=='list'||data.settings.shelfFolderLayouts.landscape.columns!==6||
       data.settings.shelfSort!=='name'||book?.groups?.[0]!=='group'||book.chapter!==1||book.offset!==.25)throw Error('Restore changed shelf or progress');
    mount();
    await wait(()=>element('.bookshelf.compact')&&element('.shelf-folders.list'),'portrait after restore');
  }else{
    await wait(landscapeIndependent,'landscape after restore');
    root.unmount();
    mount();
    await wait(()=>landscapeIndependent()&&element('[data-book-id="sample"]'),'landscape after restart');
    root.unmount();
  }
  return {passed:true};
}
