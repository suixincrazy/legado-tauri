import {createRoot,type Root} from 'react-dom/client';
import App from '../src/App';
import {createBackupArchive,readBackupArchive} from '../src/backup-archive';
import {newBook,type Book} from '../src/model';
import * as storage from '../src/storage';

const id='public-reader-underline',title='第二章 看潮',offset=.375,color='#196fa3';
const lines=Array.from({length:64},(_,i)=>'岸边第'+(i+1)+'盏灯亮了，潮水漫过石阶。');
const content=lines.join('\n'),phrase='潮水',start=title.length+1+content.indexOf(phrase);
const mark={time:1,bookUrl:id,bookName:'公开读本',bookAuthor:'作者甲',chapterIndex:1,chapterName:title,chapterUrl:'',
  layoutTitleLength:title.length+1,chapterPos:start,chapterPosEnd:start+phrase.length,bookText:phrase,note:'观潮',
  style:JSON.stringify({fill:0x80fff176,underline:{kind:'DOTTED',color:0xffac2435,width:1,distance:1}})};
const dialog='[role="dialog"][aria-label="文字下划线"]';
const find=(selector:string)=>document.querySelector<HTMLElement>(selector);
const mode=()=>document.querySelector<HTMLSelectElement>(dialog+' select[aria-label="下划线样式"]')!;
const input=(name:string)=>document.querySelector<HTMLInputElement>(dialog+' input[aria-label="'+name+'"]')!;
let root:Root;

async function wait(test:()=>unknown,what:string){
  const end=Date.now()+6000;
  while(!test()){
    if(Date.now()>end)throw Error('Reader underline: '+what+' at '+innerWidth+'×'+innerHeight);
    await new Promise(resolve=>setTimeout(resolve,20));
  }
}
async function position(){
  await wait(()=>{
    const view=find('.reader-viewport');
    return view&&Math.abs(view.scrollTop/(view.scrollHeight-view.clientHeight)-offset)<.002;
  },'restore reading position');
}
async function openBook(){
  root=createRoot(find('#root')!);
  root.render(<App/>);
  const book='[data-book-id="'+id+'"] .book-open';
  await wait(()=>find(book),'shelf');
  find(book)!.click();
  await wait(()=>find('.chapter-body h1')?.textContent===title&&find('.chapter-body p')?.textContent===lines[0],'saved chapter');
  await position();
}
async function checkTarget(target:HTMLElement){
  const probe=document.createElement('div');
  probe.style.cssText='position:fixed;visibility:hidden;inset:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.append(probe);
  const safe=probe.getBoundingClientRect();
  probe.remove();
  target.scrollIntoView({block:'center',inline:'center'});
  let details='';
  await wait(()=>{
    const box=target.getBoundingClientRect();
    const hit=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
    details=JSON.stringify({box:box.toJSON(),safe:safe.toJSON(),hit:hit?.tagName});
    return box.width>=44&&box.height>=44&&box.left>=safe.left-1&&box.top>=safe.top-1&&box.right<=safe.right+1&&box.bottom<=safe.bottom+1&&
      target.contains(hit);
  },'safe touch target: '+target.getAttribute('aria-label')).catch(error=>{
    throw Error(error.message+' '+details);
  });
}
async function openPanel(){
  const action=Array.from(document.querySelectorAll<HTMLButtonElement>('.reader-actions button')).find(item=>item.textContent==='界面')!;
  action.click();
  const entry='button[aria-label="下划线"]';
  await wait(()=>find(entry),'style entry');
  await checkTarget(find(entry)!);
  find(entry)!.click();
  await wait(mode,'underline dialog');
  await checkTarget(mode());
}
function choose(value:string){
  mode().value=value;
  mode().dispatchEvent(new Event('change',{bubbles:true}));
}
function setInput(name:string,value:string){
  const control=input(name);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(control,value);
  control.dispatchEvent(new Event('input',{bubbles:true}));
}
async function checkLines(body:boolean,heading:boolean){
  const selector='.chapter-body p > .reader-underline';
  await wait(()=>document.querySelectorAll(selector).length===(body?lines.length:0)&&
    !!find('.chapter-body h1 > .reader-underline')===heading,'body and title switches');
  if(find('.chapter-end .reader-underline'))throw Error('Reader underline: end marker');
  const highlight=find('.chapter-body p [data-highlight]');
  if(!highlight||highlight.textContent!==phrase||!!highlight.closest('.reader-underline')!==body||
    getComputedStyle(highlight).textDecorationStyle!=='dotted'||!highlight.style.backgroundColor)
    throw Error('Reader underline: local highlight');
  for(const node of document.querySelectorAll<HTMLElement>('.chapter-body .reader-underline')){
    const style=getComputedStyle(node);
    if(node.dataset.underline!=='double-dashed'||style.backgroundImage==='none'||
      style.getPropertyValue('--underline-width').trim()!=='1.5px'||style.getPropertyValue('--underline-distance').trim()!=='5.5px'||
      style.getPropertyValue('--underline-color').trim().toLowerCase()!==color)throw Error('Reader underline: line style');
  }
  await position();
}
async function checkSaved(heading:boolean){
  const prefs=await storage.settings(),book=await storage.get<Book>('books',id),saved=book?.highlights?.[0];
  if(prefs.underlineMode!=='double-dashed'||prefs.underlineWidth!==1.5||prefs.underlineDistance!==5.5||
    !prefs.underlineBodyEnabled||prefs.underlineTitleEnabled!==heading||prefs.underlineColor.toLowerCase()!==color)
    throw Error('Reader underline: saved settings');
  if(!book||book.chapter!==1||Math.abs(book.offset-offset)>.002||book.chapters[1].content!==content||
    book.highlights?.length!==1||saved?.note!==mark.note||saved.style!==mark.style||saved.bookText!==phrase||
    saved.chapterPos!==start||saved.chapterPosEnd!==mark.chapterPosEnd)throw Error('Reader underline: saved progress or highlight');
}

