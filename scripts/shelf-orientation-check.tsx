import {createRoot,type Root} from 'react-dom/client';
import App from '../src/App';
import {newBook,type Book,type Settings} from '../src/model';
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

export async function checkShelfDrag(step:'start'|'landscape'|'restore'|'finish'){
  const ids=()=>Array.from(document.querySelectorAll<HTMLElement>('.bookshelf .book'),n=>n.dataset.bookId!);
  const startOrder=Array.from({length:25},(_,i)=>'sample-'+i).filter(k=>k!=='sample-3');
  const savedOrder=[...startOrder];
  savedOrder.splice(8,0,savedOrder.splice(1,1)[0]);
  const group=async()=>{
    await wait(()=>element('[data-shelf-group="drag"]'),'drag group');
    element('[data-shelf-group="drag"]')!.click();
    await wait(()=>element('.bookshelf.manual')&&ids().length===24,'group manual sort');
  };
  const orderIs=(expected:string[])=>ids().join(',')===expected.join(',');
  const settled=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
  // WKWebView can pause animation frames during rotation. Count stalled frames, not time between them.
  const waitForScroll=async(main:HTMLElement,reached:(top:number)=>boolean,description:string)=>{
    let top=main.scrollTop,stalled=0;
    for(let frames=0;!reached(top);frames++){
      if(stalled>=8||frames>=180)throw Error(`Shelf drag: ${description} at ${innerWidth}×${innerHeight}, scrollTop=${top}, frames=${frames}, stalled=${stalled}`);
      await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
      stalled=main.scrollTop===top?stalled+1:0;
      top=main.scrollTop;
    }
  };
  const drag=(id:string)=>{
    const grip=element('[data-book-id="'+id+'"] .shelf-reorder')!;
    const box=grip.getBoundingClientRect();
    if(box.width<44||box.height<44)throw Error('Shelf drag target too small');
    // Scripted PointerEvents have no active system pointer to capture in WKWebView.
    grip.setPointerCapture=()=>{};
    const send=(type:string,clientX:number,clientY:number)=>grip.dispatchEvent(new PointerEvent(type,
      {bubbles:true,cancelable:true,clientX,clientY,isPrimary:true,pointerId:37,pointerType:'touch'}));
    if(send('pointerdown',box.left+22,box.top+22))throw Error('Shelf drag did not start: '+id);
    return send;
  };
  if(step==='start'){
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',
      layout:'list',shelfSort:'name',shelfFastScroller:true,shelfLandscapeLayout:{layout:'grid',columns:3,listColumns:1}});
    await storage.put('settings','bookGroups',[{id:'drag',name:'示例分组',order:0,show:true,enableRefresh:true,bookSort:3}]);
    for(let i=0;i<25;i++){
      const book={...newBook('样书 '+i,'txt',[{title:'正文',content:'示例'}]),id:'sample-'+i,order:i+1,
        groups:i===3?[]:['drag'],pinned:i===0,offset:.25,bookmarks:[{chapter:0,offset:.5,title:'示例',created:1}]};
      await storage.put('books',book.id,book);
    }
    mount();await group();await settled();
    if(!orderIs(startOrder))throw Error('Initial manual order');
    const main=element('main')!,area=main.getBoundingClientRect(),send=drag('sample-1');
    send('pointermove',140,area.bottom-12);
    await waitForScroll(main,top=>top>480,'drag down past first screen');
    send('pointermove',140,area.top+area.height/2);
    const paused=main.scrollTop;
    await settled();
    if(main.scrollTop!==paused||!orderIs(startOrder))throw Error('Drag moved books before release');
    const goal=element('[data-book-id="'+savedOrder[7]+'"]')!.getBoundingClientRect();
    const y=Math.min(area.bottom-10,goal.top+goal.height/2);
    if(y<area.top||y<goal.top||y>=goal.bottom)throw Error('Drag destination outside view');
    send('pointermove',140,y);
    if(element('[data-drop-target]')?.dataset.bookId!==savedOrder[7])throw Error('Drag destination');
    send('pointerup',140,y);
    await wait(()=>orderIs(savedOrder),'drop order');
    if(element('[data-drop-target],.reader,[role=dialog]'))throw Error('Drop opened a book or left a highlight');
  }else if(step==='landscape'){
    // A landscape media query can match while the scroller still has its portrait height.
    await wait(()=>innerWidth===844&&innerHeight===390&&grid('.bookshelf.manual',3)&&
      Math.abs(element('.app')!.getBoundingClientRect().height-innerHeight)<=1,'landscape manual grid and viewport');
    const main=element('main')!;
    main.scrollTop=0;
    await settled();
    const area=main.getBoundingClientRect();
    if(area.bottom>innerHeight+1||main.scrollTop!==0||!orderIs(savedOrder))throw Error('Unsettled landscape shelf');
    const send=drag('sample-2');
    send('pointermove',150,area.bottom-10);
    // A late rotation notification without a new size must not cancel this landscape drag.
    window.dispatchEvent(new Event('resize'));
    await waitForScroll(main,top=>top>130,'grid down');
    send('pointermove',150,area.top+10);
    await waitForScroll(main,top=>top===0,'grid up');
    if(element('[data-drop-target]'))throw Error('Pinned book accepted an unpinned drop');
    send('pointerup',150,area.top+10);
    const cancel=drag('sample-2');
    cancel('pointermove',150,area.bottom-10);
    await waitForScroll(main,top=>top>90,'scroll before cancellation');
    cancel('pointercancel',150,area.bottom-10);
    const at=main.scrollTop;
    await settled();
    if(!orderIs(savedOrder)||at!==main.scrollTop||element('[data-drop-target]'))throw Error('Cancelled reorder');
  }else if(step==='restore'){
    await wait(()=>element('.bookshelf.list'),'split width list');
    root.unmount();
    const snapshot=await readBackupArchive(await createBackupArchive());
    await storage.put('books','sample-1',{...await storage.get<Book>('books','sample-1'),order:2});
    await storage.restoreData(snapshot);
    mount();await group();
    if(!orderIs(savedOrder))throw Error('Restored manual order');
  }else{
    await wait(()=>grid('.bookshelf',3),'restored grid');
    root.unmount();mount();await group();
    const moved=await storage.get<Book>('books','sample-1'),outside=await storage.get<Book>('books','sample-3');
    if(!orderIs(savedOrder)||outside?.order!==4||moved?.offset!==.25||moved.groups?.[0]!=='drag'||
      moved.bookmarks[0]?.offset!==.5||!element('[data-book-id="sample-0"][data-pinned]'))throw Error('Shelf drag lost data');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfListCoverWidth(step:'start'|'landscape'|'restore'|'finish'){
  const follow=()=>document.querySelector<HTMLInputElement>('[aria-label="列表封面宽度跟随布局"]')!;
  const slider=()=>document.querySelector<HTMLInputElement>('input[aria-label="列表封面宽度"]')!;
  const width=(selector:string)=>element(selector)?.getBoundingClientRect().width??0;
  const covers=(book:number,folder=book)=>Math.abs(width('.bookshelf .shelf-cover>.cover')-book)<1&&
    Math.abs(width('.shelf-folders .group-cover')-folder)<1;
  if(step==='start'){
    const group={id:'sample-group',name:'示例分组',order:0,show:true,enableRefresh:true};
    const book={...newBook('公开的长书名示例','txt',[{title:'第一章',content:'正文'}]),id:'sample',
      groups:[group.id],offset:.25,bookmarks:[{chapter:0,offset:.5,title:'书签',created:1}]};
    await storage.put('books',book.id,book);
    await storage.put('settings','bookGroups',[group]);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',
      layout:'list',shelfListColumns:2,shelfGridCoverWidth:100});
    mount();
    await wait(()=>covers(66,60)&&hasColumns('.bookshelf',2),'default list cover widths');
    await openLayout();
    if(!follow().checked||slider())throw Error('List widths should follow layout');
    follow().click();
    await wait(()=>slider()?.value==='84'&&covers(84),'shared custom width');
    for(const control of [follow().parentElement!,slider()]){
      if(control.offsetWidth<44||control.offsetHeight<44)throw Error('List cover touch target');
    }
    const range=slider();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(range,'120');
    range.dispatchEvent(new Event('input',{bubbles:true}));
    await wait(()=>covers(120)&&hasColumns('.bookshelf',1),'large list covers reduce columns');
    element('[aria-label="横屏使用独立布局"]')!.click();
    await wait(()=>heading()==='竖屏布局','separate list settings');
  }else if(step==='landscape'){
    await wait(()=>heading()==='横屏布局'&&covers(120)&&hasColumns('.bookshelf',2),'landscape list columns');
    option('紧凑列表').click();await wait(()=>element('.bookshelf.compact')&&covers(120),'shared compact width');
    folderToggle().click();await wait(()=>folderChoice()?.value==='1','separate compact folders');
    chooseFolder('3');await wait(()=>covers(120,100)&&grid('.shelf-folders',3),'grid width unaffected');
    chooseFolder('0');await wait(()=>covers(120)&&element('.shelf-folders.list'),'independent list width');
  }else if(step==='restore'){
    await wait(()=>heading()==='竖屏布局'&&covers(120)&&hasColumns('.bookshelf',2),'split width list');
    element('.bookshelf-config footer button')!.click();await wait(()=>!element('.bookshelf-config'),'close');
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false}));
    await storage.put('settings','reader',{layout:'list',shelfListCoverWidth:40});
    await storage.restoreData(backup,['layout']);
    if((await storage.settings()).shelfListCoverWidth!==40)throw Error('Ignored list cover width changed');
    await storage.restoreData(backup);
    mount();await wait(()=>covers(120),'shared list cover width restored');
  }else{
    await wait(()=>element('.bookshelf.compact')&&element('.shelf-folders.list')&&covers(120),'landscape list widths after restore');
    root.unmount();mount();
    await wait(()=>covers(120),'custom width after restart');
    await openLayout();
    if(follow().checked||slider().value!=='120')throw Error('List slider lost its saved width');
    follow().click();await wait(()=>!slider()&&covers(48,60),'restore layout defaults');
    root.unmount();mount();await wait(()=>covers(48,60),'default list widths after restart');
    const book=await storage.get<Book>('books','sample'),prefs=await storage.settings();
    if(prefs.shelfListCoverWidth!==null||prefs.shelfGridCoverWidth!==100||book?.offset!==.25||
      book.groups?.[0]!=='sample-group'||book.bookmarks[0]?.offset!==.5)throw Error('List sizing changed reading data or grid width');
    root.unmount();
  }
  return {passed:true};
}

