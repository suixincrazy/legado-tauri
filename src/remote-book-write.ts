import type {Book} from './model';
import {originalBookBytes} from './local-book-file';
import {checkBackupCancelled} from './backup-transport';
import {RemoteBookClient,RemoteBookHttpError,remoteBookTarget,type RemoteBookEntry,type RemoteBookStat} from './remote-books';
import {remoteBookUrl,type RemoteBookServer} from './remote-books-model';
import {recordRemoteBookEvent,remoteLogOutcome,remoteLogTarget} from './remote-book-log';

const message=(error:unknown)=>error instanceof Error?error.message:String(error);
const definite=(error:unknown)=>error instanceof RemoteBookHttpError&&error.status>=400&&error.status<500&&![408,429].includes(error.status);
const conflict=(error:unknown)=>error instanceof RemoteBookHttpError&&[409,412].includes(error.status);
async function verify<T>(read:(signal:AbortSignal)=>Promise<T>):Promise<T> {
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
  try{return await read(controller.signal);}finally{clearTimeout(timer);}
}
export type UploadStatus='pending'|'checking'|'ready'|'writing'|'verifying'|'success'|'failed'|'conflict'|'cancelled'|'unknown';
export type UploadState={status:UploadStatus;target:string;existing:RemoteBookStat|null;error:string;detail:string};
export class RemoteBookUpload {
  readonly server:RemoteBookServer;
  private client:RemoteBookClient;
  private bytes:Uint8Array;
  private uncertain=false;
  private controller:AbortController|null=null;
  private state:UploadState;
  constructor(server:RemoteBookServer,directory:string,name:string,book:Book,client?:RemoteBookClient) {
    this.server={...server};this.client=client||new RemoteBookClient(this.server);this.bytes=originalBookBytes(book);
    if(!name.toLowerCase().endsWith('.'+book.kind))throw new Error('目标文件扩展名必须与原文件类型一致');
    this.state={status:'pending',target:remoteBookTarget(this.client.root,directory,name),existing:null,error:'',detail:''};
  }
  get running(){return this.controller!==null;}
  snapshot():UploadState {return {...this.state,existing:this.state.existing?{...this.state.existing}:null};}
  cancel(){if(this.controller&&!this.controller.signal.aborted){void recordRemoteBookEvent('upload','cancelled',this.server,remoteLogTarget(this.state.target),'已请求停止；已发送的写请求须查看最终复核结果');this.controller.abort();}}
  async prepare(changed:(state:UploadState)=>void) {
    if(this.running||this.state.status==='success')return;
    const controller=new AbortController();this.controller=controller;
    const recheck=this.uncertain;
    this.state={...this.state,status:'checking',error:'',detail:''};changed(this.snapshot());
    try{
      const existing=await this.client.stat(this.state.target,controller.signal);checkBackupCancelled(controller.signal);
      if(existing?.directory)throw new Error('目标是文件夹，请使用其他文件名');
      if(recheck&&existing&&await this.client.matches(this.state.target,this.bytes,controller.signal)){this.uncertain=false;this.state={...this.state,status:'success',existing,detail:'读取复核：远端内容与本地原文件完全一致，无需再次上传'};}
      else {
        if(existing&&!existing.etag)throw new Error('服务器未提供可靠的文件版本，无法安全覆盖；请换一个文件名');
        this.state={...this.state,status:'ready',existing,detail:existing?'文件已存在。确认只覆盖此版本；远端变化将要求重新确认。':'文件不存在。确认后以不覆盖方式创建；同名竞争将停止上传。'};
      }
    }catch(error){this.state={...this.state,status:controller.signal.aborted?'cancelled':'failed',error:controller.signal.aborted?'目标检查已取消，尚未发送写请求':message(error)};}
    finally{void recordRemoteBookEvent('uploadCheck',remoteLogOutcome(this.state.status),this.server,remoteLogTarget(this.state.target),this.state.status==='ready'?'检查完成，等待独立确认':this.state.status==='success'?'读取复核：原文件一致，无需再次上传':'',this.state.error||undefined);this.controller=null;changed(this.snapshot());}
  }
  async run(changed:(state:UploadState)=>void) {
    if(this.running||this.state.status!=='ready')return;
    const controller=new AbortController();this.controller=controller;this.state={...this.state,status:'writing',error:'',detail:''};changed(this.snapshot());
    try{
      checkBackupCancelled(controller.signal);
      this.uncertain=true;
      await this.client.put(this.state.target,this.bytes,this.state.existing?.etag??null,controller.signal);
      this.uncertain=false;
      this.state={...this.state,status:'success',detail:'服务器已确认上传完成，本地书籍和阅读数据保留'};
    }catch(error){
      if(definite(error)&&!controller.signal.aborted){this.uncertain=false;this.state={...this.state,status:conflict(error)?'conflict':'failed',error:message(error)};}
      else {
        this.state={...this.state,status:'verifying',detail:'写请求可能已经完成，正在读取复核；取消不会撤回远端写入。'};changed(this.snapshot());
        try{
          const matches=await verify(async signal=>{const found=await this.client.stat(this.state.target,signal);return !!found&&!found.directory&&await this.client.matches(this.state.target,this.bytes,signal);});
          if(matches)this.uncertain=false;
          this.state={...this.state,status:matches?'success':'unknown',detail:matches?'读取复核：远端内容与本地原文件完全一致，无需再次上传':'写入结果未知。当前未读到一致内容，延迟写入仍可能完成；请重新检查目标后决定。'};
        }catch(readError){this.state={...this.state,status:'unknown',error:message(readError),detail:'无法复核写入结果。服务器可能已经完成，请恢复连接后重新检查目标。'};}
      }
    }finally{void recordRemoteBookEvent('upload',remoteLogOutcome(this.state.status),this.server,remoteLogTarget(this.state.target),this.state.detail,this.state.error||undefined);this.controller=null;changed(this.snapshot());}
  }
}