export async function checkReaderUnderline(step:'start'|'landscape'|'restore'|'finish'){
  // WKWebView can subtract insets from the frame height.
  const width={start:390,landscape:844,restore:507,finish:844}[step];
  const landscape=step==='landscape'||step==='finish';
  await wait(()=>innerWidth===width&&innerHeight>0&&(innerWidth>innerHeight)===landscape,step+' viewport');
  if(step==='start'){
    const book=newBook(mark.bookName,'txt',[{title:'第一章 到岸',content:'小船靠岸了。'},{title,content}],mark.bookAuthor);
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,readingRecordEnabled:false,pageMode:'scroll'});
    await storage.saveBook({...book,id,chapter:1,offset,highlights:[mark]});
    await openBook();
    await checkLines(false,false);
    await openPanel();
    if(mode().value!=='off'||!input('正文下划线').checked||!input('标题下划线').checked||
      input('下划线粗细').valueAsNumber!==1||input('下划线距离').valueAsNumber!==4)throw Error('Reader underline: defaults');
    choose('double-dashed');
    await wait(()=>find('.chapter-body p > .reader-underline'),'enable underline');
    find(dialog+' [aria-label="增大下划线粗细"]')!.click();
    await wait(()=>input('下划线粗细').valueAsNumber===1.5,'width step');
    setInput('下划线距离','5.5');
    await wait(()=>input('下划线距离').valueAsNumber===5.5,'distance step');
    setInput('下划线颜色',color);
    await wait(()=>input('下划线颜色').value===color,'custom color');
    await checkLines(true,true);
  }else if(step==='landscape'){
    await position();
    await checkTarget(mode());
    if(mode().value!=='double-dashed'||input('下划线距离').valueAsNumber!==5.5||input('下划线颜色').value!==color)
      throw Error('Reader underline: dialog lost on rotation');
    input('正文下划线').click();
    await checkLines(false,true);
    input('正文下划线').click();
    await checkLines(true,true);
    input('标题下划线').click();
    await checkLines(true,false);
    await checkTarget(find(dialog+' [aria-label="增大下划线距离"]')!);
    await checkSaved(false);
  }else if(step==='restore'){
    await checkLines(true,false);
    root.unmount();
    const archive=await createBackupArchive();
    await storage.remove('books',id);
    await storage.remove('settings','reader');
    await storage.restoreData(await readBackupArchive(archive));
    await checkSaved(false);
    await openBook();
    await checkLines(true,false);
    await openPanel();
    if(input('标题下划线').checked||!input('正文下划线').checked)throw Error('Reader underline: restored switches');
    input('标题下划线').click();
    await checkLines(true,true);
    await checkSaved(true);
  }else{
    root.unmount();
    await openBook();
    await checkSaved(true);
    await checkLines(true,true);
    await openPanel();
    setInput('下划线粗细','0');
    await checkLines(false,false);
    setInput('下划线粗细','1.5');
    await checkLines(true,true);
    choose('off');
    await checkLines(false,false);
    if((await storage.settings()).underlineMode!=='off')throw Error('Reader underline: disable');
    root.unmount();
  }
  return {passed:true};
}
