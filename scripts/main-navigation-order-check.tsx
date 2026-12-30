import {createRoot} from 'react-dom/client';
import App from '../src/App';
import * as storage from '../src/storage';
import {prepareNavigationIcon} from '../src/navigation-icons';
import {zipSync,unzipSync} from 'fflate';
import {browserZipSource} from '../src/local-zip-picker';
import {importIconPack} from '../src/navigation-icon-pack-import';
import {saveIconPack,buildIconPackArchive} from '../src/navigation-icon-packs';
import {newBook} from '../src/model';

function navigationFixture(){
  const host=document.getElementById('root')!,root=createRoot(host);
  const item=(label:string)=>host.querySelector<HTMLButtonElement>('[aria-label="'+label+'"]')!;
  const tabs=()=>Array.from(host.querySelectorAll('.bottom-nav button'),el=>el.getAttribute('aria-label')).join('');
  const active=()=>host.querySelector('.bottom-nav [aria-current]')?.getAttribute('aria-label');
  const wait=async(check:()=>unknown,message:string)=>{
    const end=Date.now()+6000;
    while(!check()){
      if(Date.now()>end)throw Error('Navigation: '+message+' ('+tabs()+')');
      await new Promise(resolve=>setTimeout(resolve,20));
    }
  };
  const settings=async()=>{
    Array.from(host.querySelectorAll<HTMLButtonElement>('.my-page button')).find(b=>b.textContent?.includes('主界面设置'))!.click();
    await wait(()=>item('上移我的'),'settings');
  };
  const toggle=()=>Array.from(host.querySelectorAll('.main-navigation-body label')).find(n=>n.textContent==='显示发现')!.querySelector('input')!.click();
  return {host,root,item,tabs,active,settings,toggle,wait};
}

export async function checkMainNavigationOrder(){
  const {host,root,item,tabs,active,settings,toggle,wait}=navigationFixture();
  try{
    await storage.put('settings','reader',{welcomeShowTime:0,startPage:'profile'});
    root.render(<App key={1}/>);
    await wait(()=>active()==='我的','initial page');
    if(tabs()!=='书架发现订阅我的')throw Error('Default order');
    await settings();
    for(const row of host.querySelectorAll<HTMLElement>('.navigation-order .icon-button,.navigation-order .nav-grip')){
      if(row.offsetHeight<44||row.offsetWidth<44)throw Error('Navigation touch size');
    }
    item('上移我的').click();
    await wait(()=>tabs()==='书架发现我的订阅','move up');
    toggle();
    await wait(()=>tabs()==='书架我的订阅','hide');
    item('上移发现').click();
    await wait(()=>item('上移发现').disabled,'move hidden tab');
    toggle();
    await wait(()=>tabs()==='发现书架我的订阅','show again');
    if(active()!=='我的'||item('启动页面').value!=='profile')throw Error('Current page changed');
    const start=host.querySelector<HTMLSelectElement>('select[aria-label="启动页面"]')!;
    start.value='discover';start.dispatchEvent(new Event('change',{bubbles:true}));
    await wait(()=>start.value==='discover','launch setting');
    toggle();
    await wait(()=>tabs()==='书架我的订阅','hide launch page');
    const saved=await storage.settings();
    if(saved.startPage!=='discover'||saved.showDiscovery||saved.navigationOrder.join()!=='discover,books,profile,subscriptions')throw Error('Persist order');
    root.render(<App key={2}/>);
    await wait(()=>!host.querySelector('.welcome-screen')&&tabs()==='书架我的订阅'&&active()==='书架','fallback');
    item('我的').click();
    await wait(()=>active()==='我的','profile');
    await settings();toggle();
    await wait(()=>tabs()==='发现书架我的订阅','restore hidden route');
    await storage.settings();
    root.render(<App key={3}/>);
    await wait(()=>active()==='发现'&&tabs()==='发现书架我的订阅','launch restored page');
    window.dispatchEvent(new Event('legado-back',{cancelable:true}));
    await wait(()=>active()==='书架','back to books');
    return {passed:true};
  }finally{root.unmount();}
}