export type RemoteDeleteStatus='pending'|'checking'|'ready'|'deleting'|'verifying'|'success'|'absent'|'failed'|'conflict'|'cancelled'|'unknown';
export type RemoteDeleteItem={entry:RemoteBookEntry;status:RemoteDeleteStatus;etag:string|null;detail:string};
export const remoteDeleteLabels:Record<RemoteDeleteStatus,string>={pending:'待检查',checking:'正在检查',ready:'等待删除确认',deleting:'正在删除',verifying:'正在读取复核',success:'已删除',absent:'已不存在',failed:'失败',conflict:'远端已变化',cancelled:'未发送删除',unknown:'结果未知'};
export class RemoteBookDelete {
  readonly server:RemoteBookServer;
  private client:RemoteBookClient;
  private items:RemoteDeleteItem[];
  private controller:AbortController|null=null;
  constructor(server:RemoteBookServer,entries:RemoteBookEntry[],client?:RemoteBookClient) {
    this.server={...server};this.client=client||new RemoteBookClient(this.server);
    const urls=new Set<string>();
    this.items=entries.map(entry=>{
      const url=remoteBookUrl(this.client.root,entry.url);
      if(entry.directory||url.endsWith('/')||urls.has(url))throw new Error('请选择不重复的远程文件，不能删除文件夹');
      urls.add(url);return {entry:{...entry,url},status:'pending',etag:null,detail:''};
    });
    if(!this.items.length)throw new Error('请先选择远程文件');
  }
  get running(){return this.controller!==null;}
  snapshot(){return this.items.map(item=>({...item,entry:{...item.entry}}));}
  cancel(){if(this.controller&&!this.controller.signal.aborted){void recordRemoteBookEvent('delete','cancelled',this.server,'所选文件','已请求停止后续项目；在途删除须查看最终复核结果');this.controller.abort();}}
  async prepare(changed:(items:RemoteDeleteItem[])=>void) {
    if(this.running)return;
    const targets=this.items.filter(item=>!['success','absent'].includes(item.status));if(!targets.length)return;
    const controller=new AbortController();this.controller=controller;
    for(const item of targets){item.status='pending';item.detail='';item.etag=null;}changed(this.snapshot());
    try{
      for(const item of targets){
        if(controller.signal.aborted)break;
        item.status='checking';changed(this.snapshot());
        try{
          const found=await this.client.stat(item.entry.url,controller.signal);checkBackupCancelled(controller.signal);
          if(!found){item.status='absent';item.detail='检查时文件已不存在，没有发送删除请求';}
          else {
            if(found.directory||!found.etag)throw new Error(found.directory?'目标已变为文件夹，不能删除':'服务器未提供可靠的文件版本，无法安全删除');
            item.status='ready';item.etag=found.etag;
          }
        }catch(error){item.status=controller.signal.aborted?'cancelled':'failed';item.detail=controller.signal.aborted?'检查已取消，未发送删除请求':message(error);}
        changed(this.snapshot());
      }
    }finally{
      for(const item of targets)if(['pending','checking'].includes(item.status))item.status='cancelled';
      for(const item of targets)void recordRemoteBookEvent('deleteCheck',remoteLogOutcome(item.status),this.server,item.entry.name,item.status==='ready'?'版本检查完成，等待独立确认':item.status==='absent'?'文件已不存在，未发送删除请求':'',item.status==='failed'?item.detail:undefined);
      this.controller=null;changed(this.snapshot());
    }
  }
  async run(changed:(items:RemoteDeleteItem[])=>void) {
    if(this.running)return;
    const targets=this.items.filter(item=>item.status==='ready');if(!targets.length)return;
    const controller=new AbortController();this.controller=controller;
    try{
      for(const item of targets){
        if(controller.signal.aborted)break;
        item.status='deleting';item.detail='';changed(this.snapshot());
        try{
          checkBackupCancelled(controller.signal);await this.client.delete(item.entry.url,item.etag!,controller.signal);item.status='success';
        }catch(error){
          if(definite(error)&&!controller.signal.aborted){item.status=error instanceof RemoteBookHttpError&&error.status===404?'absent':conflict(error)?'conflict':'failed';item.detail=message(error);}
          else {
            item.status='verifying';item.detail='删除可能已经完成，正在读取复核；取消不会恢复远端文件。';changed(this.snapshot());
            try{
              const found=await verify(signal=>this.client.stat(item.entry.url,signal));
              item.status=found?'unknown':'absent';item.detail=found?'当前远端文件仍存在，删除结果未知；请重新检查后决定。':'读取复核：远端文件已不存在；本地副本保留';
            }catch(readError){item.status='unknown';item.detail=`无法复核删除结果，服务器可能已经完成：${message(readError)}`;}
          }
        }
        changed(this.snapshot());
      }
    }finally{
      if(controller.signal.aborted)for(const item of targets)if(item.status==='ready'){item.status='cancelled';item.detail='已停止后续项目，未发送删除请求';}
      for(const item of targets)void recordRemoteBookEvent('delete',remoteLogOutcome(item.status),this.server,item.entry.name,item.status==='success'?'远端已删除，本地副本保留':item.status==='absent'?'复核文件已不存在，本地副本保留':item.status==='unknown'?'结果未知，服务器可能已完成，请重新检查':item.status==='cancelled'?'未发送此项删除请求':'',item.status==='failed'||item.status==='conflict'?item.detail:undefined);
      this.controller=null;changed(this.snapshot());
    }
  }
}
