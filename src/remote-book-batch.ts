import {RemoteBookClient,remoteBookSupported,type RemoteBookEntry} from './remote-books';
import {remoteBookRoot,remoteBookUrl,type RemoteBookServer} from './remote-books-model';
import {checkBackupCancelled} from './backup-transport';
import {defaultTxtRules,type TxtTocRule} from './txt-rules';
import {FILENAME_RULE_KEY} from './filename-rule-model';
import * as storage from './storage';
import {recordRemoteBookEvent,remoteLogOutcome} from './remote-book-log';

export type RemoteImportStatus='pending'|'downloading'|'parsing'|'saving'|'success'|'failed'|'cancelled';
export type RemoteImportItem={entry:RemoteBookEntry;status:RemoteImportStatus;error?:string;warning?:string;bookId?:string;bookName?:string};
export const remoteImportLabels:Record<RemoteImportStatus,string>={pending:'待处理',downloading:'正在下载',parsing:'正在解析',saving:'正在保存',success:'已导入',failed:'失败',cancelled:'已取消'};
export class RemoteBookBatch {
  readonly server:RemoteBookServer;
  private items:RemoteImportItem[];
  private controller:AbortController|null=null;
  private client:RemoteBookClient;
  constructor(server:RemoteBookServer,entries:RemoteBookEntry[],client?:RemoteBookClient) {
    this.server={...server};
    this.client=client||new RemoteBookClient(this.server);
    const root=remoteBookRoot(server.url),urls=new Set<string>();
    this.items=entries.map(entry=>{
      const url=remoteBookUrl(root,entry.url);
      if(entry.directory||!remoteBookSupported(entry.name)||urls.has(url))throw new Error('批量导入只能选择不重复的 TXT 或文字 EPUB 文件');
      urls.add(url);return {entry:{...entry,url},status:'pending'};
    });
    if(!this.items.length)throw new Error('请先选择文件');
  }
  get running(){return this.controller!==null;}
  get cancelling(){return this.controller?.signal.aborted===true;}
  snapshot(){return this.items.map(item=>({...item,entry:{...item.entry}}));}
  cancel(){this.controller?.abort();}
  async run(mode:'pending'|'failed'|'cancelled',changed:(items:RemoteImportItem[])=>void) {
    if(this.controller)return;
    const targets=this.items.filter(item=>item.status===mode);if(!targets.length)return;
    const controller=new AbortController();this.controller=controller;
    const signal=controller.signal,emit=()=>changed(this.snapshot());
    for(const item of targets){item.status='pending';delete item.error;delete item.warning;}
    emit();
    try{
      const rules=await storage.preference<TxtTocRule[]>('txtTocRules',defaultTxtRules);checkBackupCancelled(signal);
      const filenameRule=await storage.preference(FILENAME_RULE_KEY,'');checkBackupCancelled(signal);
      for(const item of targets){
        if(signal.aborted)break;
        try{
          item.status='downloading';emit();
          const book=await this.client.book(item.entry,rules,signal,()=>{if(!signal.aborted){item.status='parsing';emit();}},{filenameRule,onWarning:warning=>{item.warning=warning;}});
          checkBackupCancelled(signal);item.status='saving';emit();
          await storage.addBookCopy(book,signal);
          item.status='success';item.bookId=book.id;item.bookName=book.name;emit();
        }catch(error){
          item.status=signal.aborted?'cancelled':'failed';
          if(!signal.aborted)item.error=error instanceof Error?error.message:String(error);
          emit();
        }
      }
    }catch(error){
      for(const item of targets)if(item.status==='pending'){item.status=signal.aborted?'cancelled':'failed';if(!signal.aborted)item.error=error instanceof Error?error.message:String(error);}
    }finally{
      if(signal.aborted)for(const item of targets)if(['pending','downloading','parsing','saving'].includes(item.status))item.status='cancelled';
      for(const item of targets)void recordRemoteBookEvent('batchImport',remoteLogOutcome(item.status),this.server,item.entry.name,item.status==='success'?'已创建新副本':item.status==='cancelled'?'未导入此项；已成功的副本保留':'',item.error);
      this.controller=null;emit();
    }
  }
}