async function swipeMain(target:Element,dx:number,claimed=true,step=1){
  await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
  for(const [type,offset] of [['touchstart',0],['touchmove',dx/2],['touchend',dx]] as const){
    const point={clientX:175+offset,clientY:200,identifier:1};
    const event=Object.assign(new Event(type,{bubbles:true,cancelable:true}),{
      touches:type==='touchend'?[]:[point],changedTouches:[point],
    });
    target.dispatchEvent(event);
    if(type!=='touchstart'&&event.defaultPrevented!==claimed){
      throw Error('Swipe '+step+' '+type+': expected defaultPrevented='+claimed+', got '+event.defaultPrevented);
    }
  }
}

export async function checkMainNavigationTransition(){
  const {host,root,active,wait,item}=navigationFixture();
  const doc=document.documentElement;
  const animating=()=>doc.dataset.navigationTransition;
  const dialog=(name:string)=>host.querySelector('.activity-page[aria-label="'+name+'"]');
  const open=(label:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('button.setting-row'))
    .find(button=>button.textContent?.startsWith(label))!.click();
  const choose=(value:string)=>{
    const select=host.querySelector<HTMLSelectElement>('select[aria-label="导航动画"]')!;
    select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));
  };
  const back=()=>window.dispatchEvent(new Event('legado-back',{cancelable:true}));
  const settle=async(check:()=>unknown,label:string)=>wait(()=>check()&&!animating(),label);
  const animated=typeof document.startViewTransition==='function'&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&!document.hidden;
  const checkMotion=async(mode:string,direction:'forward'|'back',check:()=>unknown)=>{
    if(animated){
      const name=mode+'-'+direction;
      if(animating()!==name)throw Error('Expected '+name+', got '+animating());
      const target=direction==='forward'?'new':'old';
      const expected=direction==='forward'||mode==='miuix'?'nav-enter':mode==='scale'?'nav-scale-away':'nav-shrink';
      await wait(()=>getComputedStyle(doc,'::view-transition-'+target+'(root)').animationName.includes(expected)||
        document.getAnimations().some(a=>a instanceof CSSAnimation&&a.animationName===expected),name+' '+expected);
    }
    await settle(check,mode+' '+direction);
  };
  try{
    await storage.put('settings','reader',{startPage:'profile',welcomeShowTime:0});
    root.render(<App key={1}/>);
    await wait(()=>active()==='我的'&&!host.querySelector('.welcome-screen'),'profile ready');
    open('主题设置');await checkMotion('default','forward',()=>item('导航动画'));
    const select=host.querySelector<HTMLSelectElement>('select[aria-label="导航动画"]')!;
    if(select.value!=='default')throw Error('Initial transition: '+select.value);
    const choices=Array.from(select.options,o=>o.text).join();
    if(choices!=='默认,Miuix,缩放')throw Error('Transition choices: '+choices);
    if(select.offsetHeight<44||select.offsetWidth<44)throw Error('Transition size: '+select.offsetWidth+'x'+select.offsetHeight);
    choose('miuix');await wait(()=>select.value==='miuix','select miuix');
    const backup=await storage.backup();
    open('启动界面样式');await checkMotion('miuix','forward',()=>dialog('启动界面样式'));
    back();await checkMotion('miuix','back',()=>item('导航动画')?.value==='miuix');
    choose('scale');await wait(()=>item('导航动画').value==='scale','select scale');
    open('主题配置');await wait(()=>host.querySelector('.center-dialog'),'theme dialog');
    if(animating())throw Error('Dialog ran a page animation');
    back();await wait(()=>!host.querySelector('.center-dialog'),'dialog closed');
    back();await checkMotion('scale','back',()=>!dialog('主题设置')&&active()==='我的');
    open('主题设置');await checkMotion('scale','forward',()=>item('导航动画')?.value==='scale');
    if((await storage.settings()).navigationAnimation!=='scale')throw Error('Not saved');
    await storage.restore(backup);
    root.render(<App key={2}/>);
    await settle(()=>active()==='我的'&&!host.querySelector('.welcome-screen')&&!dialog('主题设置'),'restore');
    open('主题设置');await checkMotion('miuix','forward',()=>item('导航动画')?.value==='miuix');
    choose('default');await wait(()=>item('导航动画').value==='default','select default');
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    await checkMotion('default','back',()=>!dialog('主题设置'));
    open('关于');open('主题设置');
    await settle(()=>dialog('主题设置')&&!dialog('关于阅读'),'latest action wins');
    back();await settle(()=>!dialog('主题设置'),'finish back');
    open('关于');if(!animated)await wait(()=>dialog('关于阅读'),'direct open');back();
    await settle(()=>!host.querySelector('.activity-page')&&active()==='我的','immediate back');
    await storage.put('settings','reader',{startPage:'profile',welcomeShowTime:0,themeMode:'eink',navigationAnimation:'scale'});
    root.render(<App key={3}/>);
    await wait(()=>doc.dataset.eink==='true'&&active()==='我的'&&!host.querySelector('.welcome-screen'),'eink');
    open('主题设置');if(animating())throw Error('Motion on e-ink');
    await wait(()=>item('导航动画')?.value==='scale','eink retains choice');
    back();if(animating())throw Error('Motion on e-ink return');
    await settle(()=>!dialog('主题设置'),'eink return');
    return {passed:true};
  }finally{root.unmount();}
}

