import { newBook, type Book, type Chapter } from './model';
import { chaptersFromHeadings, type Heading, type TxtTocRule } from './txt-rules-engine';
export * from './txt-rules-engine';

export async function scanHeadings(text:string,pattern:string,volumeRule?:string):Promise<Heading[]> {
  const worker=new Worker(new URL('./txt-rules.worker.ts',import.meta.url),{type:'module'});
  try{return await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('目录正则执行超时')),3000);
    worker.onmessage=event=>{clearTimeout(timer);event.data.error?reject(new Error(event.data.error)):resolve(event.data.headings);};
    worker.onerror=event=>{clearTimeout(timer);reject(new Error(event.message));};
    worker.postMessage({text,pattern,volumeRule});
  });}finally{worker.terminate();}
}
export async function applyTxtRule(text:string,rule:TxtTocRule,book:Partial<Book>={}):Promise<Chapter[]> {
  let headings=await scanHeadings(text,rule.rule,rule.volumeRule);
  if(rule.replacement.trim() && headings.length) {
    const {SourceRuntime}=await import('./source-runtime');
    const vm=new SourceRuntime({bookSourceName:'TXT目录规则',bookSourceUrl:'legado:txt-rules'},{book});
    const kept:Heading[]=[];
    try {
      await vm.initialize();
      await vm.evaluate('var index=0,prevTitle=null,prevLength=-1,lastVolumeTitle="",__volumes=[]; java.putVolume=function(title){lastVolumeTitle=String(title);__volumes.push(lastVolumeTitle)};');
      let previousEnd=0;
      for(const heading of headings) {
        await vm.evaluate(`result=${JSON.stringify(heading.title)};index=${kept.length+1};prevLength=${heading.start-previousEnd};__volumes=[];`);
        const title=String(await vm.evaluate(rule.replacement)??'');
        if(!title)continue;
        const added:string[]=await vm.evaluate('__volumes');
        const scriptVolumes=heading.isVolume?added.filter(name=>name!==heading.title&&name!==title):added;
        kept.push({...heading,title,scriptVolumes});
        previousEnd=heading.end;
        await vm.evaluate(`prevTitle=${JSON.stringify(title)}${heading.isVolume?';lastVolumeTitle=prevTitle':''}`);
      }
      headings=kept;
    }finally{await vm.close();}
  }
  return chaptersFromHeadings(text,headings);
}
export async function importTxtWithRules(text:string,filename:string,rules:TxtTocRule[]):Promise<Book> {
  text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  if(!text.trim())throw new Error('文件没有可阅读的文字');
  const enabled=rules.filter(rule=>rule.enable && rule.rule).sort((a,b)=>a.serialNumber-b.serialNumber);
  const sample=text.slice(0,512000),hasVolumeRules=enabled.some(rule=>rule.volumeRule?.trim());
  let chosen:TxtTocRule|undefined,best=-1,bestShort=0,grouped=false;
  for(const rule of enabled) {
    const headings=await scanHeadings(sample,rule.rule,rule.volumeRule);
    if(!headings.length)continue;
    const groups=headings.some(h=>h.isVolume)&&headings.some(h=>!h.isVolume);
    let valid=0,short=0,end=0;
    for(const heading of headings){
      if(groups&&heading.isVolume)continue;
      const length=heading.start-end;
      if(!end||length>1000){valid++;end=heading.end;}
      else if(length<100)short++;
    }
    // An adjacent volume heading is not a suspiciously short chapter.
    const preferVolumes=groups&&!grouped&&valid>=best&&(short<=bestShort||valid>=short*3);
    if(!chosen||preferVolumes||valid>=short*3&&valid>best+2){
      chosen=rule;best=valid;bestShort=short;grouped=groups;
      if(valid>70&&(groups||!hasVolumeRules))break;
    }
  }
  const chapters=chosen?await applyTxtRule(text,chosen,{name:filename}):chaptersFromHeadings(text,[]);
  return {...newBook(filename.replace(/\.txt$/i,''),'txt',chapters),rawText:text,txtTocRuleId:chosen?.id};
}
export function txtChapterText(chapters:Chapter[]):string {
  return chapters.filter((chapter,index)=>{
    const next=chapters[index+1];
    return !chapter.isVolume||!!chapter.content||!next||next.isVolume||next.title!==chapter.title;
  }).map(chapter=>chapter.title+'\n'+(chapter.content||'')).join('\n\n');
}
export async function reparseTxtBook(book:Book,rule:TxtTocRule):Promise<Book> {
  const text=book.rawText||txtChapterText(book.chapters.map(c=>c.originalContent===undefined?c:{...c,content:c.originalContent}));
  const chapters=await applyTxtRule(text,rule,book);
  const readable=chapters.map((item,index)=>item.isVolume?-1:index).filter(index=>index>=0);
  if(!readable.length)throw new Error('目录中只有分卷，请检查分卷正则');

  // Numbered chapters often restart at one in every volume. Match each occurrence in order.
  const byTitle=new Map<string,number[]>();
  for(const index of readable){
    const title=chapters[index].title;
    if(!byTitle.has(title))byTitle.set(title,[]);
    byTitle.get(title)!.push(index);
  }
  const seen=new Map<string,number>();
  const mapped=book.chapters.map(old=>{
    if(old.isVolume)return;
    const occurrence=seen.get(old.title)??0;
    seen.set(old.title,occurrence+1);
    const index=byTitle.get(old.title)?.[occurrence];
    if(old.originalContent!==undefined){
      if(index===undefined||chapters[index].content!==old.originalContent)
        throw new Error('新目录无法对应已编辑的正文，已保留原书');
      chapters[index]={...old,...chapters[index],content:old.content,wordCount:old.wordCount};
    }
    return index;
  });
  const locate=(index:number)=>{
    if(mapped[index]!==undefined)return mapped[index];
    return readable.find(i=>i>=index)??readable[readable.length-1];
  };
  const remapPosition=<T extends {chapter:number;position:number}>(anchor:T|undefined)=>
    anchor&&mapped[anchor.chapter]!==undefined?{...anchor,chapter:mapped[anchor.chapter]!}:undefined;
  return {...book,rawText:text,chapters,txtTocRuleId:rule.id,
    chapter:locate(book.chapter),offset:mapped[book.chapter]===undefined?0:book.offset,
    legacyPosition:remapPosition(book.legacyPosition),syncPosition:remapPosition(book.syncPosition),
    bookmarks:book.bookmarks.map(mark=>({...mark,chapter:locate(mark.chapter)})),
    highlights:book.highlights?.map(mark=>({...mark,chapterIndex:locate(mark.chapterIndex)}))};
}
