import {afterAll,beforeAll,expect,it,vi} from 'vitest';
import {strToU8,zipSync} from 'fflate';
import {importLocalBook,restoreLocalBook} from './local-books';
import {defaultTxtRules,scanTxtHeadings,type TxtTocRule} from './txt-rules-engine';
import {reparseTxtBook,txtChapterText} from './txt-rules';
import {progress,readingCatalog} from './model';
import {bookInGroup,shelfRecentProgress,shelfSummary,unreadChapters} from './bookshelf-model';

class HeadingWorker {
  onmessage:(event:{data:{headings:ReturnType<typeof scanTxtHeadings>}})=>void=()=>{};
  onerror:(event:{message:string})=>void=()=>{};
  postMessage({text,pattern,volumeRule}:{text:string;pattern:string;volumeRule?:string}) {
    queueMicrotask(()=>{try{this.onmessage({data:{headings:scanTxtHeadings(text,pattern,volumeRule)}});}catch(error){this.onerror({message:String(error)});}});
  }
  terminate(){}
}
beforeAll(()=>vi.stubGlobal('Worker',HeadingWorker));
afterAll(()=>vi.unstubAllGlobals());
const rule:TxtTocRule={id:901,name:'Public fixture headings',rule:'^Section [0-9]+$',replacement:'',example:'',serialNumber:0,enable:true};

it('uses the same TXT catalog for import and missing-file restore, retaining raw text and saved progress',async()=>{
  const bytes=strToU8('Section 1\n'+('正文第一章。\n'.repeat(220))+'Section 2\n第二章正文𠮷');
  const imported=await importLocalBook(bytes,'catalog.txt',[rule]);
  expect(imported.chapters.map(chapter=>chapter.title)).toEqual(['Section 1','Section 2']);
  const missing={...imported,name:'Saved title',author:'Saved author',chapters:[],chapter:1,offset:.65,bookmarks:[{chapter:1,offset:.3,title:'Section 2',created:1}]};
  const restored=await restoreLocalBook(missing,{name:'catalog.txt',bytes},[{...rule,enable:false}]);
  expect(restored.chapters).toEqual(imported.chapters);
  expect(restored).toMatchObject({id:imported.id,name:'Saved title',author:'Saved author',chapter:1,offset:.65,txtTocRuleId:901,bookmarks:missing.bookmarks});
  expect(restored.rawText).toBe(imported.rawText);
});
it('does not lose paragraphs that look like chapter headings when no matching TXT rule is enabled',async()=>{
  const bytes=strToU8('第一章 开始\n第一章中仍然是正文。\n第二章 继续\n第二章中也是正文。');
  const imported=await importLocalBook(bytes,'public.txt',[]);
  const restored=await restoreLocalBook({...imported,chapters:[]},{name:'public.txt',bytes},[]);
  expect(restored.chapters).toEqual([{title:'正文',content:new TextDecoder().decode(bytes),wordCount:new TextDecoder().decode(bytes).length+'字'}]);
});
it('clamps obsolete legacy chapter anchors and preserves the book identity and annotations',async()=>{
  const bytes=strToU8('Section 1\n正文'),imported=await importLocalBook(bytes,'short.txt',[rule]);
  const missing={...imported,chapters:[],legacyPosition:{chapter:12,position:450,indent:2,titleVisible:true},offset:.8,syncPosition:{chapter:12,position:450}};
  const restored=await restoreLocalBook(missing,{name:'short.txt',bytes},[rule]);
  expect(restored).toMatchObject({id:imported.id,chapter:0,offset:0,legacyPosition:{chapter:0,position:0}});
  expect(restored.syncPosition).toBeUndefined();expect(missing.legacyPosition.chapter).toBe(12);
});
it('recognizes EPUB restored through a legacy TXT book entry without overwriting saved metadata',async()=>{
  const epub=zipSync({'META-INF/container.xml':strToU8('<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'),'book.opf':strToU8('<package><metadata/><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>'),'a.xhtml':strToU8('<h1>EPUB chapter</h1><p>Public content</p>')});
  const before=await importLocalBook(strToU8('temporary'),'placeholder.txt',[]);
  const restored=await restoreLocalBook({...before,name:'Saved EPUB title',chapters:[]},{name:'book.epub',bytes:epub},[]);
  expect(restored).toMatchObject({id:before.id,name:'Saved EPUB title',kind:'epub',localFileName:'book.epub'});
  expect(restored.chapters[0].content).toContain('Public content');
});