export async function checkFloatingBottomBar(){
  const {host,root,item,tabs,active,wait}=navigationFixture();
  const bar=()=>host.querySelector<HTMLElement>('.bottom-nav')!;
  const floating=()=>bar()&&getComputedStyle(bar()).position==='absolute';
  const toggle=()=>host.querySelector<HTMLInputElement>('input[aria-label="悬浮底栏"]')!;
  const theme=async()=>{
    Array.from(host.querySelectorAll<HTMLButtonElement>('.my-page button')).find(b=>b.textContent?.startsWith('主题设置'))!.click();
    await wait(()=>toggle()&&!document.documentElement.dataset.navigationTransition,'theme');
  };
  const close=async()=>{
    window.dispatchEvent(new Event('legado-back',{cancelable:true}));
    await wait(()=>!toggle()&&!document.documentElement.dataset.navigationTransition,'close theme');
  };
  const ready=()=>active()==='我的'&&tabs()==='我的书架订阅'&&!host.querySelector('.welcome-screen');
  try{
    const book={...newBook('公开样书','txt',[{title:'一',content:'原文'}]),id:'floating-book'};
    const canvas=document.createElement('canvas');canvas.width=canvas.height=24;
    canvas.getContext('2d')!.fillRect(0,0,24,24);
    const icon=canvas.toDataURL();
    await storage.put('books',book.id,book);
    await storage.put('settings','bookGroups',[]);
    await storage.put('settings','reader',{welcomeShowTime:0,startPage:'profile',showDiscovery:false,
      navigationOrder:['profile','books','discover','subscriptions'],navigationLabels:'selected',navigationIcons:{books:{selected:icon}}});
    root.render(<App key={1}/>);await wait(ready,'initial tabs');await theme();
    if(floating()||toggle().checked||toggle().closest('label')!.offsetHeight<44)throw Error('Default or switch row size');
    toggle().click();await wait(floating,'floating on');
    item('显示导航栏').click();await wait(()=>!bar()&&item('切换主页面'),'hide bar');
    if(!toggle().checked||!(await storage.settings()).floatingBottomBar)throw Error('Lost floating preference');
    item('显示导航栏').click();await wait(floating,'show bar again');await close();
    const backup=await storage.backup(),previous=bar();
    root.render(<App key={2}/>);await wait(()=>bar()!==previous&&ready()&&floating(),'floating after restart');
    if(bar().offsetHeight!==64||[...bar().querySelectorAll('button')].some(b=>b.offsetHeight<44||b.offsetWidth<44))
      throw Error('Floating bar or button size');
    item('书架').click();
    await wait(()=>active()==='书架'&&item('书架')?.querySelector('img')?.naturalWidth===24,'custom icon');
    await swipeMain(host.querySelector('main')!,-110);
    await wait(()=>active()==='订阅'&&bar().querySelector('.nav-label')?.textContent==='订阅','swipe and label');
    item('我的').click();await wait(ready,'return');await theme();
    toggle().click();await wait(()=>bar()&&!floating(),'classic bar');await close();
    if((await storage.settings()).floatingBottomBar)throw Error('Classic bar not saved');
    await storage.restore(backup);
    root.render(<App key={3}/>);await wait(()=>ready()&&floating(),'restore capsule');
    if(!(await storage.all<typeof book>('books')).some(row=>row.id===book.id&&row.chapters[0].content==='原文'))throw Error('Book changed');
    return {passed:true};
  }finally{root.unmount();}
}

