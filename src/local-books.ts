import {decodeText,importBook,parseEpub} from './import';
import {newBook,readingCatalog,type Book} from './model';
import {applyTxtRule,importTxtWithRules,type TxtTocRule} from './txt-rules';
import {retainBookFile} from './local-book-file';
import {previewFilename,checkFilenameCancelled} from './filename-rule';

export type LocalImportOptions={filenameRule?:string;signal?:AbortSignal;onWarning?:(warning:string)=>void;epubFiles?:Record<string,Uint8Array>};
export async function importLocalBook(bytes:Uint8Array,name:string,rules:TxtTocRule[],ruleId?:number,options:LocalImportOptions={}):Promise<Book> {
  if(bytes.length>50*1024*1024)throw new Error('单本文件请小于 50 MB');
  const metadata=await previewFilename(name,options.filenameRule||'',options.signal);checkFilenameCancelled(options.signal);
  if(metadata.warning)options.onWarning?.(metadata.warning);
  if(/\.epub$/i.test(name)||bytes[0]===0x50&&bytes[1]===0x4b)return {...(options.epubFiles?parseEpub(bytes,name,metadata,options.epubFiles):importBook(bytes,name,metadata)),localFileName:name,originalFile:retainBookFile(bytes,name)};
  const text=decodeText(bytes).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  if(!text.trim())throw new Error('文件没有可阅读的文字');
  const rule=rules.find(item=>item.id===ruleId),title=metadata.name;
  const book=rule?{...newBook(title,'txt',await applyTxtRule(text,rule,{name:title})),rawText:text,txtTocRuleId:rule.id}:await importTxtWithRules(text,name,rules);
  checkFilenameCancelled(options.signal);
  return {...book,name:metadata.name,author:metadata.author||'未知作者',localFileName:name,originalFile:retainBookFile(bytes,name)};
}
export async function restoreLocalBook(book:Book,file:{name:string;bytes:Uint8Array},rules:TxtTocRule[]):Promise<Book> {
  const imported=await importLocalBook(file.bytes,file.name,rules,book.txtTocRuleId);
  const originalChapter=book.legacyPosition?.chapter??book.chapter;
  const catalog=readingCatalog(imported,Math.min(originalChapter,Math.max(0,imported.chapters.length-1)));
  const chapter=catalog.at(catalog.chapter);
  return {...book,kind:imported.kind,chapters:imported.chapters,rawText:imported.rawText,txtTocRuleId:imported.txtTocRuleId,localFileName:file.name,originalFile:imported.originalFile,cover:book.cover||imported.cover,chapter,offset:chapter===originalChapter?book.offset:0,
    legacyPosition:book.legacyPosition?{...book.legacyPosition,chapter,position:chapter===originalChapter?book.legacyPosition.position:0}:undefined,
    syncPosition:book.syncPosition?.chapter===chapter?book.syncPosition:undefined};
}