const volumes={...rule,rule:'^(?:Volume|Section) \\d+$',volumeRule:'^Volume'};
it('applies a matching volume rule added after the enabled defaults, without preferring disabled rules',async()=>{
  const added={...rule,serialNumber:defaultTxtRules.length,rule:'^第[一二三]+[卷章].*$',volumeRule:'^第[一二三]+卷'};
  const text='第一卷 山行\n第一章 清晨\n薄雾散去。\n第二卷 归途\n第二章 夜色\n灯亮了。';
  const bytes=strToU8(text);
  const imported=await importLocalBook(bytes,'山行.txt',[...defaultTxtRules,added]);
  expect(imported.txtTocRuleId).toBe(added.id);
  expect(imported.chapters.filter(c=>c.isVolume).map(c=>c.title)).toEqual(['第一卷 山行','第二卷 归途']);
  expect(imported.chapters[imported.chapter].content).toBe('薄雾散去。');
  const disabled=await importLocalBook(bytes,'山行.txt',[...defaultTxtRules,{...added,enable:false}]);
  expect(disabled.txtTocRuleId).not.toBe(added.id);
});
const fixture=strToU8('Volume 1\n开篇\nSection 1\n第一卷正文\nVolume 2\nSection 1\n第二卷正文\nVolume 3');
it('opens the first readable chapter, counts no volume markers and skips empty volumes in both directions',async()=>{
  const imported=await importLocalBook(fixture,'volumes.txt',[volumes]);
  expect(imported.chapter).toBe(1);
  expect(progress(imported)).toBe(0);
  expect(unreadChapters(imported)).toBe(2);
  expect(shelfSummary([imported]).readingCount).toBe(0);
  expect(bookInGroup(imported,'legado-group--21',[])).toBe(true);
  const catalog=readingCatalog(imported);
  expect(catalog.total).toBe(3);
  expect([0,1,2].map(catalog.at)).toEqual([1,2,4]);
  expect(catalog.last?.content).toBe('第二卷正文');
  const last={...imported,chapter:4};
  expect(unreadChapters(last)).toBe(0);
  expect(shelfRecentProgress(last)).toBe(100);
  expect(bookInGroup(last,'legado-group--22',[])).toBe(true);
  expect(readingCatalog(last).at(1)).toBe(2);
  expect(readingCatalog(last).at(3)).toBe(imported.chapters.length);
  const missing={...imported,chapters:[],chapter:0};
  const restored=await restoreLocalBook(missing,{name:'volumes.txt',bytes:fixture},[{...volumes,enable:false}]);
  expect(restored.chapter).toBe(1);
  expect(restored.chapters).toEqual(imported.chapters);
  expect(txtChapterText(imported.chapters).match(/Volume 1/g)).toHaveLength(1);
});
it('preserves edits, repeated titles across volumes and individual annotations when adding and removing markers',async()=>{
  const flat={...volumes,volumeRule:''};
  const imported=await importLocalBook(fixture,'volumes.txt',[flat]);
  const highlight={chapterIndex:3,chapterName:'Section 1',chapterPos:2,chapterPosEnd:4,bookUrl:imported.id,
    chapterUrl:'',bookName:imported.name,bookAuthor:imported.author,bookText:'正文',style:'line',note:'备注',layoutTitleLength:10,time:9};
  const before={...imported,chapter:3,offset:.625,syncPosition:{chapter:3,position:12},
    legacyPosition:{chapter:3,position:14,indent:2,titleVisible:true},highlights:[highlight],
    bookmarks:[0,1,3].map((chapter,i)=>({chapter,offset:.1*i,title:imported.chapters[chapter].title,created:i,chapterPos:5+i}))};
  before.chapters[3]={...before.chapters[3],originalContent:'第二卷正文',content:'第二卷改过的正文'};
  const after=await reparseTxtBook(before,volumes);
  expect(after).toMatchObject({id:before.id,chapter:4,offset:.625,syncPosition:{chapter:4,position:12},
    legacyPosition:{chapter:4,position:14},highlights:[{...highlight,chapterIndex:4}]});
  expect(after.bookmarks).toEqual(before.bookmarks.map((mark,i)=>({...mark,chapter:[1,2,4][i]})));
  expect(after.chapters[4]).toMatchObject({title:'Section 1',content:'第二卷改过的正文',originalContent:'第二卷正文'});
  const back=await reparseTxtBook(after,flat);
  expect(back).toMatchObject({chapter:3,offset:.625,bookmarks:before.bookmarks,highlights:[highlight],chapters:before.chapters});
  await expect(reparseTxtBook(after,{...flat,rule:'^Never matches$'})).rejects.toThrow('已编辑');
  expect(after.chapters[4].content).toBe('第二卷改过的正文');
});
it('keeps title-only input available when the volume rule would leave no readable chapter',async()=>{
  const bytes=strToU8('Volume 1\nVolume 2');
  const initial=await importLocalBook(bytes,'headings.txt',[{...volumes,volumeRule:''}]);
  await expect(importLocalBook(bytes,'headings.txt',[volumes])).rejects.toThrow('只有分卷');
  await expect(reparseTxtBook(initial,volumes)).rejects.toThrow('只有分卷');
  expect(initial.chapters.map(c=>c.title)).toEqual(['Volume 1','Volume 2']);
});