export async function checkBottomNavigationVisibility(){
  const {host,root,item,tabs,active,wait}=navigationFixture();
  const hidden=()=>!host.querySelector('.bottom-nav')&&item('切换主页面');
  const current=()=>host.querySelector('main')?.getAttribute('aria-label');
  const close=()=>window.dispatchEvent(new Event('legado-back',{cancelable:true}));
  const openTheme=async()=>{
    Array.from(host.querySelectorAll<HTMLButtonElement>('.my-page button')).find(b=>b.textContent?.includes('主题设置'))!.click();
    await wait(()=>item('显示导航栏'),'theme switch');
  };
  const picker=()=>host.querySelector('.main-page-picker');
  const choose=async(name:string)=>{
    item('切换主页面').click();
    await wait(picker,'page picker');
    const choices=Array.from(picker()!.querySelectorAll('button'));
    if(choices.map(b=>b.textContent).join()!=='我的,书架,订阅'||picker()!.querySelector('[aria-current]')?.textContent!==current())throw Error('Page list');
    choices.find(b=>b.textContent===name)!.click();
    await wait(()=>current()===name&&!picker(),'select '+name);
  };
  try{
    const book={...newBook('公开样本','txt',[{title:'第一章',content:'正文'}]),id:'public-navigation'};
    await storage.put('books',book.id,book);
    await storage.put('settings','reader',{welcomeShowTime:0,startPage:'profile',showDiscovery:false,
      navigationOrder:['profile','books','discover','subscriptions'],navigationLabels:'selected'});
    root.render(<App key={1}/>);
    await wait(()=>active()==='我的'&&!host.querySelector('.welcome-screen'),'default bar');
    await openTheme();item('显示导航栏').click();await wait(hidden,'hide bar');close();
    await wait(()=>!item('显示导航栏')&&current()==='我的','stay on current page');
    const snapshot=await storage.backup();
    if(JSON.parse(snapshot).settings.showBottomNavigation!==false)throw Error('Persist hidden bar');
    await choose('订阅');close();
    await wait(()=>current()==='书架','back to shelf');
    await choose('我的');await openTheme();item('显示导航栏').click();
    await wait(()=>active()==='我的'&&tabs()==='我的书架订阅'&&!item('切换主页面'),'show bar');
    await storage.settings();
    await storage.restore(snapshot);
    root.render(<App key={2}/>);
    await wait(()=>hidden()&&current()==='我的'&&!host.querySelector('.welcome-screen'),'hidden after restore');
    await swipeMain(host.querySelector('main')!,-110);
    await wait(()=>current()==='书架'&&hidden(),'swipe with no bar');
    await choose('我的');await openTheme();item('显示导航栏').click();
    await wait(()=>active()==='我的'&&host.querySelector('.bottom-nav .nav-label')?.textContent==='我的','restore access');
    if(!(await storage.all<typeof book>('books')).some(row=>row.id===book.id&&row.chapters[0].content==='正文'))throw Error('Book changed');
    return {passed:true};
  }finally{root.unmount();}
}

