import {useEffect,useRef,useState} from 'react';
import {Modal} from './ui';
import {RemoteBookBatch,remoteImportLabels} from './remote-book-batch';

export function RemoteBookBatchDialog({batch,directory,close,refresh,notify}:{batch:RemoteBookBatch;directory:string;close:()=>void;refresh:()=>Promise<void>;notify:(text:string)=>void}) {
  const [items,setItems]=useState(()=>batch.snapshot()),[started,setStarted]=useState(false),[stopConfirm,setStopConfirm]=useState(false),[cancelling,setCancelling]=useState(false),[refreshing,setRefreshing]=useState(false);
  const alive=useRef(true),runRef=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;batch.cancel();};},[batch]);
  const success=items.filter(item=>item.status==='success').length,failed=items.filter(item=>item.status==='failed').length,cancelled=items.filter(item=>item.status==='cancelled').length;
  const running=batch.running;
  const run=async(mode:'pending'|'failed'|'cancelled')=>{
    if(runRef.current)return;runRef.current=true;setStarted(true);setCancelling(false);
    try{
      await batch.run(mode,next=>{if(alive.current)setItems(next);});
      if(alive.current)setRefreshing(true);
      await refresh().catch(()=>{if(alive.current)notify('已导入的书籍已保存，重新打开书架后可见');});
    }finally{runRef.current=false;if(alive.current)setRefreshing(false);}
  };
  const stop=()=>{batch.cancel();setCancelling(true);setStopConfirm(false);};
  const requestClose=()=>{if(batch.running)setStopConfirm(true);else close();};
  const path=decodeURIComponent(new URL(directory).pathname);
  return <Modal title={started?'批量导入结果':'确认批量导入'} close={requestClose} bodyClassName="remote-batch-body">
    <p className="remote-batch-location">{batch.server.name} · {path}</p>
    <p className="remote-batch-description">{started?'取消会停止当前请求和后续项目，已导入的副本保留。':'所列文件均创建新的书架副本；已有同名书、进度、书签和记录会保留。'}</p>
    <p className="remote-batch-summary" role="status" aria-live="polite">{running?cancelling?'正在取消':'正在导入':refreshing?'正在更新书架':started?'本次已结束':'等待确认'} · 共 {items.length} 本 · 成功 {success} · 失败 {failed} · 取消 {cancelled}</p>
    <ol className="remote-batch-list" aria-label="批量导入文件与结果">{items.map(item=><li key={item.entry.url} data-status={item.status}><strong>{item.entry.name}</strong><span>{remoteImportLabels[item.status]}{item.bookName?` · 《${item.bookName}》的新副本`:''}</span>{item.warning&&<p>{item.warning}</p>}{item.error&&<p>{item.error}</p>}</li>)}</ol>
    <div className="remote-batch-actions">
      {running?<button disabled={cancelling} onClick={stop}>{cancelling?'正在取消':'取消剩余导入'}</button>:<>
        <button onClick={requestClose}>{started?'完成':'返回选择'}</button>
        {!started&&<button className="primary" onClick={()=>void run('pending')}>开始批量导入</button>}
        {!!failed&&<button disabled={refreshing} onClick={()=>void run('failed')}>重试失败项（{failed}）</button>}
        {!!cancelled&&<button disabled={refreshing} onClick={()=>void run('cancelled')}>继续已取消项（{cancelled}）</button>}
      </>}
    </div>
    {stopConfirm&&<Modal title="停止批量导入？" close={()=>setStopConfirm(false)} page={false} centered bodyClassName="remote-confirm"><p>将停止当前请求和后续项目，已经成功导入的 {success} 本会保留。停止后可查看结果。</p><div className="remote-actions"><button onClick={()=>setStopConfirm(false)}>继续导入</button><button onClick={stop}>停止并查看结果</button></div></Modal>}
  </Modal>;
}
