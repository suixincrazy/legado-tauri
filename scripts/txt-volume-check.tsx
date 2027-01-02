import {createRoot,type Root} from 'react-dom/client';
import App from '../src/App';
import {createBackupArchive,readBackupArchive} from '../src/backup-archive';
import {originalBookBytes} from '../src/local-book-file';
import {importLocalBook} from '../src/local-books';
import type {Book} from '../src/model';
import * as storage from '../src/storage';
import {parseTxtRules,type TxtTocRule} from '../src/txt-rules';

const id='public-txt-volume',filename='公开分卷.txt';
const title='第一卷 河岸',intro='卷首的小船还在码头。',chapter='第一章 开船';
const body=Array.from({length:48},(_,i)=>'渡船驶过第'+(i+1)+'座桥。').join('\n');
const text=[title,intro,chapter,body,'第二卷 远山','第二章 夜泊','船靠岸了。','第三卷 归来'].join('\n');
const pattern='^第[一二三][章卷] .+$',volumeRule='卷';
const rule={id:101,name:'公开目录',rule:pattern,example:text},offset=.375;
const mark={chapter:0,offset:.25,created:1,title,chapterName:title,bookText:intro,content:'卷首书签'};
const rules=()=>storage.preference<TxtTocRule[]>('txtTocRules',[]);
const find=(selector:string)=>document.querySelector<HTMLElement>(selector);
let root:Root;

async function wait(test:()=>unknown,what:string){
  const end=Date.now()+6000;
  while(!test()){
    if(Date.now()>end)throw Error('TXT volume: '+what+' at '+innerWidth+'×'+innerHeight);
    await new Promise(resolve=>setTimeout(resolve,20));
  }
}
async function openBook(){
  root=createRoot(find('#root')!);
  root.render(<App/>);
  const selector='[data-book-id="'+id+'"] .book-open';
  await wait(()=>find(selector),'shelf');
  find(selector)!.click();
  await wait(()=>find('.chapter-body h1')?.textContent===chapter&&find('.chapter-body p')?.textContent===body.split('\n')[0],'open saved chapter');
}

function checkChapters(book:Book){
  const rows=book.chapters;
  if(book.rawText!==text||book.txtTocRuleId!==rule.id||rows.length!==6||
    rows.filter(row=>row.isVolume).map(row=>row.title).join('|')!==[title,'第二卷 远山','第三卷 归来'].join('|')||
    rows.some(row=>row.isVolume&&row.content)||rows[1].isVolume||rows[1].title!==title||rows[1].content!==intro||
    rows[2].title!==chapter||rows[2].content!==body||rows[4].content!=='船靠岸了。')throw Error('TXT volume: headings or body');
}

async function checkSaved(){
  const book=await storage.get<Book>('books',id),[saved]=await rules();
  if(!book||saved?.volumeRule!==volumeRule||saved.rule!==pattern)throw Error('TXT volume: saved rule or book');
  checkChapters(book);
  const [bookmark]=book.bookmarks;
  if(book.chapter!==2||Math.abs(book.offset-offset)>.002||book.bookmarks.length!==1||bookmark.chapter!==1||
    bookmark.created!==mark.created||bookmark.offset!==mark.offset||bookmark.bookText!==intro||
    bookmark.content!==mark.content)throw Error('TXT volume: reading position or bookmark');
  return book;
}

async function openToc(){
  await wait(()=>{
    const view=find('.reader-viewport');
    return view&&Math.abs(view.scrollTop/(view.scrollHeight-view.clientHeight)-offset)<.002;
  },'restored position in chapter');
  find('.reader-actions button')!.click();
  await wait(()=>find('.reader-toc [aria-current="location"]'),'current chapter in TOC');
  const volumes=document.querySelectorAll<HTMLElement>('.reader-toc .toc-volume');
  if(volumes.length!==3||volumes[0].textContent!==title||volumes[2].getAttribute('aria-disabled')!=='true'||
    !find('.reader-toc [data-toc-index="2"][aria-current="location"]'))throw Error('TXT volume: reader TOC');
}