export async function checkMainPageSwipe(){
  const {host,root,item,tabs,active,settings,wait}=navigationFixture();
  const back=()=>window.dispatchEvent(new Event('legado-back',{cancelable:true}));
  const selected=()=>host.querySelector('.shelf-tabs [aria-selected=true]')?.textContent;
  const shelfReady=()=>selected()==='全部'&&tabs()==='我的书架订阅'&&!host.querySelector('.welcome-screen');
  let step=0;
  const swipe=(dx:number,claimed=true,target:Element=host.querySelector('main')!)=>swipeMain(target,dx,claimed,++step);
  try{
    const groups=['甲','隐藏','空','乙'].map((name,order)=>({id:'public-'+order,order,name,enableRefresh:true,show:order!==1}));
    const book={...newBook('公开样书','txt',[{title:'第一章',content:'公开正文'}]),id:'public-swipe',groups:['public-0','public-3']};
    const prefs={welcomeShowTime:0,showDiscovery:false,showRss:true,startPage:'books',navigationLabels:'selected',
      navigationOrder:['profile','books','discover','subscriptions'],shelfHideEmptyGroups:true,shelfGroupStyle:'tabs'};
    await storage.put('settings','reader',prefs);await storage.put('settings','bookGroups',groups);await storage.put('books',book.id,book);
    const snapshot=await storage.backup();
    root.render(<App key={1}/>);
    await wait(shelfReady,'swipe startup');
    await swipe(-110,true,host.querySelector('.book-open')!);await wait(()=>selected()==='甲','next shelf group');
    await swipe(-110);await wait(()=>selected()==='乙','skip hidden and empty');
    await swipe(-110);await wait(()=>active()==='订阅'&&item('订阅分组'),'next visible tab');
    if(host.querySelector('.bottom-nav .nav-label')?.textContent!=='订阅')throw Error('Swipe label');
    await swipe(110,false,item('订阅分组'));await swipe(-110);
    if(active()!=='订阅')throw Error('End wrapped');
    back();await wait(()=>selected()==='乙','return to shelf');
    await swipe(110);await wait(()=>selected()==='甲','previous group');
    await swipe(110);await wait(()=>selected()==='全部','shelf start');
    await swipe(110);await wait(()=>active()==='我的','custom first tab');
    await settings();await swipe(-110,false);
    if(active()!=='我的')throw Error('Swiped behind settings');
    back();await wait(()=>!item('上移我的'),'close settings');
    await storage.put('settings','reader',{...prefs,shelfGroupStyle:'folder'});
    root.render(<App key={2}/>);
    await wait(()=>item('打开分组 甲，1 本书')&&!host.querySelector('.welcome-screen'),'folder root');
    item('打开分组 甲，1 本书').click();await wait(()=>item('返回书架文件夹'),'open folder');
    await swipe(-110);await wait(()=>item('返回书架文件夹')?.textContent==='乙','adjacent folder');
    back();await wait(()=>document.activeElement===item('打开分组 甲，1 本书'),'original folder focus');
    await swipe(-110);await wait(()=>active()==='订阅','folder root passes swipe');
    await storage.restore(snapshot);root.render(<App key={3}/>);
    await wait(shelfReady,'restored tabs');
    await swipe(-110);await wait(()=>selected()==='甲','restored group');
    const saved=await storage.all<typeof book>('books');
    if(!saved.some(row=>row.id===book.id&&row.groups?.join()===book.groups.join()&&row.chapters[0].content==='公开正文'))throw Error('Book changed');
    return {passed:true};
  }finally{root.unmount();}
}