const sourceUrl=location.origin+'/public-shelf',updateGroup='[data-shelf-group=wait]';
async function seedShelfUpdate(prefs:Partial<Settings>){
  await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfSort:'name',shelfGroupStyle:'folder',
    shelfShowGroupBookCount:true,showShelfStatus:true,layout:'list',...prefs});
  await storage.put('settings','bookGroups',[{id:'wait',name:'示例分组',order:0,show:true,enableRefresh:true}]);
  await storage.put('sources',sourceUrl,{bookSourceUrl:sourceUrl,bookSourceName:'公开目录',enabled:true,
    ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'}});
  for(const id of ['A','B','C','D']){
    const book={...newBook('示例书'+id,'online',[{title:'旧章',url:sourceUrl+'/old',content:'正文'}]),id,
      url:sourceUrl+'/'+id,sourceUrl:id==='D'?sourceUrl+'-missing':sourceUrl,canUpdate:id!=='C',groups:['wait'],
      note:'笔记',offset:.25,bookmarks:[{chapter:0,offset:.5,title:'书签',created:1}]};
    await storage.put('books',id,book);
  }
}

async function runShelfUpdate(check:(requests:string[],pending:((html:string)=>void)[])=>Promise<void>){
  const original=window.fetch,requests:string[]=[],pending:((html:string)=>void)[]=[];
  window.fetch=(input,init)=>{
    const url=input instanceof Request?input.url:String(input);
    if(!url.startsWith(sourceUrl+'/'))return original(input,init);
    requests.push(url);
    return new Promise<Response>(resolve=>pending.push(html=>{
      const response=new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8'}});
      Object.defineProperty(response,'url',{value:url});
      resolve(response);
    }));
  };
  try{
    element('[aria-label="更多选项"]')!.click();
    await wait(()=>element('.overflow-menu'),'update menu');
    Array.from(document.querySelectorAll<HTMLButtonElement>('.overflow-menu button')).find(b=>b.textContent==='更新目录')!.click();
    await check(requests,pending);
  }finally{window.fetch=original;}
}

export async function checkShelfCompactDetails(step:'start'|'landscape'|'restore'|'finish'){
  const toggle=()=>document.querySelector<HTMLInputElement>('.bookshelf-config [aria-label="精简详情"]');
  const card=()=>element('.bookshelf [data-book-id="sample"]');
  const width=()=>card()?.querySelector<HTMLElement>('.shelf-cover>.cover')?.offsetWidth;
  const full=()=>card()?.textContent?.includes('初章')&&card()?.querySelector('.shelf-latest')?.textContent==='终章'&&
    card()?.querySelector('.shelf-tags')?.textContent?.includes('游记')&&card()?.querySelector('.shelf-intro')?.textContent==='书籍简介';
  const brief=()=>{
    const author=card()?.querySelector('.shelf-author')?.textContent?.replace(/\s/g,'');
    return author?.includes('作者甲')&&author.includes('2章未读')&&!card()?.textContent?.includes('初章')&&
      !card()?.querySelector('.shelf-intro,.shelf-tags,.shelf-latest');
  };
  const portrait=()=>element('.shelf-folders.compact')&&hasColumns('.bookshelf.list',1);
  const landscape=()=>grid('.shelf-folders',3)&&hasColumns('.bookshelf.list',2);
  if(step==='start'){
    const book={...newBook('青山纪行','txt',[{title:'初章',content:'正文'},{title:'次章',content:'山行'},
      {title:'终章',content:'归来'}],'作者甲'),id:'sample',intro:'书籍简介',userTags:'游记',groups:['trip'],offset:.25,
      note:'笔记',bookmarks:[{chapter:0,offset:.5,title:'书签',created:1}]};
    await storage.put('books',book.id,book);
    await storage.put('settings','bookGroups',[{id:'trip',name:'出行',order:0,show:true,enableRefresh:true}]);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',layout:'list',
      shelfShowIntro:true,shelfShowTags:true,shelfLandscapeLayout:{layout:'list',columns:3,listColumns:2},
      shelfFolderLayouts:{portrait:{layout:'compact',columns:2},landscape:{layout:'grid',columns:3}}});
    mount();await wait(()=>portrait()&&full()&&width()===66,'full list details with default cover');
    await openLayout();
    const label=toggle()!.parentElement!;
    if(toggle()!.checked||label.offsetWidth<44||label.offsetHeight<44)throw Error('Compact details switch default or size');
    label.click();await wait(()=>toggle()?.checked&&brief()&&width()===66,'compact details keep default cover');
    element('[aria-label="列表封面宽度跟随布局"]')!.click();
    await wait(()=>width()===84,'custom size on compact details');
    const slider=element('input[aria-label="列表封面宽度"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(slider,'96');
    slider.dispatchEvent(new Event('input',{bubbles:true}));
    await wait(()=>width()===96&&brief(),'resize cover without changing details');
  }else if(step==='landscape'){
    await wait(()=>heading()==='横屏布局'&&landscape()&&brief()&&width()===96,'landscape compact details');
    toggle()!.click();await wait(()=>full()&&width()===96,'restore list details without resizing');
    toggle()!.click();await wait(brief,'hide full details');
    option('紧凑列表').click();
    await wait(()=>element('.bookshelf.compact')&&!toggle()&&width()===96&&
      card()?.querySelector('.shelf-author')?.textContent?.includes('初章')&&
      card()?.querySelector('.shelf-latest')?.textContent==='终章','preserve compact list chapters');
    option('三列').click();await wait(()=>grid('.bookshelf',3)&&!toggle(),'hide detail switch for grids');
    option('列表').click();await wait(()=>landscape()&&toggle()?.checked&&brief()&&width()===96,'return to list');
  }else if(step==='restore'){
    await wait(()=>heading()==='竖屏布局'&&portrait()&&brief()&&width()===96,'split view details');
    element('.bookshelf-config footer button')!.click();await wait(()=>!heading(),'close compact details');
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive());
    await storage.remove('books','sample');
    await storage.put('settings','reader',{layout:'list',shelfCompactDetails:false,shelfListCoverWidth:40});
    await storage.restoreData(backup,['layout']);
    const local=await storage.settings();
    if(local.shelfCompactDetails||local.shelfListCoverWidth!==40||!(await storage.get('books','sample')))
      throw Error('Ignoring layout lost the local details, cover width or restored book');
    await storage.restoreData(backup);
    mount();await wait(()=>portrait()&&brief()&&width()===96,'restore compact details and cover width');
  }else{
    await wait(()=>landscape()&&brief()&&width()===96,'landscape after restoring compact details');
    root.unmount();mount();
    await wait(()=>landscape()&&brief()&&width()===96,'compact details after restart');
    const saved=await storage.get<Book>('books','sample'),prefs=await storage.settings();
    if(!prefs.shelfCompactDetails||prefs.layout!=='list'||prefs.shelfListCoverWidth!==96||
      saved?.groups?.[0]!=='trip'||saved.offset!==.25||saved.note!=='笔记'||saved.bookmarks[0]?.offset!==.5||
      saved.chapters[0]?.content!=='正文')throw Error('Lost compact details or reading data');
    await openLayout();toggle()!.click();
    await wait(()=>full()&&width()===96,'show original details after restart');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfMoreInfo(step:'start'|'landscape'|'restore'|'finish'){
  const toggle=()=>document.querySelector<HTMLInputElement>('.bookshelf-config [aria-label="显示更多信息"]');
  const brief=()=>element('.bookshelf-config [aria-label="精简详情"]')!;
  const card=()=>element('.bookshelf [data-book-id="sample"]');
  const basic=()=>card()?.querySelector('.shelf-author')?.textContent?.includes('作者甲')&&
    card()?.textContent?.includes('初章')&&card()?.querySelector('.shelf-unread')?.textContent==='2'&&
    card()?.querySelector('.shelf-progress')&&card()?.querySelector<HTMLElement>('.shelf-cover>.cover')?.offsetWidth===96;
  const full=()=>basic()&&card()?.querySelector('.shelf-latest')?.textContent==='终章'&&card()?.querySelector('time')&&
    card()?.querySelector('.shelf-tags')?.textContent?.includes('游记')&&card()?.querySelector('.book-open>.shelf-intro')?.textContent==='书籍简介';
  const extras=()=>card()?.querySelector('.shelf-latest,time,.shelf-tags,.shelf-intro');
  const hidden=(columns:number)=>hasColumns('.bookshelf.list',columns)&&basic()&&!extras();
  if(step==='start'){
    const book={...newBook('山行','online',[{title:'初章',content:'正文'},{title:'次章',content:'山行'},
      {title:'终章',content:'归来'}],'作者甲'),id:'sample',intro:'书籍简介',userTags:'游记',groups:['trip'],offset:.25,
      latestChapterTime:Date.now()-60_000,note:'笔记',bookmarks:[{chapter:0,offset:.5,title:'书签',created:1}]};
    await storage.put('books',book.id,book);
    await storage.put('settings','bookGroups',[{id:'trip',name:'出行',order:0,show:true,enableRefresh:true}]);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,layout:'list',shelfListCoverWidth:96,
      shelfShowIntro:true,shelfIntroBelow:true,shelfShowTags:true,shelfShowLatestChapter:true,shelfUpdateTime:true,
      shelfProgress:2,shelfLandscapeLayout:{layout:'list',columns:3,listColumns:2}});
    mount();await wait(full,'show existing list details by default');
    await openLayout();
    const row=toggle()!.parentElement!;
    if(!toggle()!.checked||row.offsetWidth<44||row.offsetHeight<44)throw Error('More info switch default or size');
    row.click();await wait(()=>toggle()?.checked===false&&hidden(1),'keep current chapter, badge and progress');
  }else if(step==='landscape'){
    await wait(()=>heading()==='横屏布局'&&hidden(2),'two-column list without extra info');
    brief().click();
    await wait(()=>card()?.querySelector('.shelf-unread-summary')?.textContent==='2章未读'&&
      !card()?.textContent?.includes('初章')&&!extras(),'compact details hide current chapter');
    brief().click();await wait(()=>toggle()?.checked===false&&hidden(2),'leave compact details independently');
    option('紧凑列表').click();
    await wait(()=>element('.bookshelf.compact')&&!toggle()&&basic()&&card()?.querySelector('time')&&
      card()?.querySelector('.shelf-latest')?.textContent==='终章','preserve compact list time and latest chapter');
    option('三列').click();await wait(()=>grid('.bookshelf',3)&&!toggle()&&!extras(),'grid without list details');
    option('列表').click();await wait(()=>toggle()?.checked===false&&hidden(2),'return to list without extra info');
  }else if(step==='restore'){
    await wait(()=>heading()==='竖屏布局'&&hidden(1),'split view without extra info');
    element('.bookshelf-config footer button')!.click();await wait(()=>!heading(),'close more info settings');
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive());
    await storage.remove('books','sample');
    await storage.put('settings','reader',{layout:'list',shelfShowMoreInfo:true,shelfShowTags:false,
      shelfShowIntro:false,shelfShowLatestChapter:false,shelfUpdateTime:false,shelfListCoverWidth:40});
    await storage.restoreData(backup,['layout']);
    const local=await storage.settings();
    if(!local.shelfShowMoreInfo||local.shelfShowTags||local.shelfShowIntro||local.shelfShowLatestChapter||
      local.shelfUpdateTime||local.shelfListCoverWidth!==40||!(await storage.get('books','sample')))
      throw Error('Ignoring layout lost local more info settings or restored book');
    await storage.restoreData(backup);
    mount();await wait(()=>hidden(1),'restore without extra info');
  }else{
    await wait(()=>hidden(2),'landscape after restoring more info settings');
    root.unmount();mount();await wait(()=>hidden(2),'more info remains off after restart');
    const saved=await storage.get<Book>('books','sample'),prefs=await storage.settings();
    if(prefs.shelfShowMoreInfo!==false||prefs.shelfCompactDetails||!prefs.shelfShowIntro||!prefs.shelfIntroBelow||
      !prefs.shelfShowTags||!prefs.shelfShowLatestChapter||!prefs.shelfUpdateTime||saved?.groups?.[0]!=='trip'||
      saved.offset!==.25||saved.note!=='笔记'||saved.bookmarks[0]?.offset!==.5||saved.chapters[0]?.content!=='正文')
      throw Error('Lost more info settings or reading data');
    await openLayout();toggle()!.click();await wait(full,'re-enable all chosen details after restart');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfGroupMenu(step:'start'|'landscape'|'restore'|'finish'){
  const longName='山水游记与地方志的阅读收藏分组';
  const trigger=()=>element('.shelf-group-menu-button[aria-label="更多分组"]');
  const menu=()=>element('.shelf-group-menu[role=menu][aria-label="书架分组"]');
  const items=()=>Array.from(menu()!.querySelectorAll<HTMLElement>('[role=menuitemradio]'));
  const selected=()=>element('.shelf-tabs [aria-selected=true]')?.textContent;
  const ids=()=>Array.from(document.querySelectorAll<HTMLElement>('.bookshelf [data-book-id]'),n=>n.dataset.bookId).sort().join();
  const filter=()=>document.querySelector<HTMLInputElement>('input[aria-label="筛选书架"]');
  const toggle=()=>document.querySelector<HTMLInputElement>('.bookshelf-config [aria-label="显示更多分组按钮"]');
  const closeLayout=async()=>{
    element('.bookshelf-config footer button')!.click();await wait(()=>!heading(),'close group settings');
  };
  const open=async(current:string)=>{
    const button=trigger()!;
    if(button.offsetWidth<44||button.offsetHeight<44)throw Error('Small group menu button');
    button.click();await wait(()=>menu()&&button.getAttribute('aria-expanded')==='true','open group menu');
    const checked=items().filter(item=>item.getAttribute('aria-checked')==='true');
    if(checked.length!==1||!checked[0].textContent?.includes(current))throw Error('Incorrect group menu selection');
    if(items().some(item=>item.offsetHeight<44||item.offsetWidth<44))throw Error('Small group menu item');
  };
  const pick=async(name:string,books:string)=>{
    const item=items().find(node=>node.textContent?.includes(name));
    if(!item)throw Error('Missing group menu item: '+name);
    item.click();
    await wait(()=>!menu()&&trigger()?.getAttribute('aria-expanded')==='false'&&selected()===name&&ids()===books,
      'switch group to '+name);
  };
  if(step==='start'){
    const groups=[longName,'隐藏组','空组','诗词'].map((name,order)=>({id:'group-'+order,name,order,show:order!==1,enableRefresh:true}));
    await storage.put('settings','bookGroups',groups);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'tabs',shelfHideEmptyGroups:true});
    for(const [id,title,group] of [['A','青山游记','group-0'],['B','流水','group-0'],['C','青山诗选','group-3'],['D','青山札记','group-1']]){
      const book={...newBook(title,'txt',[{title:'示例章',content:'正文'}]),id,groups:[group],offset:.25,
        note:'笔记',bookmarks:[{chapter:0,offset:.5,title:'书签',created:1}]};
      await storage.put('books',id,book);
    }
    mount();await wait(()=>selected()==='全部'&&ids()==='A,B,C,D'&&element('.shelf-tabs')?.textContent?.includes(longName),'load groups');
    if(trigger())throw Error('Group menu enabled by default');
    await openLayout();
    const label=toggle()!.parentElement!;
    if(toggle()!.checked||label.offsetHeight<44||label.offsetWidth<44)throw Error('Group menu layout switch');
    label.click();await wait(()=>toggle()?.checked&&trigger(),'enable group menu');await closeLayout();
    await open('全部');
    if(items().length!==3||items().some(item=>/隐藏组|空组/.test(item.textContent!)))throw Error('Unexpected groups in menu');
    await pick(longName,'A,B');
  }else if(step==='landscape'){
    await wait(()=>selected()===longName&&ids()==='A,B','landscape keeps group');
    element('.shelf-search-button')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',shiftKey:true,bubbles:true,cancelable:true}));
    await wait(filter,'open shelf filter');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(filter(),'青山');
    filter()!.dispatchEvent(new Event('input',{bubbles:true}));await wait(()=>ids()==='A','filter long group');
    await open(longName);await pick('诗词','C');
    if(filter()?.value!=='青山')throw Error('Group menu lost filter');
    await open('诗词');
    window.dispatchEvent(new Event('legado-back',{cancelable:true}));
    await wait(()=>!menu()&&document.activeElement===trigger()&&filter()?.value==='青山'&&ids()==='C','dismiss only the group menu');
    element('[aria-label="收起书架筛选"]')!.click();await wait(()=>!filter()&&selected()==='诗词','keep selected tab');
  }else if(step==='restore'){
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive());
    await storage.remove('books','A');await storage.put('settings','reader',{shelfShowGroupMenu:false});
    await storage.restoreData(backup,['layout']);
    if((await storage.settings()).shelfShowGroupMenu||!(await storage.get<Book>('books','A')))
      throw Error('Ignore layout changed local group menu or failed to restore book');
    await storage.restoreData(backup);
    mount();await wait(()=>trigger()&&selected()==='诗词'&&ids()==='C','restore group menu and selected tab');
    await open('诗词');await pick(longName,'A,B');
  }else{
    await openLayout();
    const style=document.querySelector<HTMLSelectElement>('.bookshelf-config [aria-label="分组样式"]')!;
    style.value='folder';style.dispatchEvent(new Event('change',{bubbles:true}));
    await wait(()=>!toggle()&&!trigger()&&!element('.shelf-tabs'),'hide group menu in folder layout');
    style.value='tabs';style.dispatchEvent(new Event('change',{bubbles:true}));
    await wait(()=>toggle()?.checked&&trigger(),'restore group menu in tab layout');await closeLayout();
    root.unmount();mount();await wait(()=>trigger()&&selected()===longName&&ids()==='A,B','restart with menu and selected tab');
    await open(longName);await pick('诗词','C');
    const saved=await storage.get<Book>('books','A');
    if(!(await storage.settings()).shelfShowGroupMenu||saved?.groups?.[0]!=='group-0'||saved.offset!==.25||
      saved.note!=='笔记'||saved.bookmarks[0]?.offset!==.5||saved.chapters[0]?.content!=='正文')throw Error('Group menu lost book data');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfSelectedGroup(step:'start'|'landscape'|'restore'|'finish'){
  const tab=(name:string)=>Array.from(document.querySelectorAll<HTMLElement>('.shelf-tabs [role=tab]'))
    .find(button=>button.textContent===name);
  const visible=(name:string,books:string)=>{
    const selected=document.querySelectorAll<HTMLElement>('.shelf-tabs [aria-selected=true]');
    if(selected.length!==1||selected[0].textContent!==name)return false;
    const box=selected[0].getBoundingClientRect(),strip=element('.shelf-tabs')!.getBoundingClientRect();
    const ids=Array.from(document.querySelectorAll<HTMLElement>('.bookshelf [data-book-id]'),card=>card.dataset.bookId);
    return box.width>=44&&box.height>=44&&box.left>=strip.left-1&&box.right<=strip.right+1&&ids.sort().join()===books;
  };
  const remembered=()=>visible('诗词','B')&&!element('#shelf-filter-bar');
  const checkSaved=async(group:string)=>{
    const saved=await storage.get<Book>('books','B'),prefs=await storage.settings();
    if(prefs.shelfSelectedGroupId!==group)throw Error('Expected saved shelf group '+group+', got '+prefs.shelfSelectedGroupId);
    if(saved?.groups?.join()!=='poetry'||saved.chapter!==1||saved.offset!==.25||saved.chapters[1]?.content!=='青山正文'||
      saved.note!=='笔记'||saved.bookmarks.length!==1||saved.bookmarks[0].chapter!==1||saved.bookmarks[0].offset!==.5)
      throw Error('Selected shelf group lost book data');
  };
  if(step==='start'){
    const groups=['散文','游记','小说','历史','地理','传记','科普','随笔'].map((name,order)=>
      ({id:'sample-'+order,name,order,show:true,enableRefresh:true}));
    groups.push({id:'poetry',name:'诗词',order:8,show:true,enableRefresh:true},
      {id:'hidden',name:'隐藏组',order:9,show:false,enableRefresh:true});
    await storage.put('settings','bookGroups',groups);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'tabs',shelfShowGroupMenu:true});
    for(const [id,title,group] of [['A','山行','sample-0'],['B','青山诗选','poetry'],['C','青山札记','hidden']]){
      await storage.put('books',id,{...newBook(title,'txt',[{title:'初章',content:'序'},{title:'次章',content:'青山正文'}]),
        id,groups:[group],chapter:1,offset:.25,note:'笔记',bookmarks:[{chapter:1,offset:.5,title:'书签',created:1}]});
    }
    mount();await wait(()=>visible('全部','A,B,C')&&tab('诗词'),'initial shelf with all books');
    tab('诗词')!.click();await wait(remembered,'select last visible group');
    await checkSaved('poetry');
    root.unmount();mount();await wait(remembered,'reopen with saved group in portrait');
  }else if(step==='landscape'){
    await wait(()=>innerWidth===844&&remembered(),'landscape selected group');
    element('.shelf-search-button')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',shiftKey:true,bubbles:true,cancelable:true}));
    await wait(()=>element('#shelf-filter-bar input'),'open shelf filter');
    const input=document.querySelector<HTMLInputElement>('#shelf-filter-bar input')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'青山');
    input.dispatchEvent(new Event('input',{bubbles:true}));
    element('.shelf-group-menu-button')!.click();
    await wait(()=>element('.shelf-group-menu [role=separator]'),'hidden groups in filter menu');
    const hidden=Array.from(document.querySelectorAll<HTMLElement>('.shelf-group-menu [role=menuitemradio]'))
      .find(button=>button.textContent==='隐藏组')!;
    hidden.click();
    await wait(()=>input.value==='青山'&&element('#shelf-filter-group')?.textContent==='隐藏组'&&visible('诗词','C'),'temporary group filter');
    await checkSaved('poetry');
    root.unmount();mount();await wait(remembered,'drop temporary filter on restart');
  }else if(step==='restore'){
    await wait(()=>innerWidth===507&&remembered(),'selected group visible in split view');
    const backup=await readBackupArchive(await createBackupArchive());
    tab('散文')!.click();await wait(()=>visible('散文','A'),'choose a different local group');
    await checkSaved('sample-0');
    root.unmount();
    await storage.remove('books','B');
    await storage.restoreData(backup,['layout']);
    await checkSaved('sample-0');
    mount();await wait(()=>visible('散文','A'),'ignore layout retains local selection');
    root.unmount();
    await storage.remove('books','B');
    await storage.remove('settings','bookGroups');
    await storage.restoreData(backup);
    await checkSaved('poetry');
    mount();await wait(remembered,'restore group and book from ZIP');
  }else{
    await wait(()=>innerWidth===844&&remembered(),'restored landscape group');
    root.unmount();mount();await wait(remembered,'saved group after ZIP and restart');
    await checkSaved('poetry');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfSearchAction(step:'start'|'landscape'|'restore'|'finish'){
  const action=()=>element('.shelf-search-button')!;
  const filter=()=>document.querySelector<HTMLInputElement>('input[aria-label="筛选书架"]');
  const search=()=>document.querySelector<HTMLInputElement>('#search-toolbar input[aria-label="书名或作者"]');
  const cards=()=>Array.from(document.querySelectorAll<HTMLElement>('.bookshelf [data-book-id]'),n=>n.dataset.bookId).sort().join();
  const group=()=>element('.shelf-folder-back')&&cards()==='A,B';
  const enter=async()=>{
    mount();await wait(()=>element('[data-shelf-group=sample]'),'search group');
    element('[data-shelf-group=sample]')!.click();await wait(group,'open search group');
  };
  const hold=async(check:()=>unknown,description:string)=>{
    const button=action();
    const pointer=(type:string)=>button.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,
      pointerId:7,pointerType:'touch',button:0,buttons:type==='pointerdown'?1:0,isPrimary:true}));
    pointer('pointerdown');await wait(check,description);pointer('pointerup');
    button.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
    await new Promise(resolve=>setTimeout(resolve,0));
  };
  const narrow=async()=>{
    const input=filter()!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'  青山  ');
    input.dispatchEvent(new Event('input',{bubbles:true}));
    await wait(()=>cards()==='A'&&element('.shelf-folder-back'),'filter only current group');
  };
  const closeSearch=async(query:string)=>{
    await wait(()=>search()?.value===query,'prefill search');
    if(element('.search-progress')||(await storage.preference<string[]>('searchHistory',[])).length)
      throw Error('Shelf search submitted the prefilled query');
    element('[role=dialog][aria-label="搜索"] [aria-label="关闭"]')!.click();
    await wait(()=>!search()&&element('.shelf-folder-back'),'return from search to group');
  };
  if(step==='start'){
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,showShelfStatus:false,shelfGroupStyle:'folder'});
    await storage.put('settings','bookGroups',[{id:'sample',name:'示例分组',order:0,show:true,enableRefresh:true}]);
    for(const [id,title] of [['A','青山'],['B','流水'],['C','组外青山']]){
      const book={...newBook(title,'txt',[{title:'示例章',content:'正文'}]),id,groups:id==='C'?[]:['sample'],
        note:'笔记',offset:.25,bookmarks:[{chapter:0,offset:.5,title:'书签',created:1}]};
      await storage.put('books',id,book);
    }
    await enter();
    if(action().getAttribute('aria-label')!=='搜索书籍'||action().offsetWidth<44||action().offsetHeight<44||filter())
      throw Error('Shelf search default or touch target');
    action().click();await closeSearch('');
    await hold(filter,'hold for shelf filter');
    if(element('.book-search-page')||document.querySelectorAll('input[aria-label="筛选书架"]').length!==1)
      throw Error('Shelf search fired twice');
    await narrow();
    element('[aria-label="清空书架筛选"]')!.click();await wait(()=>filter()?.value===''&&group(),'clear filter');
    await narrow();
  }else if(step==='landscape'){
    await wait(()=>filter()&&cards()==='A','retain shelf filter in landscape');
    await hold(()=>!filter()&&group(),'hold again to close filter');
    if(element('.book-search-page'))throw Error('Closing filter opened search');
    await openLayout();
    const toggle=document.querySelector<HTMLInputElement>('.bookshelf-config [aria-label="搜索按钮优先打开搜索页面"]')!;
    const row=toggle.parentElement!;
    if(!toggle.checked||row.offsetWidth<44||row.offsetHeight<44)throw Error('Shelf search layout switch');
    row.click();await wait(()=>!toggle.checked,'switch to filter first');
    element('.bookshelf-config footer button')!.click();await wait(()=>!heading(),'close layout');
    action().click();await wait(()=>filter()?.value===''&&group(),'click to filter');
    await narrow();await hold(search,'hold to search');await closeSearch('青山');
    if(!filter()||cards()!=='A')throw Error('Search release also closed the filter');
  }else if(step==='restore'){
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive());
    await storage.remove('books','A');await storage.put('settings','reader',{shelfSearchFirst:true});
    await storage.restoreData(backup,['layout']);
    if(!(await storage.settings()).shelfSearchFirst||!(await storage.get<Book>('books','A')))
      throw Error('Ignore layout failed to preserve search priority or restore book');
    await storage.restoreData(backup);await enter();
    if(action().getAttribute('aria-label')!=='筛选书架'||filter())throw Error('Restored search priority or transient filter');
    action().click();await wait(()=>filter()?.value==='','restored filter action');
    await narrow();action().click();await wait(()=>!filter()&&group(),'click to close filter');
  }else{
    root.unmount();await enter();
    action().click();await wait(()=>filter()?.value==='','filter first after restart');await narrow();
    action().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',shiftKey:true,bubbles:true,cancelable:true}));
    await closeSearch('青山');
    const saved=await storage.get<Book>('books','A');
    if(saved?.groups?.[0]!=='sample'||saved.offset!==.25||saved.note!=='笔记'||saved.bookmarks[0]?.offset!==.5||
      saved.chapters[0]?.content!=='正文')throw Error('Shelf search lost book data');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfUpdateTime(step:'start'|'landscape'|'restore'|'finish'){
  const time=(id:string)=>element('.bookshelf [data-book-id="'+id+'"] time');
  const toggle=()=>document.querySelector<HTMLInputElement>('.bookshelf-config [aria-label="显示上次更新时间"]')!;
  const close=async()=>{element('.bookshelf-config footer button')!.click();await wait(()=>!heading(),'close layout');};
  const enter=async()=>{
    mount();await wait(()=>element(updateGroup),'time group');element(updateGroup)!.click();
    await wait(()=>element('.shelf-folder-back')&&element('.bookshelf [data-book-id=A]'),'open time group');
  };
  const update=()=>runShelfUpdate(async(requests,pending)=>{
    await wait(()=>pending.length===1,'time catalog request');
    pending.shift()!('<a href="'+sourceUrl+'/old">旧章</a><a href="'+sourceUrl+'/new">新章</a>');
    await wait(()=>!element('.busy')&&element('.toast')?.textContent==='已更新 1 本'&&time('A')&&
      element('.bookshelf [data-book-id=A] .shelf-unread svg'),'time after catalog update');
    if(requests.join()!==sourceUrl+'/A')throw Error('Unexpected catalog requests');
  });
  if(step==='start'){
    await seedShelfUpdate({shelfUpdateLimit:1,shelfShowLatestChapter:false});
    for(const id of ['B','C']){
      const book=await storage.get<Book>('books',id);
      await storage.put('books',id,{...book,kind:id==='B'?'online':'txt',latestChapterTime:Date.now()-180_000});
    }
    await enter();await openLayout();
    const row=toggle().parentElement!;
    if(toggle().checked||row.offsetWidth<44||row.offsetHeight<44||element('.bookshelf time'))
      throw Error('Update time default or touch target');
    row.click();await wait(()=>time('B')?.textContent==='3分钟前','relative time in folder');
    if(time('B')?.getAttribute('aria-label')!=='上次更新：3分钟前'||time('A')||time('C')||time('D')||
      element('.shelf-latest'))throw Error('Unexpected online or local label');
    await close();
  }else if(step==='landscape'){
    await update();
    const stamp=time('A')!.getAttribute('datetime');
    if(!stamp||!/^\d+秒[前后]$/.test(time('A')!.textContent!))throw Error('Fresh chapter time');
    await update();
    if(time('A')!.getAttribute('datetime')!==stamp)throw Error('Unchanged catalog replaced update time');
    await openLayout();option('紧凑列表').click();
    await wait(()=>element('.bookshelf.compact')&&time('B')?.textContent==='3分钟前','compact time');
    await close();
  }else if(step==='restore'){
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive());
    const stamp=backup.books.find((book:Book)=>book.id==='A').latestChapterTime;
    await storage.remove('books','A');await storage.put('settings','reader',{shelfUpdateTime:false});
    await storage.restoreData(backup,['layout']);
    if(!stamp||(await storage.settings()).shelfUpdateTime||(await storage.get<Book>('books','A'))?.latestChapterTime!==stamp)
      throw Error('Ignore layout failed to preserve timestamp or switch');
    await storage.restoreData(backup);await enter();
    await wait(()=>element('.bookshelf.compact')&&time('A')?.getAttribute('datetime')===new Date(stamp).toISOString(),'restored time');
    await openLayout();option('三列').click();
    await wait(()=>grid('.bookshelf',3)&&!element('.bookshelf time')&&toggle().checked,'grid hides times');
    option('列表').click();await wait(()=>time('A'),'return to list');await close();
  }else{
    root.unmount();await enter();
    await wait(()=>time('A')&&time('B')&&!time('C')&&!time('D'),'time on restart');
    const saved=await storage.get<Book>('books','A');
    if(!saved?.latestChapterTime||!saved.hasNewChapters||saved.offset!==.25||saved.note!=='笔记'||
      saved.bookmarks[0]?.offset!==.5||saved.chapters[0]?.content!=='正文')throw Error('Restored book or annotations');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfUpdateBadge(step:'start'|'landscape'|'restore'|'finish'){
  const card='.bookshelf [data-book-id="A"] ',badge=()=>element(card+'.shelf-unread');
  const marked=()=>badge()?.getAttribute('aria-label')==='有新章节，未读 1 章'&&badge()?.querySelector('svg');
  const plain=()=>badge()?.textContent==='1'&&!marked();
  const toggle=(name='显示新章节更新标志')=>document.querySelector<HTMLInputElement>('.bookshelf-config [aria-label="'+name+'"]')!;
  const close=async()=>{element('.bookshelf-config footer button')!.click();await wait(()=>!heading(),'close layout');};
  const enter=async()=>{
    mount();await wait(()=>element(updateGroup),'update group');element(updateGroup)!.click();
    await wait(()=>element('.shelf-folder-back')&&element(card+'.book-open'),'open folder');
  };
  if(step==='start'){
    await seedShelfUpdate({shelfUpdateLimit:1});
    await enter();await openLayout();
    const row=toggle().parentElement!;
    if(!toggle().checked||row.offsetWidth<44||row.offsetHeight<44)throw Error('New chapter default or touch target');
    row.click();await wait(()=>!toggle().checked,'disable new chapter icon');await close();
  }else if(step==='landscape'){
    await runShelfUpdate(async(requests,pending)=>{
      await wait(()=>pending.length===1,'first update');
      pending.shift()!('<a href="'+sourceUrl+'/old">旧章</a><a href="'+sourceUrl+'/new">新章</a>');
      await wait(()=>!element('.busy')&&plain(),'unread count without icon');
      if(requests.join()!==sourceUrl+'/A'||!(await storage.get<Book>('books','A'))?.hasNewChapters)
        throw Error('Hidden update was not recorded');
    });
    await openLayout();toggle().click();await wait(marked,'new chapter icon');
    const master=toggle('显示未读角标');
    master.click();await wait(()=>!badge()&&toggle().checked,'hidden unread count');
    master.click();await wait(marked,'restored unread count');
    option('紧凑列表').click();await wait(()=>element(card+'.book-meta h2 .shelf-unread svg'),'compact update');
    await close();
  }else if(step==='restore'){
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive());
    await storage.remove('books','A');await storage.put('settings','reader',{shelfShowUnreadNew:false});
    await storage.restoreData(backup,['layout']);
    if((await storage.settings()).shelfShowUnreadNew||!(await storage.get<Book>('books','A'))?.hasNewChapters)
      throw Error('Ignoring layout also ignored the book update');
    await storage.restoreData(backup);
    await enter();await wait(()=>element('.bookshelf.compact')&&marked(),'restored compact update');
    await openLayout();option('三列').click();
    await wait(()=>element(card+'.shelf-cover .shelf-unread svg'),'grid update');await close();
  }else{
    root.unmount();await enter();
    await wait(()=>grid('.bookshelf',3)&&marked(),'new chapter icon on restart');
    const before=await storage.get<Book>('books','A');
    if(before?.chapters[1]?.title!=='新章'||before.offset!==.25||before.bookmarks[0]?.offset!==.5||before.note!=='笔记')
      throw Error('Update or annotations after restore');
    element(card+'.book-open')!.click();
    await wait(()=>element('.reader .chapter-body p')?.textContent?.includes('正文'),'read cached chapter');
    await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    window.dispatchEvent(new Event('legado-back',{cancelable:true}));
    await wait(()=>!element('.reader')&&plain(),'clear only update icon');
    const saved=await storage.get<Book>('books','A');
    if(!saved?.lastRead||saved.hasNewChapters||saved.chapter!==0||saved.bookmarks[0]?.offset!==.5||saved.note!=='笔记')
      throw Error('Saved reading position or annotations');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfUpdateLimit(step:'start'|'landscape'|'restore'|'finish'){
  const slider=()=>document.querySelector<HTMLInputElement>('.bookshelf-config [aria-label="书架更新数量限制"]')!;
  const setting=(n:number)=>slider()?.value===String(n)&&slider().getAttribute('aria-valuetext')===(n?n+' 本':'无限制');
  const choose=async(n:number)=>{
    const input=slider();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,String(n));
    input.dispatchEvent(new Event('input',{bubbles:true}));
    await wait(()=>setting(n),'change update limit to '+n);
  };
  const close=async()=>{element('.bookshelf-config footer button')!.click();await wait(()=>!heading(),'close layout');};
  const enter=async()=>{
    await wait(()=>element(updateGroup),'update group');element(updateGroup)!.click();
    await wait(()=>element('.shelf-folder-back')&&element('.book')?.dataset.bookId==='D','descending group');
  };
  if(step==='start'){
    await seedShelfUpdate({shelfSortDirection:'desc',shelfShowWaitUpCount:true});
    mount();await enter();await openLayout();
    if(!setting(0)||slider().offsetWidth<44||slider().offsetHeight<44)throw Error('Update limit default or touch target');
    await choose(100);await choose(3);
  }else if(step==='landscape'){
    await wait(()=>setting(3),'landscape update limit');await close();
    await runShelfUpdate(async(requests,pending)=>{
      await wait(()=>pending.length===1&&element('.shelf-update-count')?.textContent==='(1)','only B in first three');
      pending.shift()!('<a href="'+sourceUrl+'/old">旧章</a><a href="'+sourceUrl+'/new">新章</a>');
      await wait(()=>!element('.busy,.shelf-update-count')&&element('.toast')?.textContent==='已更新 1 本','one catalog updated');
      if(requests.join()!==sourceUrl+'/B')throw Error('Skipped entries were backfilled');
    });
  }else if(step==='restore'){
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false,backgrounds:false}));
    await storage.put('settings','reader',{shelfUpdateLimit:1});
    await storage.restoreData(backup,['layout']);
    if((await storage.settings()).shelfUpdateLimit!==1)throw Error('Ignored layout changed the update limit');
    await storage.restoreData(backup);
    mount();await enter();await openLayout();
    if(!setting(3))throw Error('Restored update limit');
  }else{
    root.unmount();mount();await enter();await openLayout();
    const updated=await storage.get<Book>('books','B'),outside=await storage.get<Book>('books','A');
    if(!setting(3)||updated?.chapters[1]?.title!=='新章'||outside?.chapters.length!==1||updated.groups?.[0]!=='wait'||
      updated.note!=='笔记'||updated.offset!==.25||updated.bookmarks[0]?.offset!==.5)throw Error('Catalogs or reading data after restart');
    await choose(2);await close();
    await runShelfUpdate(async requests=>{
      await wait(()=>element('.toast')?.textContent==='已更新 0 本','no runnable books in first two');
      if(requests.length||element('.shelf-update-count'))throw Error('Unexpected catalog request');
    });
    await openLayout();await choose(0);await close();
    root.unmount();mount();await enter();await openLayout();
    if(!setting(0))throw Error('Unlimited setting after restart');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfWaitUpCount(step:'start'|'landscape'|'restore'|'finish'){
  const toggle=()=>document.querySelector<HTMLInputElement>('.bookshelf-config [aria-label="显示等待更新数量"]')!;
  const count=()=>element('.toolbar .shelf-update-count');
  const folder=()=>element(updateGroup+' .shelf-folder-count')?.textContent==='4 本书'&&!count();
  if(step==='start'){
    await seedShelfUpdate({});
    mount();await wait(folder,'folder book count');
    await openLayout();
    const label=toggle().parentElement!;
    if(toggle().checked||label.offsetWidth<44||label.offsetHeight<44)throw Error('Update count default or target');
    label.click();await wait(()=>toggle().checked,'enable update count');
    element('.bookshelf-config footer button')!.click();await wait(()=>!heading(),'close layout');
  }else if(step==='landscape'){
    element(updateGroup)!.click();await wait(()=>element('.shelf-folder-back'),'open folder');
    await runShelfUpdate(async(requests,pending)=>{
      await wait(()=>count()?.textContent==='(2)'&&pending.length===1,'both running and queued books');
      if(count()?.getAttribute('aria-label')!=='目录更新还剩 2 本'||element('.shelf-folder-back')?.textContent!=='示例分组')
        throw Error('Update count label or group name');
      const snapshot=await readBackupArchive(await createBackupArchive());
      if(!snapshot.settings.shelfShowWaitUpCount||'shelfRemaining' in snapshot.settings)throw Error('Transient count in ZIP');
      pending.shift()!('<a href="'+sourceUrl+'/old">旧章</a><a href="'+sourceUrl+'/new">新章</a>');
      await wait(()=>count()?.textContent==='(1)'&&pending.length===1,'one remaining book');
      pending.shift()!('<p>空目录</p>');
      await wait(()=>!count()&&!element('.busy')&&element('.toast')?.textContent?.includes('已更新 1 本；示例书B'),'failed book settled');
      if(requests.join()!==[sourceUrl+'/A',sourceUrl+'/B'].join()||element('.bookshelf .shelf-unread')?.textContent!=='1')
        throw Error('Update eligibility or unread count');
    });
    element('.shelf-folder-back')!.click();await wait(folder,'folder book count after update');
  }else if(step==='restore'){
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false,backgrounds:false}));
    await storage.put('settings','reader',{shelfShowWaitUpCount:false});
    await storage.restoreData(backup,['layout']);
    if((await storage.settings()).shelfShowWaitUpCount)throw Error('Ignored layout replaced update count');
    await storage.restoreData(backup);
    mount();await wait(folder,'restored folder without a pending update');
  }else{
    root.unmount();mount();await wait(folder,'no update after restart');await openLayout();
    const book=await storage.get<Book>('books','A'),failed=await storage.get<Book>('books','B');
    if(!toggle().checked||book?.chapters[1]?.title!=='新章'||failed?.chapters.length!==1||book.groups?.[0]!=='wait'||
      book.note!=='笔记'||book.offset!==.25||book.bookmarks[0]?.offset!==.5)throw Error('Lost update setting, catalog or reading data');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfGroupBookCount(step:'start'|'landscape'|'restore'|'finish'){
  const group='[data-shelf-group=count]',empty='[data-shelf-group=empty]';
  const toggle=()=>document.querySelector<HTMLInputElement>('.bookshelf-config [aria-label="显示分组书籍数量"]')!;
  const hidden=()=>element(group)?.getAttribute('aria-label')==='打开分组 示例组'&&
    element(empty)?.getAttribute('aria-label')==='打开分组 空组'&&!element('.shelf-folder-count')&&
    element('.shelf-folder-empty')?.textContent==='空分组';
  const noOverlay=()=>grid('.shelf-folders[data-immersive]',3)&&hidden()&&!element(group+' .shelf-folder-info');
  const preview=(value:string)=>{
    const select=document.querySelector<HTMLSelectElement>('[aria-label="文件夹布局"]')!;
    select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));
  };
  if(step==='start'){
    const groups=['示例组','空组'].map((name,i)=>({id:i?'empty':'count',name,order:i,show:true,enableRefresh:true}));
    for(const id of ['first','second']){
      const book={...newBook('示例书'+id,'txt',[{title:'第一章',content:'正文'},{title:'第二章',content:'续篇'}]),
        id,groups:['count'],offset:.25,bookmarks:[{chapter:0,offset:.5,title:'书签',created:1}]};
      await storage.put('books',id,book);
    }
    await storage.put('settings','bookGroups',groups);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',showShelfStatus:true,
      layout:'list',shelfName:'hide',shelfGridImmersive:true,shelfFolderCoverCount:1,
      shelfFolderLayouts:{portrait:{layout:'list',columns:2},landscape:{layout:'grid',columns:3}}});
    mount();await wait(()=>element(group+' .shelf-folder-count')?.textContent==='2 本书'&&
      element(empty+' .shelf-folder-count')?.textContent==='0 本书','default folder counts');
    await openLayout();
    const label=toggle().parentElement!;
    if(!toggle().checked||label.offsetHeight<44||label.offsetWidth<44)throw Error('Folder count switch');
    label.click();await wait(()=>hidden()&&element('.shelf-tools span')?.textContent?.includes('共 2 本')&&
      element('.bookshelf .shelf-unread')?.textContent==='1','hide only folder counts');
    chooseFolder('1');await wait(()=>element('.shelf-folders.compact')&&hidden(),'compact folder counts');
  }else if(step==='landscape'){
    await wait(noOverlay,'immersive grid without an empty caption');
    preview('horizontal');
    await wait(()=>element('.shelf-folders.horizontal')&&hidden(),'hidden horizontal count');
    toggle().click();await wait(()=>element(group)?.getAttribute('aria-label')==='打开分组 示例组，2 本书'&&
      document.querySelectorAll('.shelf-folder-book').length===1&&element(group+' small')?.textContent==='2 本书',
      'count all books despite the preview limit');
    toggle().click();await wait(hidden,'hide horizontal count');
    preview('standard');await wait(noOverlay,'restore independent grid');
    element('.bookshelf-config footer button')!.click();await wait(()=>!heading(),'close');
  }else if(step==='restore'){
    await wait(()=>element('.shelf-folders.compact')&&hidden(),'split width');
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false,backgrounds:false}));
    await storage.put('settings','reader',{shelfShowGroupBookCount:true});
    await storage.restoreData(backup,['layout']);
    if(!(await storage.settings()).shelfShowGroupBookCount)throw Error('Ignored layout replaced the local count switch');
    await storage.restoreData(backup);
    mount();await wait(()=>element('.shelf-folders.compact')&&hidden(),'restore folder count switch');
  }else{
    await wait(noOverlay,'landscape after restore');
    root.unmount();mount();await wait(noOverlay,'restart');
    const book=await storage.get<Book>('books','first');
    if((await storage.settings()).shelfShowGroupBookCount||book?.groups?.[0]!=='count'||book.offset!==.25||
      book.bookmarks[0]?.offset!==.5)throw Error('Lost folder preference, progress or bookmarks');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfListCardColors(step:'start'|'landscape'|'restore'|'finish'){
  const item='[data-book-id=card-book]',folder='[data-shelf-group=card]';
  const day='rgb(24, 24, 24)',night='rgb(247, 238, 220)';
  const color=(selector:string)=>{const el=element(selector);return el&&getComputedStyle(el).backgroundColor;};
  const entry=(dark:boolean)=>element('.bookshelf-config [aria-label="'+(dark?'夜间':'日间')+'卡片背景颜色"]');
  const sheet='.shelf-card-picker';
  const pick=async(dark:boolean,value:string,confirm:boolean)=>{
    const trigger=entry(dark)!;
    trigger.click();await wait(()=>element(sheet+' input[type=text]'),'card color editor');
    const input=element(sheet+' input[type=text]')!;
    if(input.offsetHeight<44||trigger.offsetHeight<44)throw Error('Card color target');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));
    await wait(()=>color('.card-color-preview')===(dark?night:day),'day or night preview');
    if(confirm)element(sheet+' footer button:last-child')!.click();
    else window.dispatchEvent(new Event('legado-back',{cancelable:true}));
    await wait(()=>!element(sheet)&&element('.bookshelf-config'),'return to layout');
  };
  const switchToNight=async()=>{
    element('.bottom-nav [aria-label="我的"]')!.click();
    await wait(()=>element('select[aria-label="主题模式"]'),'theme mode');
    const select=element('select[aria-label="主题模式"]') as HTMLSelectElement;
    select.value='night';select.dispatchEvent(new Event('change',{bubbles:true}));
    await wait(()=>document.documentElement.dataset.theme==='dark','switch to night');
    element('.bottom-nav [aria-label="书架"]')!.click();
  };
  if(step==='start'){
    const group={id:'card',name:'示例分组',order:0,show:true,enableRefresh:true};
    const book={...newBook('示例书','txt',[{title:'示例章节',content:'示例正文'}]),id:'card-book',
      intro:'简介',groups:[group.id],offset:.25,bookmarks:[{chapter:0,offset:.5,title:'书签',created:1}]};
    await storage.put('books',book.id,book);
    await storage.put('settings','bookGroups',[group]);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',themeMode:'day',
      layout:'list',shelfShowIntro:true,shelfIntroBelow:true,shelfLandscapeLayout:{layout:'compact',columns:3},
      shelfFolderLayouts:{portrait:{layout:'compact',columns:2},landscape:{layout:'grid',columns:3}}});
    mount();await wait(()=>element(item)&&element(folder),'books and groups');
    await openLayout();await pick(false,'181818',false);
    if((await storage.settings()).shelfCardColor!==null||color(item)===day)throw Error('Back committed the card color');
    await pick(false,'181818',true);
    await wait(()=>color(item)===day&&color(folder)===day,'day cards');
    await pick(true,'#fff7eedc',true);
    if(color(item)!==day)throw Error('Night color changed a day card');
  }else if(step==='landscape'){
    await wait(()=>element('.bookshelf.compact')&&color(item)===day&&grid('.shelf-folders',3)&&color(folder)!==day,'compact and grid');
    option('四列').click();await wait(()=>grid('.bookshelf',4)&&!entry(false)&&!entry(true)&&color(item)!==day,'grid cards');
    option('紧凑列表').click();await wait(()=>color(item)===day&&entry(true),'return to list');
    element('.bookshelf-config footer button')!.click();await wait(()=>!heading(),'close');
    await switchToNight();
    await wait(()=>color(item)===night&&color(folder)!==night,'night compact cards only');
  }else if(step==='restore'){
    await wait(()=>element('.bookshelf.list .shelf-intro')&&color(item)===night&&color(folder)===night,'split night cards');
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false,backgrounds:false}));
    await storage.put('settings','reader',{layout:'list',shelfCardColor:'#000000',shelfCardColorDark:null});
    await storage.restoreData(backup,['layout']);
    const local=await storage.settings();
    if(local.shelfCardColor!=='#000000'||local.shelfCardColorDark!==null)throw Error('Ignored layout replaced card colors');
    await storage.restoreData(backup);
    mount();await wait(()=>color(item)===night&&color(folder)===night,'restore night cards');
  }else{
    await wait(()=>element('.bookshelf.compact')&&color(item)===night,'landscape after restore');
    root.unmount();mount();await wait(()=>color(item)===night&&grid('.shelf-folders',3),'restart');
    const saved=await storage.get<Book>('books','card-book'),prefs=await storage.settings();
    if(prefs.shelfCardColor!=='#181818'||prefs.shelfCardColorDark!=='#FFF7EEDC'||saved?.offset!==.25||
      saved.groups?.[0]!=='card'||saved.bookmarks[0]?.offset!==.5)throw Error('Lost card colors or reading data');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfListDivider(step:'start'|'landscape'|'restore'|'finish'){
  const toggle=()=>document.querySelector<HTMLInputElement>('[aria-label="显示分隔线"]');
  const item='[data-book-id=divider-book]',folder='[data-shelf-group=divider]';
  const line=(selector:string,on:boolean)=>{
    const row=element(selector);
    if(!row)return false;
    const style=getComputedStyle(row,'::after');
    if(['none','normal'].includes(style.content))return !on;
    const intro=row.querySelector('.shelf-intro');
    return on&&style.bottom==='0px'&&style.left==='16px'&&style.right==='16px'&&style.pointerEvents==='none'&&
      (!intro||intro.getBoundingClientRect().bottom<row.getBoundingClientRect().bottom);
  };
  const portrait=(on:boolean)=>element('.bookshelf.list .book-open>.shelf-intro')&&element('.shelf-folders.compact')&&
    line(item,on)&&line(folder,on);
  const landscape=(on:boolean)=>element('.bookshelf.compact')&&grid('.shelf-folders',3)&&line(item,on)&&line(folder,false);
  const folderStyle=(value:string)=>{
    const control=document.querySelector<HTMLSelectElement>('[aria-label="文件夹布局"]')!;
    control.value=value;
    control.dispatchEvent(new Event('change',{bubbles:true}));
  };
  if(step==='start'){
    const group={id:'divider',name:'示例分组',order:0,show:true,enableRefresh:true};
    const book={...newBook('示例书','txt',[{title:'示例章节',content:'示例正文'}]),id:'divider-book',
      intro:'书卡下方的简介'.repeat(18),groups:[group.id],offset:.25,bookmarks:[{chapter:0,offset:.5,title:'书签',created:1}]};
    await storage.put('books',book.id,book);
    await storage.put('settings','bookGroups',[group]);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',
      layout:'list',shelfShowIntro:true,shelfIntroBelow:true,shelfLandscapeLayout:{layout:'compact',columns:3},
      shelfFolderLayouts:{portrait:{layout:'compact',columns:2},landscape:{layout:'grid',columns:3}}});
    mount();await wait(()=>portrait(true),'default dividers after the intro and folder');
    await openLayout();
    const label=toggle()!.parentElement!;
    if(!toggle()?.checked||label.offsetWidth<44||label.offsetHeight<44)throw Error('Divider switch or touch target');
    label.click();await wait(()=>portrait(false),'hide book and folder dividers');
  }else if(step==='landscape'){
    await wait(()=>landscape(false),'landscape preserves hidden dividers');
    toggle()!.click();await wait(()=>landscape(true),'compact books with grid folders');
    option('四列').click();await wait(()=>grid('.bookshelf',4)&&!toggle()&&line(item,false)&&line(folder,false),'all grids');
    folderStyle('horizontal');
    await wait(()=>toggle()?.checked&&line('.shelf-folder-row',true)&&line('.shelf-folder-book',false),'one divider per horizontal group');
    toggle()!.click();await wait(()=>line('.shelf-folder-row',false),'hide horizontal divider');
    folderStyle('standard');await wait(()=>grid('.shelf-folders',3)&&!toggle(),'back to grid folders');
    option('紧凑列表').click();await wait(()=>landscape(false)&&toggle()?.checked===false,'return to compact books');
  }else if(step==='restore'){
    await wait(()=>portrait(false),'split width with hidden dividers');
    element('.bookshelf-config footer button')!.click();await wait(()=>!element('.bookshelf-config'),'close');
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false}));
    await storage.put('settings','reader',{layout:'list',shelfShowDivider:true});
    await storage.restoreData(backup,['layout']);
    if(!(await storage.settings()).shelfShowDivider)throw Error('Ignored layout changed dividers');
    await storage.restoreData(backup);
    mount();await wait(()=>portrait(false),'ZIP restored hidden dividers and bottom intro');
  }else{
    await wait(()=>landscape(false),'rotated after restore');
    root.unmount();mount();await wait(()=>landscape(false),'hidden dividers after restart');
    const saved=await storage.get<Book>('books','divider-book');
    if((await storage.settings()).shelfShowDivider!==false||saved?.offset!==.25||
      saved.groups?.[0]!=='divider'||saved.bookmarks[0]?.offset!==.5)throw Error('Lost dividers or reading data');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfListCoverCenter(step:'start'|'landscape'|'restore'|'finish'){
  const toggle=()=>document.querySelector<HTMLInputElement>('[aria-label="封面垂直居中"]');
  const group='[data-shelf-group=align]',item='[data-book-id=align-book]';
  const aligned=(selector:string,center:boolean)=>{
    const row=element(selector);
    const img=row?.querySelector('.shelf-cover,.group-cover')?.getBoundingClientRect();
    const info=row?.querySelector('.book-meta,.shelf-folder-info')?.getBoundingClientRect();
    if(!img||!info||Math.abs(img.width-40)>1||info.height-img.height<8)return false;
    return Math.abs(img.top-info.top-(center?(info.height-img.height)/2:0))<1;
  };
  const portrait=(center:boolean)=>element('.bookshelf.list')&&element('.shelf-folders.compact')&&
    aligned(item,center)&&aligned(group,center);
  const landscape=(center:boolean)=>element('.bookshelf.compact')&&grid('.shelf-folders',3)&&aligned(item,center);
  if(step==='start'){
    const folder={id:'align',name:'长分组名称'.repeat(28),order:0,show:true,enableRefresh:true};
    const book={...newBook('长书名示例'.repeat(32),'txt',[{title:'示例章节',content:'示例正文'}]),id:'align-book',
      intro:'简介内容'.repeat(60),userTags:'科幻,收藏',groups:[folder.id],offset:.25,
      bookmarks:[{chapter:0,offset:.5,title:'书签',created:1}]};
    await storage.put('books',book.id,book);
    await storage.put('settings','bookGroups',[folder]);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',
      layout:'list',shelfListCoverWidth:40,shelfTitleMaxLines:5,shelfShowTags:true,shelfLandscapeLayout:{layout:'compact',columns:3},
      shelfFolderLayouts:{portrait:{layout:'compact',columns:2},landscape:{layout:'grid',columns:3}}});
    mount();await wait(()=>portrait(true),'default list cover alignment');
    await openLayout();
    if(toggle())throw Error('List cover option shown without details');
    element('[aria-label="显示书籍简介"]')!.click();
    await wait(()=>toggle()?.checked&&element('.book-meta .shelf-intro')&&portrait(true),'inline intro with centered covers');
    const label=toggle()!.parentElement!;
    if(label.offsetWidth<44||label.offsetHeight<44)throw Error('List cover alignment touch target');
    label.click();await wait(()=>portrait(false),'list and compact folder aligned at top');
    element('[aria-label="简介显示在书卡下方"]')!.click();
    await wait(()=>element('.book-open>.shelf-intro')&&portrait(false),'top alignment with intro below');
    toggle()!.click();await wait(()=>portrait(true),'center within first row only');
  }else if(step==='landscape'){
    await wait(()=>landscape(true)&&!element('.shelf-intro'),'compact list with independent grid folders');
    toggle()!.click();await wait(()=>landscape(false),'top aligned compact books');
    option('四列').click();await wait(()=>grid('.bookshelf',4)&&!toggle(),'hide list option in grids');
    option('紧凑列表').click();await wait(()=>landscape(false)&&toggle()?.checked===false,'return to compact list');
  }else if(step==='restore'){
    await wait(()=>portrait(false)&&element('.book-open>.shelf-intro'),'split view top alignment');
    element('.bookshelf-config footer button')!.click();await wait(()=>!element('.bookshelf-config'),'close');
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false}));
    await storage.put('settings','reader',{layout:'list',shelfListCoverCenter:true});
    await storage.restoreData(backup,['layout']);
    if(!(await storage.settings()).shelfListCoverCenter)throw Error('Ignored layout changed cover alignment');
    await storage.restoreData(backup);
    mount();await wait(()=>portrait(false)&&element('.book-open>.shelf-intro'),'restored top alignment and bottom intro');
  }else{
    await wait(()=>landscape(false),'rotated after restore');
    root.unmount();mount();await wait(()=>landscape(false),'compact alignment after restart');
    const saved=await storage.get<Book>('books','align-book'),prefs=await storage.settings();
    if(prefs.shelfListCoverCenter!==false||!prefs.shelfIntroBelow||saved?.offset!==.25||
      saved.groups?.[0]!=='align'||saved.bookmarks[0]?.offset!==.5)throw Error('Lost cover alignment or reading data');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfCoverShadow(step:'start'|'landscape'|'restore'|'finish'){
  const toggle=()=>document.querySelector<HTMLInputElement>('[aria-label="封面阴影"]')!;
  const book='[data-book-id=shadow] ',folder='[data-shelf-group=shadows]';
  const cover=book+'.shelf-cover>.cover',group=folder+' .group-cover';
  const shadow=(selector:string,enabled:boolean)=>{
    const n=element(selector);
    return n&&(getComputedStyle(n).boxShadow!=='none')===enabled;
  };
  const portrait=(enabled:boolean)=>element('.bookshelf.list')&&element('.shelf-folders.compact')&&
    shadow(cover,enabled)&&shadow(group,enabled)&&shadow(group+' .cover',false);
  const immersive=()=>grid('.bookshelf[data-immersive]',4)&&grid('.shelf-folders[data-immersive]',3)&&
    shadow(book+'.book-open',true)&&shadow(folder,true)&&shadow(cover,false)&&shadow(group,false);
  if(step==='start'){
    const groupInfo={id:'shadows',name:'封面示例',order:0,show:true,enableRefresh:true};
    const demo={...newBook('带封面的书','txt',[{title:'一',content:'甲'},{title:'二',content:'乙'}]),
      id:'shadow',groups:[groupInfo.id],offset:.25,bookmarks:[{chapter:0,offset:.5,title:'书签',created:1}]};
    await storage.put('books',demo.id,demo);
    await storage.put('settings','bookGroups',[groupInfo]);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',layout:'list',
      shelfListCoverWidth:84,shelfLandscapeLayout:{layout:'grid',columns:4},shelfName:'overlay',
      shelfFolderLayouts:{portrait:{layout:'compact',columns:2},landscape:{layout:'grid',columns:3}}});
    mount();await wait(()=>portrait(false),'default cover shadows');
    await openLayout();
    const label=toggle().parentElement!;
    if(toggle().checked||label.offsetWidth<44||label.offsetHeight<44)throw Error('Shadow control default or size');
    label.click();await wait(()=>portrait(true),'book and compact folder shadows');
    if(element(cover)?.offsetWidth!==84||element(group)?.offsetWidth!==84)throw Error('Shadow changed cover width');
  }else if(step==='landscape'){
    await wait(()=>grid('.bookshelf',4)&&grid('.shelf-folders',3)&&shadow(cover,true)&&shadow(group,true),'grid shadows');
    toggle().click();await wait(()=>shadow(cover,false)&&shadow(group,false),'disable shadows');
    element('[aria-label="沉浸网格"]')!.click();
    await wait(()=>element('.bookshelf[data-immersive]')&&shadow(book+'.book-open',false)&&shadow(folder,false),'flat seams');
    toggle().click();await wait(immersive,'shadowed seams');
  }else if(step==='restore'){
    await wait(()=>portrait(true),'shadows at split width');
    element('.bookshelf-config footer button')!.click();await wait(()=>!element('.bookshelf-config'),'close');
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false}));
    await storage.put('settings','reader',{layout:'list',shelfCoverShadow:false});
    await storage.restoreData(backup,['layout']);
    if((await storage.settings()).shelfCoverShadow)throw Error('Ignored layout changed cover shadows');
    await storage.restoreData(backup);
    mount();await wait(()=>portrait(true),'restore shadows without images');
  }else{
    await wait(immersive,'shadow after rotation');
    root.unmount();mount();await wait(immersive,'shadow after restart');
    const prefs=await storage.settings(),saved=await storage.get<Book>('books','shadow');
    if(!prefs.shelfCoverShadow||prefs.shelfListCoverWidth!==84||saved?.groups?.[0]!=='shadows'||
      saved.offset!==.25||saved.bookmarks[0]?.offset!==.5)throw Error('Shadow setting or reading data lost');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfTitleSmallFont(step:'start'|'landscape'|'restore'|'finish'){
  const toggle=()=>document.querySelector<HTMLInputElement>('[aria-label="网格小号标题"]')!;
  const title='[data-book-id=small-title] h2',folder='[data-shelf-group=small-folder] .shelf-folder-name';
  const size=(selector:string)=>{
    const node=element(selector);
    return node&&getComputedStyle(node).fontSize;
  };
  const portrait=()=>element('.bookshelf.list')&&grid('.shelf-folders',2)&&size(title)==='16px';
  const overlay=()=>grid('.bookshelf[data-immersive]',4)&&grid('.shelf-folders[data-immersive]',3)
    &&size(title)==='11px'&&size(folder)==='11px'&&element(title)?.offsetHeight===32;
  if(step==='start'){
    const group={id:'small-folder',name:'小号标题文件夹',order:0,show:true,enableRefresh:true};
    const book={...newBook('公开示例书名'.repeat(18),'txt',[{title:'上',content:'一'},{title:'下',content:'二'}]),
      id:'small-title',groups:[group.id],offset:.25,bookmarks:[{chapter:0,offset:.5,title:'书签',created:1}]};
    await storage.put('books',book.id,book);
    await storage.put('settings','bookGroups',[group]);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',layout:'list',
      shelfTitleMaxLines:3,shelfTitleCenter:false,shelfGridImmersive:true,shelfLandscapeLayout:{layout:'grid',columns:4},
      shelfFolderLayouts:{portrait:{layout:'grid',columns:2},landscape:{layout:'grid',columns:3}}});
    mount();await wait(()=>portrait()&&size(folder)==='14px','normal folder font');
    await openLayout();
    const label=toggle().parentElement!,count=size('.shelf-folder-count');
    if(toggle().checked||label.offsetWidth<44||label.offsetHeight<44)throw Error('Small font default or touch target');
    label.click();await wait(()=>toggle().checked&&portrait()&&size(folder)==='11px','small folder title beside list');
    if(!count||size('.shelf-folder-count')!==count)throw Error('Folder count font changed');
  }else if(step==='landscape'){
    await wait(()=>grid('.bookshelf',4)&&grid('.shelf-folders',3)&&size(title)==='11px'&&size(folder)==='11px'
      &&element(title)?.offsetHeight===48,'three lines of small titles');
    const badge=size('.shelf-unread');
    toggle().click();await wait(()=>size(title)==='12px'&&size(folder)==='14px','regular fonts');
    if(!badge||size('.shelf-unread')!==badge)throw Error('Unread badge font changed');
    Array.from(document.querySelectorAll<HTMLInputElement>('[name="shelf-name"]')).find(n=>n.parentElement?.textContent==='覆盖')!.click();
    await wait(()=>element('.bookshelf[data-immersive]')&&size(folder)==='12px','normal overlay font');
    toggle().click();await wait(overlay,'two lines of small overlay text');
  }else if(step==='restore'){
    await wait(()=>portrait()&&size(folder)==='11px','small folder title in split view');
    element('.bookshelf-config footer button')!.click();await wait(()=>!element('.bookshelf-config'),'close');
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive());
    await storage.put('settings','reader',{layout:'list',shelfTitleSmallFont:false});
    await storage.restoreData(backup,['layout']);
    if((await storage.settings()).shelfTitleSmallFont)throw Error('Ignored layout changed title size');
    await storage.restoreData(backup);
    mount();await wait(()=>portrait()&&size(folder)==='11px','small font restored from ZIP');
  }else{
    await wait(overlay,'small overlay after rotation');
    root.unmount();mount();await wait(overlay,'small overlay after restart');
    const prefs=await storage.settings(),book=await storage.get<Book>('books','small-title');
    if(!prefs.shelfTitleSmallFont||prefs.shelfTitleCenter||prefs.shelfTitleMaxLines!==3||
      book?.groups?.[0]!=='small-folder'||book.offset!==.25||book.bookmarks[0]?.offset!==.5)throw Error('Title style or reading data changed');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfTitleCenter(step:'start'|'landscape'|'restore'|'finish'){
  const toggle=()=>document.querySelector<HTMLInputElement>('[aria-label="网格标题居中"]')!;
  const folder='.shelf-folder-name',title='[data-book-id=align] h2';
  const aligned=(selector:string,centered:boolean)=>{
    const node=element(selector);
    if(!node)return false;
    const range=document.createRange();
    range.selectNodeContents(node.querySelector('.shelf-book-name')??node);
    const text=range.getBoundingClientRect(),box=node.getBoundingClientRect(),style=getComputedStyle(node);
    const left=text.left-box.left-parseFloat(style.paddingLeft),right=box.right-text.right-parseFloat(style.paddingRight);
    return text.width>0&&left+right>8&&(centered?Math.abs(left-right)<3:Math.abs(left)<2);
  };
  const portrait=()=>element('.bookshelf.list')&&grid('.shelf-folders',2);
  const wide=(centered:boolean)=>grid('.bookshelf',4)&&grid('.shelf-folders',3)&&aligned(title,centered)&&aligned(folder,centered);
  if(step==='start'){
    const group={id:'align-group',name:'组',order:0,show:true,enableRefresh:true};
    const book={...newBook('文','txt',[{title:'上',content:'一'},{title:'下',content:'二'}]),id:'align',groups:[group.id],
      offset:.25,bookmarks:[{chapter:0,offset:.5,title:'书签',created:1}]};
    await storage.put('books',book.id,book);
    await storage.put('settings','bookGroups',[group]);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',layout:'list',
      shelfTitleMaxLines:3,shelfGridImmersive:true,shelfLandscapeLayout:{layout:'grid',columns:4},
      shelfFolderLayouts:{portrait:{layout:'grid',columns:2},landscape:{layout:'grid',columns:3}}});
    mount();await wait(()=>portrait()&&aligned(folder,true),'centered folder with book list');
    await openLayout();
    const label=toggle().parentElement!,listTitle=element(title)!;
    if(!toggle().checked||label.offsetWidth<44||label.offsetHeight<44)throw Error('Grid alignment control');
    const align=getComputedStyle(listTitle).textAlign;
    label.click();await wait(()=>!toggle().checked&&aligned(folder,false),'folder at line start');
    if(getComputedStyle(listTitle).textAlign!==align)throw Error('Changed list alignment');
  }else if(step==='landscape'){
    await wait(()=>wide(false),'grid titles at line start');
    Array.from(document.querySelectorAll<HTMLInputElement>('[name="shelf-name"]')).find(n=>n.parentElement?.textContent==='覆盖')!.click();
    await wait(()=>element('.bookshelf.grid[data-immersive]')&&wide(false),'overlay at line start');
    toggle().click();await wait(()=>wide(true),'centered overlay');
    toggle().click();await wait(()=>wide(false),'overlay aligned again');
  }else if(step==='restore'){
    await wait(()=>portrait()&&aligned(folder,false),'split view folder alignment');
    element('.bookshelf-config footer button')!.click();await wait(()=>!element('.bookshelf-config'),'close');
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive());
    await storage.put('settings','reader',{layout:'list',shelfTitleCenter:true});
    await storage.restoreData(backup,['layout']);
    if(!(await storage.settings()).shelfTitleCenter)throw Error('Ignored layout changed title alignment');
    await storage.restoreData(backup);
    mount();await wait(()=>portrait()&&aligned(folder,false),'folder alignment restored from ZIP');
  }else{
    await wait(()=>wide(false),'book alignment after restore');
    root.unmount();mount();await wait(()=>wide(false),'grid titles after restart');
    const prefs=await storage.settings(),book=await storage.get<Book>('books','align');
    if(prefs.shelfTitleCenter||prefs.shelfTitleMaxLines!==3||prefs.shelfName!=='overlay'||!prefs.shelfGridImmersive||
      book?.groups?.[0]!=='align-group'||book.offset!==.25||book.bookmarks[0]?.offset!==.5)throw Error('Grid alignment or reading data changed');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfTitleLines(step:'start'|'landscape'|'restore'|'finish'){
  const slider=()=>document.querySelector<HTMLInputElement>('[aria-label="标题最大行数"]')!;
  const bookName='公开样书长标题'.repeat(24),groupName='书架分组名称'.repeat(22);
  const card='[data-book-id=long-title] ';
  const rows=(selector:string)=>{
    const node=element(selector);
    return node?Math.round(node.getBoundingClientRect().height/parseFloat(getComputedStyle(node).lineHeight)):0;
  };
  const titles=(lines:number)=>{
    const key=element('.bookshelf.grid')?'.book-meta h2':'.shelf-book-name';
    return rows(card+key)===lines&&rows('.shelf-folder-name')===lines;
  };
  const setLines=async(lines:number)=>{
    const input=slider();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,String(lines));
    input.dispatchEvent(new Event('input',{bubbles:true}));
    await wait(()=>slider().value===String(lines)&&titles(lines),'title limit '+lines);
  };
  if(step==='start'){
    const group={id:'group-title',name:groupName,order:0,show:true,enableRefresh:true};
    const book={...newBook(bookName,'txt',[{title:'上',content:'一'},{title:'下',content:'二'}]),
      id:'long-title',groups:[group.id],offset:.25,bookmarks:[{chapter:0,offset:.5,title:'书签',created:1}]};
    await storage.put('books',book.id,book);
    await storage.put('settings','bookGroups',[group]);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',layout:'list',
      shelfProgress:4,shelfLandscapeLayout:{layout:'grid',columns:4},
      shelfFolderLayouts:{portrait:{layout:'compact',columns:2},landscape:{layout:'grid',columns:3}}});
    mount();await wait(()=>element('.bookshelf.list')&&element('.shelf-folders.compact')&&titles(2),'default title lines');
    await openLayout();
    if(slider().value!=='2'||slider().offsetHeight<44||slider().offsetWidth<44)throw Error('Title limit control');
    await setLines(5);
    const badge=element(card+'.shelf-unread')!;
    if(badge.textContent!=='1'||badge.getBoundingClientRect().left<element(card+'.shelf-book-name')!.getBoundingClientRect().right||
      element(card+'.book-open')?.getAttribute('aria-label')!=='阅读 '+bookName||
      !element('[data-shelf-group=group-title]')?.getAttribute('aria-label')?.includes(groupName))throw Error('Long title, label or badge');
  }else if(step==='landscape'){
    await wait(()=>grid('.bookshelf',4)&&grid('.shelf-folders',3)&&titles(5),'landscape title lines');
    await setLines(1);
    await setLines(3);
  }else if(step==='restore'){
    await wait(()=>element('.bookshelf.list')&&element('.shelf-folders.compact')&&titles(3),'split view titles');
    element('.bookshelf-config footer button')!.click();await wait(()=>!element('.bookshelf-config'),'close');
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive());
    await storage.put('settings','reader',{layout:'compact',shelfTitleMaxLines:1});
    await storage.restoreData(backup,['layout']);
    if((await storage.settings()).shelfTitleMaxLines!==1)throw Error('Local title limit changed');
    await storage.restoreData(backup);
    mount();await wait(()=>titles(3),'title limit restored');
  }else{
    await wait(()=>grid('.bookshelf',4)&&titles(3),'title limit after rotation');
    root.unmount();mount();await wait(()=>grid('.shelf-folders',3)&&titles(3),'title limit after restart');
    const book=await storage.get<Book>('books','long-title');
    if(book?.name!==bookName||book.groups?.[0]!=='group-title'||book.offset!==.25||
      book.bookmarks[0]?.offset!==.5||element('.shelf-folder-name')?.textContent!==groupName)throw Error('Title or reading data lost');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfImmersive(step:'start'|'landscape'|'restore'|'finish'){
  const toggle=()=>document.querySelector<HTMLInputElement>('[aria-label="沉浸网格"]');
  const title=(value:string)=>Array.from(document.querySelectorAll<HTMLInputElement>('[name="shelf-name"]')).find(n=>n.parentElement?.textContent===value)!;
  const input=(label:string)=>document.querySelector<HTMLInputElement>('.bookshelf-config [aria-label="'+label+'"]');
  const normal=()=>['.bookshelf .shelf-cover','.shelf-folders .group-cover'].every(s=>element(s)?.offsetWidth===80);
  const flush=(selector:string,cols:number)=>{
    const node=element(selector+'.grid');
    if(!node||!grid(selector,cols))return false;
    const images=node.querySelectorAll<HTMLElement>('.shelf-cover>.cover,.group-cover');
    if(images.length<=cols)return false;
    const first=images[0].getBoundingClientRect(),next=images[1].getBoundingClientRect(),below=images[cols].getBoundingClientRect();
    return first.width>=44&&Math.abs(first.left-node.getBoundingClientRect().left)<1&&
      Math.abs(images[cols-1].getBoundingClientRect().right-node.getBoundingClientRect().right)<1&&
      Math.abs(next.left-first.right-1)<.1&&Math.abs(below.top-first.bottom-1)<.1&&getComputedStyle(images[0]).borderRadius==='0px';
  };
  const portrait=()=>flush('.bookshelf',3)&&flush('.shelf-folders',2);
  const wide=()=>flush('.bookshelf',5)&&flush('.shelf-folders',4);
  if(step==='start'){
    const groups=Array.from({length:6},(_,i)=>({id:'g'+i,name:'示例分组'+i,order:i,show:true,enableRefresh:true}));
    await storage.put('settings','bookGroups',groups);
    for(const group of groups){
      const book={...newBook('示例书'+group.order,'txt',[{title:'正文',content:'示例'}]),id:group.id,groups:[group.id],
        offset:.25,bookmarks:[{chapter:0,offset:.5,title:'书签',created:1}]};
      await storage.put('books',book.id,book);
    }
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',
      layout:'grid',shelfColumns:3,shelfGridCoverWidth:80,shelfMargin:24,shelfProgress:4,
      shelfLandscapeLayout:{layout:'grid',columns:5},shelfFolderLayouts:{portrait:{layout:'grid',columns:2},landscape:{layout:'grid',columns:4}}});
    mount();await wait(normal,'initial fixed widths');
    await openLayout();
    if(toggle())throw Error('Immersive switch shown for standard titles');
    title('覆盖').click();await wait(toggle,'immersive option');
    const label=toggle()!.parentElement!;
    if(toggle()!.checked||label.offsetWidth<44||label.offsetHeight<44)throw Error('Immersive default or touch target');
    toggle()!.click();await wait(portrait,'flush portrait covers');
    if(input('固定封面宽度')||input('书架边距'))throw Error('Inactive controls in immersive grid');
  }else if(step==='landscape'){
    await wait(()=>heading()==='横屏布局'&&wide(),'landscape flush grids');
    title('显示').click();await wait(()=>!toggle()&&normal(),'standard titles restore widths');
    if(input('书架边距')?.value!=='24')throw Error('Margin lost on returning to standard titles');
    title('隐藏').click();await wait(()=>toggle()?.checked&&wide(),'hidden titles keep immersive choice');
    if(element('.bookshelf h2')!.offsetHeight||element('.shelf-folder-name')!.offsetHeight)throw Error('Visible title');
    option('列表').click();
    await wait(()=>element('.bookshelf.list')&&flush('.shelf-folders',4)&&input('书架边距')?.value==='24','independent folder grid');
    option('五列').click();await wait(wide,'landscape book grid');
  }else if(step==='restore'){
    await wait(()=>heading()==='竖屏布局'&&portrait(),'split view flush grids');
    element('.bookshelf-config footer button')!.click();await wait(()=>!element('.bookshelf-config'),'close');
    root.unmount();
    const backup=await readBackupArchive(await createBackupArchive({...defaultContent,covers:false}));
    await storage.put('settings','reader',{layout:'list',shelfGridImmersive:false,shelfGridCoverWidth:48});
    await storage.restoreData(backup,['layout']);
    const kept=await storage.settings();
    if(kept.layout!=='list'||kept.shelfGridImmersive||kept.shelfGridCoverWidth!==48)throw Error('Ignored grid settings changed');
    await storage.restoreData(backup);
    mount();await wait(portrait,'immersive grid restored from ZIP');
  }else{
    await wait(wide,'landscape after restore');
    root.unmount();mount();await wait(wide,'immersive grid after restart');
    await openLayout();
    if(!toggle()?.checked)throw Error('Immersive setting not persisted');
    toggle()!.click();await wait(normal,'turning off restores widths');
    const prefs=await storage.settings(),book=await storage.get<Book>('books','g0');
    if(prefs.shelfGridImmersive||prefs.shelfMargin!==24||prefs.shelfGridCoverWidth!==80||prefs.shelfName!=='hide'||
      book?.groups?.[0]!=='g0'||book.offset!==.25||book.bookmarks[0]?.offset!==.5)throw Error('Grid settings or book changed');
    root.unmount();
  }
  return {passed:true};
}