export async function checkTxtVolumeRule(step:'start'|'landscape'|'restore'|'finish'){
  // WKWebView can subtract safe-area insets from the native frame height.
  const width={start:390,landscape:844,restore:507,finish:844}[step];
  const landscape=step==='landscape'||step==='finish';
  await wait(()=>innerWidth===width&&innerHeight>0&&(innerWidth>innerHeight)===landscape,step+' viewport');
  if(step==='start'){
    await storage.put('settings','reader',{startPage:'books',welcomeShowTime:0,readingRecordEnabled:false,pageMode:'scroll'});
    await storage.put('settings','txtTocRules',parseTxtRules(JSON.stringify([rule])));
    const imported=await importLocalBook(new TextEncoder().encode(text),filename,await rules());
    if(imported.chapters.length!==5||imported.chapters.some(row=>row.isVolume)||imported.chapters[0].content!==intro)
      throw Error('TXT volume: import without optional rule');
    await storage.saveBook({...imported,id,chapter:1,offset,bookmarks:[mark]});
    await openBook();
    find('.reader-toolbar [aria-label="TXT目录规则"]')!.click();
    const edit='[aria-label="编辑 '+rule.name+'"]';
    await wait(()=>find(edit),'edit current rule');
    find(edit)!.click();
    const selector='textarea[aria-label="分卷正则"]';
    await wait(()=>find(selector),'optional field');
    const input=find(selector) as HTMLTextAreaElement;
    if(input.value)throw Error('TXT volume: unexpected default');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,volumeRule);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }else if(step==='landscape'){
    if((find('textarea[aria-label="分卷正则"]') as HTMLTextAreaElement).value!==volumeRule)
      throw Error('TXT volume: draft lost on rotation');
    find('.txt-rule-actions button')!.click();
    await wait(()=>find('[aria-label="目录测试结果"]')?.textContent?.includes('分卷'),'volume preview');
    find('#txt-rule-toolbar button')!.click();
    const confirm='.txt-rule-manager .library-batch button:enabled';
    await wait(()=>find(confirm),'confirm saved rule');
    find(confirm)!.click();
    await wait(()=>!find('.txt-rule-manager')&&find('.chapter-body h1')?.textContent===chapter,'reparsed chapter');
    await checkSaved();
    await openToc();
  }else if(step==='restore'){
    const volume=find('.reader-toc .toc-volume')!;
    volume.click();
    await wait(()=>volume.getAttribute('aria-expanded')==='false'&&!find('.reader-toc [data-toc-index="1"]'),'collapse volume');
    volume.click();
    await wait(()=>find('.reader-toc [data-toc-index="1"]'),'expand volume');
    root.unmount();
    const archive=await createBackupArchive();
    await storage.remove('books',id);
    await storage.remove('settings','txtTocRules');
    await storage.restoreData(await readBackupArchive(archive));
    const restored=await checkSaved();
    const fresh=await importLocalBook(originalBookBytes(restored),filename,await rules());
    checkChapters(fresh);
    if(fresh.chapter!==1)throw Error('TXT volume: import opened a marker');
    await openBook();
    await openToc();
  }else{
    root.unmount();
    await openBook();
    await checkSaved();
    await openToc();
    find('.toc-tabs button:nth-child(2)')!.click();
    await wait(()=>find('.bookmark-target')?.textContent?.includes(mark.content),'restored bookmark');
    find('.bookmark-target')!.click();
    await wait(()=>find('.chapter-body h1')?.textContent===title&&find('.chapter-body p')?.textContent===intro,'bookmark opens readable volume body');
    const previous=()=>find('.chapter-navigation button:first-child') as HTMLButtonElement;
    const next=()=>find('.chapter-navigation button:last-child') as HTMLButtonElement;
    if(!previous().disabled||find('.reader-footer span')?.textContent!=='1 / 3 章')throw Error('TXT volume: first readable chapter');
    next().click();
    await wait(()=>find('.chapter-body h1')?.textContent===chapter&&!next().disabled,'next chapter');
    next().click();
    await wait(()=>find('.chapter-body p')?.textContent==='船靠岸了。'&&!previous().disabled,'skip the next volume label');
    if(!next().disabled||find('.reader-footer span')?.textContent!=='3 / 3 章')throw Error('TXT volume: final empty volume');
    previous().click();
    await wait(()=>find('.chapter-body h1')?.textContent===chapter,'previous chapter across a volume');
    root.unmount();
  }
  return {passed:true};
}