export async function checkMainNavigationIcons(){
  const {host,root,item,active,settings,toggle,wait}=navigationFixture();
  const back=()=>window.dispatchEvent(new Event('legado-back',{cancelable:true}));
  const picture=(name:string)=>item(name)?.querySelector('img');
  const canvas=document.createElement('canvas');
  canvas.width=256;canvas.height=128;
  const ctx=canvas.getContext('2d')!;
  const thumbnail=async(color:string)=>{
    ctx.fillStyle=color;ctx.fillRect(0,0,canvas.width,canvas.height);
    const bytes=Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0));
    return prepareNavigationIcon(bytes,new AbortController().signal);
  };
  try{
    const normal=await thumbnail('#573c42'),selected=await thumbnail('#cb4932');
    await storage.put('settings','reader',{welcomeShowTime:0,startPage:'profile',navigationLabels:'labeled',
      navigationIcons:{profile:{normal,selected},discover:{selected},books:{normal}}});
    const backup=await storage.backup();
    root.render(<App key={1}/>);
    await wait(()=>active()==='我的'&&picture('我的')?.naturalWidth===120&&picture('发现')?.naturalWidth,'loaded');
    if(picture('我的')?.naturalHeight!==60||picture('我的')?.src!==selected||
      getComputedStyle(picture('发现')!).opacity!=='0.4')throw Error('Icon fit or fallback');
    item('发现').click();
    await wait(()=>active()==='发现'&&picture('我的')?.src===normal,'switch');
    if(getComputedStyle(picture('发现')!).opacity!=='1')throw Error('Selected icon opacity');
    item('我的').click();
    await wait(()=>active()==='我的','settings page');
    await settings();toggle();
    await wait(()=>!item('发现'),'hidden');
    item('导航栏图标').click();
    await wait(()=>item('编辑发现已选中图标'),'hidden icon');
    const buttons=host.querySelectorAll<HTMLButtonElement>('.nav-icon-row button');
    if(buttons.length!==8||[...buttons].some(b=>b.offsetWidth<44||b.offsetHeight<44))throw Error('Icon slots');
    item('编辑我的已选中图标').click();
    await wait(()=>host.querySelector('.nav-icon-actions'),'actions');
    Array.from(host.querySelectorAll<HTMLButtonElement>('.nav-icon-actions button')).find(b=>b.textContent==='删除图标')!.click();
    await wait(()=>picture('我的')?.src===normal&&item('添加我的已选中图标'),'remove one state');
    back();
    await wait(()=>!host.querySelector('.nav-icon-body')&&item('上移发现'),'back to settings');
    const saved=await storage.settings();
    if(saved.navigationIcons.profile?.selected||saved.navigationIcons.discover?.selected!==selected)throw Error('Unrelated icon changed');
    await storage.restore(backup);
    root.render(<App key={2}/>);
    await wait(()=>!host.querySelector('.main-navigation-body')&&picture('我的')?.src===selected&&picture('发现')?.naturalWidth,'restored icons');
    back();await wait(()=>active()==='书架'&&picture('书架')?.src===normal,'books');
    return {passed:true};
  }finally{root.unmount();}
}

