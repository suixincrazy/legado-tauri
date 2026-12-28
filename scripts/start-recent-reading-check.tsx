import {createRoot} from 'react-dom/client';
import App from '../src/App';
import {newBook} from '../src/model';
import * as storage from '../src/storage';

export async function checkStartRecentReading(){
  const container=document.getElementById('root')!;
  const show=(key:number)=>root.render(<App key={key}/>);
  const find=(q:string)=>container.querySelector<HTMLElement>(q);
  const wait=async(test:()=>unknown,what:string)=>{
    const end=Date.now()+6000;
    while(!test()){
      if(Date.now()>end)throw Error('Launch: '+what);
      await new Promise(resolve=>setTimeout(resolve,20));
    }
  };
  const root=createRoot(container);
  const book={...newBook('同名示例','txt',[{title:'第一章',content:'开头'},{title:'上次读到的章节',content:'续读的正文。'}]),id:'resume',lastRead:50,chapter:1};
  const other={...book,id:'older',pinned:true,lastRead:30,chapters:[book.chapters[0],{title:'其他副本',content:'另一册'}]};
  const settings={welcomeShowTime:0,readingRecordEnabled:false,startPage:'profile',pageMode:'scroll'};
  const switchSelector='[aria-label="自动跳转最近阅读"]';
  const back=()=>window.dispatchEvent(new Event('legado-back',{cancelable:true}));
  try{
    for(const item of [other,book])await storage.put('books',item.id,item);
    await storage.put('settings','reader',settings);
    show(1);
    await wait(()=>find('.my-page'),'profile');
    const button=Array.from(container.querySelectorAll('button')).find(el=>el.textContent?.includes('主界面设置'))!;
    button.click();
    await wait(()=>find(switchSelector),'switch');
    const toggle=find(switchSelector) as HTMLInputElement;
    if(toggle.checked||toggle.closest('label')!.offsetHeight<44)throw Error('Launch switch default or touch area');
    toggle.click();
    await wait(()=>toggle.checked,'enabled');
    const saved=await storage.settings();
    if(!saved.startRecentReading||saved.shelfShowRecentReading||find('.reader'))throw Error('Launch switch independence');
    show(2);
    await wait(()=>find('.reader .chapter-body p')?.textContent?.includes('续读的正文。'),'current copy');
    if(!find('.reader-toolbar [aria-label="返回我的"]')||find('.reader h1')?.textContent!=='上次读到的章节')throw Error('Launch chapter or back');
    back();
    await wait(()=>!find('.reader')&&find('.my-page'),'back');
    const theme=find('[aria-label="主题模式"]') as HTMLSelectElement;
    theme.value='night';theme.dispatchEvent(new Event('change',{bubbles:true}));
    await wait(()=>document.documentElement.dataset.theme==='dark','theme');
    if(find('.reader'))throw Error('Theme reopened the reader');
    await storage.put('books',book.id,{...book,lastRead:100,chapter:0,chapters:[]});
    await storage.put('settings','reader',{...saved,startPage:'discover',showDiscovery:false});
    show(3);
    await wait(()=>find('[data-book-id="resume"]')&&!find('.welcome-screen'),'home fallback');
    if(find('.reader,.busy,[role=dialog]')||!find('.bottom-nav [aria-current][aria-label="书架"]'))throw Error('Unexpected launch after missing chapter');
    return {passed:true};
  }finally{root.unmount();}
}
