import {checkBackupCancelled} from './backup-transport';
import {LOCAL_BOOK_LIMIT,localBookSupported,localEntryKey,validateLocalEntry,type LocalFolder,type LocalFolderEntry} from './local-folder';
import {importLocalBook} from './local-books';
import {createId,type BookGroup} from './model';
import {directoryGroupName,type DirectoryImportGroup} from './directory-group';
import {FILENAME_RULE_KEY} from './filename-rule-model';
import {defaultTxtRules,type TxtTocRule} from './txt-rules';
import * as storage from './storage';

export type LocalImportStatus='pending'|'reading'|'parsing'|'saving'|'success'|'failed'|'cancelled';
export type LocalImportItem={entry:LocalFolderEntry;status:LocalImportStatus;error?:string;warning?:string;bookId?:string;bookName?:string};
export const localImportLabels:Record<LocalImportStatus,string>={pending:'待处理',reading:'正在读取',parsing:'正在解析',saving:'正在保存',success:'已导入',failed:'失败',cancelled:'已取消'};
export class LocalFolderBatch {
  readonly name:string;
  readonly archive:boolean;
  private items:LocalImportItem[];
  private controller:AbortController|null=null;
  private targetGroup:DirectoryImportGroup|null=null;
  private started=false;
  readonly suggestedGroupName?:string;
  constructor(private folder:LocalFolder,entries:LocalFolderEntry[],directoryName?:string,private completed?:(items:LocalImportItem[])=>void) {
    this.name=folder.name;this.archive=!!folder.archive;const paths=new Set<string>();
    if(!entries.length)throw new Error('请先选择文件');
    if(!this.archive&&entries.length>=2&&directoryName?.trim())this.suggestedGroupName=directoryName;
    this.items=entries.map(entry=>{
      validateLocalEntry(entry);const key=localEntryKey(entry);
      if(entry.directory||!localBookSupported(entry.name)||entry.size>LOCAL_BOOK_LIMIT||paths.has(key))throw new Error('请选择不重复且不超过 50 MB 的 TXT 或文字 EPUB');
      paths.add(key);return {entry:{...entry,path:[...entry.path]},status:'pending'};
    });
  }
  get running(){return this.controller!==null;}
  get group(){return this.targetGroup?{...this.targetGroup}:null;}
  async configureGroup(name:string|null) {
    if(this.started)throw new Error('批次已开始，不能更改分组');
    if(name===null){this.targetGroup=null;return;}
    if(!this.suggestedGroupName)throw new Error('请在当前目录选择至少两本书后创建分组');
    const groups=await storage.preference<BookGroup[]>('bookGroups',[]);
    if(this.started)throw new Error('批次已开始，不能更改分组');
    this.targetGroup={id:createId(),name:directoryGroupName(name,groups),created:false};
  }
  snapshot(){return this.items.map(item=>({...item,entry:{...item.entry,path:[...item.entry.path]}}));}
  cancel(){this.controller?.abort();}
  async run(mode:'pending'|'failed'|'cancelled',changed:(items:LocalImportItem[])=>void) {
    if(this.controller)return;
    const targets=this.items.filter(item=>item.status===mode);if(!targets.length)return;
    this.started=true;
    const controller=new AbortController();this.controller=controller;
    const signal=controller.signal,emit=()=>changed(this.snapshot());
    for(const item of targets){item.status='pending';delete item.error;delete item.warning;}emit();
    try{
      const rules=await storage.preference<TxtTocRule[]>('txtTocRules',defaultTxtRules);checkBackupCancelled(signal);
      const filenameRule=await storage.preference(FILENAME_RULE_KEY,'');checkBackupCancelled(signal);
      for(const item of targets){
        if(signal.aborted)break;
        try{
          item.status='reading';emit();checkBackupCancelled(signal);
          const payload=this.folder.archive?await this.folder.archive.read(item.entry,signal):{bytes:await this.folder.read(item.entry,signal)};
          const {bytes}=payload;checkBackupCancelled(signal);
          if(!bytes.length)throw new Error('文件为空');
          if(bytes.length!==item.entry.size)throw new Error('文件已变化，请刷新后重新选择');
          if(bytes.length>LOCAL_BOOK_LIMIT)throw new Error('单本文件请小于 50 MB');
          if(/\.txt$/i.test(item.entry.name)&&bytes[0]===0x50&&bytes[1]===0x4b)throw new Error('TXT 文件实际为压缩包');
          item.status='parsing';emit();checkBackupCancelled(signal);
          const book=await importLocalBook(bytes,item.entry.name,rules,undefined,{filenameRule,signal,epubFiles:payload.epubFiles,onWarning:warning=>{item.warning=warning;}}).catch(error=>{throw new Error(`${/\.epub$/i.test(item.entry.name)?'EPUB':'TXT'} 解析失败：${error instanceof Error?error.message:String(error)}`);});checkBackupCancelled(signal);
          if(this.folder.archive)book.archiveOrigin={...this.folder.archive.origin,path:[...item.entry.path]};
          else book.localOrigin={directory:this.name,path:[...item.entry.path],modified:item.entry.modified};
          item.status='saving';emit();await storage.addBookCopy(book,signal,this.targetGroup??undefined);
          if(this.targetGroup)this.targetGroup.created=true;
          item.status='success';item.bookId=book.id;item.bookName=book.name;emit();
        }catch(error){item.status=signal.aborted?'cancelled':'failed';if(!signal.aborted)item.error=error instanceof Error?error.message:String(error);emit();}
      }
    }catch(error){for(const item of targets)if(item.status==='pending'){item.status=signal.aborted?'cancelled':'failed';if(!signal.aborted)item.error=error instanceof Error?error.message:String(error);}}
    finally{
      if(signal.aborted)for(const item of targets)if(['pending','reading','parsing','saving'].includes(item.status))item.status='cancelled';
      this.completed?.(targets.map(item=>({...item,entry:{...item.entry,path:[...item.entry.path]}})));
      this.controller=null;emit();
    }
  }
}