export async function checkNavigationIconPacks(){
  const {host,root,item,active,wait}=navigationFixture();
  const back=()=>window.dispatchEvent(new Event('legado-back',{cancelable:true}));
  const action=(label:string)=>[...host.querySelectorAll<HTMLButtonElement>('.icon-packs button')].find(b=>b.textContent===label);
  const main=()=>host.querySelector<HTMLImageElement>('.bottom-nav [aria-label="我的"] img');
  const image=(color:string)=>{
    const canvas=document.createElement('canvas');canvas.width=300;canvas.height=150;
    const ctx=canvas.getContext('2d')!;ctx.fillStyle=color;ctx.fillRect(0,0,300,150);
    return Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0));
  };
  try{
    const signal=new AbortController().signal,personal=await prepareNavigationIcon(image('#334457'),signal);
    const zip=zipSync({'子目录/SETTINGS_SELECTED.PNG':image('#ac5421'),'任意.png':image('#7566aa')});
    const file=new File([zip as BlobPart],'桔色.zip',{type:'application/zip'});
    const draft=await importIconPack(browserZipSource(file),signal,()=>{});
    const selected=draft.icons.profile?.selected;
    if(!selected||selected===personal||draft.images.length!==2)throw Error('Pack prefill');
    const packs=saveIconPack({items:[],active:null},draft);
    const files=unzipSync(buildIconPackArchive(packs.items[0]));
    if(Object.keys(files).join()!=='settings_selected.png')throw Error('Unused image exported');
    await storage.put('settings','reader',{welcomeShowTime:0,startPage:'profile',navigationIconPacks:packs,navigationIcons:{profile:{normal:personal}}});
    root.render(<App key={1}/>);
    await wait(()=>active()==='我的'&&main()?.naturalWidth===120&&main()?.src===selected,'load pack');
    const open=async()=>{
      [...host.querySelectorAll<HTMLButtonElement>('.my-page button')].find(b=>b.textContent?.includes('主题设置'))!.click();
      await wait(()=>item('底栏图集'),'theme menu');item('底栏图集').click();
      await wait(()=>item('使用桔色'),'packs');
    };
    await open();
    item('使用内置图标').click();await wait(()=>!main()&&!item('使用个人图标').disabled,'builtin');
    item('使用个人图标').click();await wait(()=>main()?.src===personal&&!item('使用桔色').disabled,'personal');
    item('使用桔色').click();await wait(()=>main()?.src===selected&&!item('管理桔色').disabled,'activate');
    item('管理桔色').click();await wait(()=>action('编辑图集'),'edit');
    action('编辑图集')!.click();await wait(()=>item('分配发现未选中图标'),'assignment');
    item('分配发现未选中图标').click();await wait(()=>item('选择 settings_selected.png'),'palette');
    for(const button of host.querySelectorAll<HTMLButtonElement>('.icon-packs button')){
      if(button.offsetWidth<44||button.offsetHeight<44)throw Error('Pack touch size: '+button.getAttribute('aria-label'));
    }
    item('选择 settings_selected.png').click();await wait(()=>!host.querySelector('.pack-palette'),'assigned');
    action('保存图集')!.click();
    await wait(()=>!host.querySelector('.pack-editor')&&item('发现')?.querySelector('img')?.src===selected,'saved');
    const backup=await storage.backup();
    item('管理桔色').click();await wait(()=>action('删除图集'),'delete');
    action('删除图集')!.click();await wait(()=>action('确认删除'),'confirm');
    back();await wait(()=>!action('确认删除')&&item('管理桔色'),'cancelled');
    item('管理桔色').click();await wait(()=>action('删除图集'),'delete again');
    action('删除图集')!.click();await wait(()=>action('确认删除'),'confirm again');action('确认删除')!.click();
    await wait(()=>!item('使用桔色')&&main()?.src===personal,'delete and fall back');
    if((await storage.settings()).navigationIconPacks.items.length)throw Error('Deleted pack persisted');
    await storage.restore(backup);root.render(<App key={2}/>);
    await wait(()=>main()?.src===selected&&item('发现')?.querySelector('img')?.src===selected&&!item('底栏图集'),'restore pack');
    return {passed:true};
  }finally{root.unmount();}
}

export async function checkMainNavigationLabels(){
  const {host,root,item,active,settings,toggle,wait}=navigationFixture();
  const labels=()=>Array.from(host.querySelectorAll('.bottom-nav .nav-label'),el=>el.textContent).join('');
  const choose=async(value:string,expected:string)=>{
    const select=host.querySelector<HTMLSelectElement>('[aria-label="导航栏标签显示方式"]')!;
    select.value=value;select.dispatchEvent(new Event('change',{bubbles:true}));
    await wait(()=>labels()===expected,'labels: '+value);
    if((await storage.settings()).navigationLabels!==value)throw Error('Label mode not saved');
  };
  try{
    await storage.put('settings','reader',{welcomeShowTime:0,startPage:'profile',navigationOrder:['profile','discover','books','subscriptions']});
    root.render(<App key={1}/>);
    await wait(()=>active()==='我的','initial tab');
    if(labels())throw Error('Expected icons only');
    await settings();
    await choose('labeled','我的发现书架订阅');
    for(const el of host.querySelectorAll<HTMLElement>('.bottom-nav button')){
      const caption=el.querySelector<HTMLElement>('.nav-label')!;
      if(el.offsetHeight<44||el.offsetWidth<44||!caption.offsetHeight||caption.textContent!==el.getAttribute('aria-label'))throw Error('Label or button size');
    }
    toggle();
    await wait(()=>labels()==='我的书架订阅','hidden tab');
    await choose('auto','我的');
    await choose('unlabeled','');
    await choose('selected','我的');
    root.render(<App key={2}/>);
    await wait(()=>!host.querySelector('.main-navigation-body')&&active()==='我的'&&labels()==='我的','reload');
    item('订阅').click();
    await wait(()=>active()==='订阅'&&labels()==='订阅','select tab');
    window.dispatchEvent(new Event('legado-back',{cancelable:true}));
    await wait(()=>active()==='书架'&&labels()==='书架','back');
    return {passed:true};
  }finally{root.unmount();}
}