export async function checkShelfGridSizing(step:'start'|'landscape'|'restore'|'finish'){
  const input=(name:string)=>document.querySelector<HTMLInputElement>(`.bookshelf-config [aria-label="${name}"]`)!;
  const fixedColumns=()=>input('固定列数'),fixedWidth=()=>input('固定封面宽度'),slider=()=>input('网格封面宽度');
  const columns=(selector:string)=>getComputedStyle(element(selector)!).gridTemplateColumns.split(' ').length;
  const width=(selector:string)=>element(selector)?.getBoundingClientRect().width??0;
  const covers=(value:number)=>['.bookshelf.grid .shelf-cover','.shelf-folders.grid .group-cover']
    .every(selector=>Math.abs(width(selector)-value)<1);
  const wide=()=>covers(96)&&columns('.bookshelf')>=6&&columns('.shelf-folders')>=6;
  if(step==='start'){
    const groups=Array.from({length:6},(_,i)=>({id:'grid'+i,name:'示例组'+i,order:i,show:true,enableRefresh:true}));
    for(const group of groups){
      const book={...newBook('示例书'+group.order,'txt',[{title:'一',content:'正文'}]),id:group.id,offset:.25,groups:[group.id]};
      await storage.put('books',book.id,book);
    }
    await storage.put('settings','bookGroups',groups);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',layout:'grid',shelfColumns:2,shelfSort:'name'});
    mount();
    await wait(()=>grid('.bookshelf',2)&&grid('.shelf-folders',2)&&covers(120),'default grid cover width');
    await openLayout();
    if(!fixedColumns().checked||!fixedWidth().checked||slider().value!=='120')throw Error('Grid sizing defaults');
    for(const control of [fixedColumns().parentElement!,fixedWidth().parentElement!,slider()]){
      if(control.offsetWidth<44||control.offsetHeight<44)throw Error('Grid sizing touch target');
    }
    input('横屏使用独立布局').click();
    await wait(()=>heading()==='竖屏布局','grid portrait');
    folderToggle().click();await wait(()=>folderChoice()?.value==='2','copy grid');
    chooseFolder('3');await wait(()=>grid('.shelf-folders',3),'three portrait folders');
    fixedWidth().click();
    await wait(()=>!slider()&&width('.shelf-cover')>120&&grid('.bookshelf',2),'fill column');
    fixedColumns().click();
    await wait(()=>fixedWidth().checked&&slider()?.value==='120'&&option('网格')?.checked,'automatic columns');
    const range=slider();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(range,'96');
    range.dispatchEvent(new Event('input',{bubbles:true}));
    await wait(()=>covers(96)&&grid('.bookshelf',3)&&grid('.shelf-folders',3),'adaptive portrait covers');
  }else if(step==='landscape'){
    await wait(()=>heading()==='横屏布局'&&wide(),'more columns on wide view');
    fixedColumns().click();
    await wait(()=>option('两列')?.checked&&grid('.bookshelf',2)&&grid('.shelf-folders',2),'saved landscape columns');
    option('四列').click();await wait(()=>grid('.bookshelf',4),'four landscape books');
    chooseFolder('5');await wait(()=>grid('.shelf-folders',5),'five landscape folders');
    fixedColumns().click();await wait(wide,'adaptive after changing counts');
    option('列表').click();
    await wait(()=>element('.bookshelf.list')&&slider()?.value==='96','independent folder grid');
    option('网格').click();await wait(wide,'return to adaptive grid');
  }else if(step==='restore'){
    await wait(()=>heading()==='竖屏布局'&&grid('.bookshelf',4)&&grid('.shelf-folders',4)&&covers(96),'split view covers');
    fixedColumns().click();
    await wait(()=>grid('.bookshelf',2)&&grid('.shelf-folders',3)&&covers(96),'saved portrait counts');
    fixedColumns().click();await wait(()=>grid('.bookshelf',4),'adaptive portrait');
    element('.bookshelf-config footer button')!.click();await wait(()=>!element('.bookshelf-config'),'close');
    root.unmount();
    const snapshot=await readBackupArchive(await createBackupArchive());
    await storage.put('settings','reader',{layout:'grid',shelfGridSizing:'fill',shelfGridCoverWidth:150});
    await storage.restoreData(snapshot,['layout']);
    const kept=await storage.settings();
    if(kept.shelfGridSizing!=='fill'||kept.shelfGridCoverWidth!==150)throw Error('Ignored grid sizing was overwritten');
    await storage.restoreData(snapshot);
    const saved=await storage.settings();
    if(saved.shelfGridSizing!=='adaptive'||saved.shelfGridCoverWidth!==96||saved.shelfColumns!==2||
      saved.shelfLandscapeLayout?.columns!==4||saved.shelfFolderLayouts?.portrait.columns!==3||
      saved.shelfFolderLayouts.landscape.columns!==5)throw Error('Grid sizing or columns lost in ZIP');
    mount();await wait(()=>grid('.bookshelf',4)&&grid('.shelf-folders',4)&&covers(96),'adaptive after restore');
  }else{
    await wait(wide,'landscape after grid restore');
    root.unmount();mount();await wait(wide,'adaptive after restart');
    await openLayout();
    fixedWidth().click();
    await wait(()=>fixedColumns().checked&&!slider()&&grid('.bookshelf',4)&&grid('.shelf-folders',5),'fill restores fixed counts');
    fixedWidth().click();await wait(()=>covers(96),'previous cover width');
    const book=await storage.get<Book>('books','grid0');
    if(book?.offset!==.25||book.groups?.[0]!=='grid0')throw Error('Grid sizing changed the book');
    root.unmount();
  }
  return {passed:true};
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
