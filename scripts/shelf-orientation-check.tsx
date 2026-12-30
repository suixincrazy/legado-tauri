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
const hasColumns=(selector:string,columns:number)=>{
  const node=element(selector);
  return node&&getComputedStyle(node).gridTemplateColumns.split(' ').length===columns;
};
const grid=(selector:string,columns:number)=>hasColumns(selector+'.grid',columns);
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
async function openLayout(){
  element('[aria-label="更多选项"]')!.click();
  await wait(()=>element('.overflow-menu'),'menu');
  Array.from(document.querySelectorAll<HTMLButtonElement>('.overflow-menu button')).find(b=>b.textContent==='书架布局')!.click();
  await wait(()=>heading(),'layout settings');
}
const listCount=(kind:'书架'|'文件夹')=>document.querySelector<HTMLSelectElement>(`[aria-label="${kind}列表列数"]`)!;
function setCount(kind:'书架'|'文件夹',count:number){
  const select=listCount(kind);
  const {width,height}=select.getBoundingClientRect();
  if(width<44||height<44)throw Error(`${kind} list count touch target: ${width}×${height}`);
  select.value=String(count);
  select.dispatchEvent(new Event('change',{bubbles:true}));
}

export async function checkShelfListColumns(step:'start'|'landscape'|'restore'|'finish'){
  const layout=(shelf:number,folders:number)=>hasColumns('.bookshelf.list',shelf)&&hasColumns('.shelf-folders:not(.grid)',folders);
  if(step==='start'){
    const groups=Array.from({length:5},(_,i)=>({id:'group'+i,name:'示例分组'+i,order:i,show:true,enableRefresh:true}));
    for(const group of groups){
      const book={...newBook('公开书籍'+group.order,'txt',[{title:'首章',content:'示例正文'}]),id:group.id,groups:[group.id],offset:.25};
      await storage.put('books',book.id,book);
    }
    await storage.put('settings','bookGroups',groups);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,layout:'list',shelfGroupStyle:'folder',shelfSort:'name'});
    mount();
    await wait(()=>layout(1,1),'single column default');
    await openLayout();
    if(listCount('书架').value!=='1'||listCount('文件夹'))throw Error('Expected inherited list count');
    setCount('书架',2);
    await wait(()=>layout(2,2),'shared two columns');
    element('[aria-label="横屏使用独立布局"]')!.click();
    await wait(()=>heading()==='竖屏布局','portrait list settings');
  }else if(step==='landscape'){
    await wait(()=>heading()==='横屏布局'&&layout(2,2),'copied landscape count');
    option('紧凑列表').click();
    await wait(()=>element('.bookshelf.compact'),'compact shelf');
    setCount('书架',3);
    await wait(()=>layout(3,3),'folders follow three columns');
    folderToggle().click();
    await wait(()=>listCount('文件夹')?.value==='3','copied folder count');
    setCount('文件夹',4);
    await wait(()=>layout(3,4),'independent compact folders');
    option('五列').click();
    await wait(()=>grid('.bookshelf',5)&&!listCount('书架'),'separate grid columns');
    option('紧凑列表').click();
    await wait(()=>layout(3,4)&&listCount('书架')?.value==='3','list count after grid');
  }else if(step==='restore'){
    await wait(()=>heading()==='竖屏布局'&&layout(2,2),'portrait list counts preserved');
    setCount('文件夹',1);
    await wait(()=>layout(2,1),'single column portrait folders');
    element('.bookshelf-config footer button')!.click();
    await wait(()=>!element('.bookshelf-config'),'close');
    root.unmount();
    const snapshot=await readBackupArchive(await createBackupArchive());
    await storage.put('settings','reader',{layout:'list',shelfListColumns:5,shelfLandscapeLayout:null,shelfFolderLayouts:null});
    await storage.restoreData(snapshot,['layout']);
    const kept=await storage.settings();
    if(kept.shelfListColumns!==5||kept.shelfLandscapeLayout||kept.shelfFolderLayouts)throw Error('Ignored layout was replaced');
    await storage.restoreData(snapshot);
    const restored=await storage.settings();
    if(restored.shelfListColumns!==2||restored.shelfLandscapeLayout?.listColumns!==3||restored.shelfLandscapeLayout.columns!==5||
        restored.shelfFolderLayouts?.portrait.listColumns!==1||restored.shelfFolderLayouts.landscape.listColumns!==4)throw Error('ZIP lost list columns');
    mount();await wait(()=>layout(2,1),'portrait after restore');
  }else{
    await wait(()=>layout(3,4),'landscape after restore');
    root.unmount();mount();
    await wait(()=>layout(3,4)&&element('.bookshelf.compact'),'compact lists after restart');
    const book=await storage.get<Book>('books','group0');
    if(book?.offset!==.25||book.groups?.[0]!=='group0')throw Error('Reading data changed');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfOrientation(step:'start'|'landscape'|'restore'|'finish'){
  if(step==='start'){
    const book={...newBook('公开书架','txt',[{title:'首章',content:'第一章'},{title:'续章',content:'第二章'}]),id:'sample',chapter:1,offset:.25,groups:['group']};
    await storage.put('books',book.id,book);
    await storage.put('settings','bookGroups',[{id:'group',name:'示例分组',order:0,show:true,enableRefresh:true}]);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,layout:'compact',shelfGroupStyle:'folder',shelfSort:'name'});
    mount();
    await wait(()=>element('.bookshelf.compact')&&element('.shelf-folders.compact'),'shared compact list');
    await openLayout();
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
