import {useEffect,useRef,useState} from 'react';
import {Modal} from './ui';
import {RemoteBookDelete,remoteDeleteLabels,type RemoteDeleteItem} from './remote-book-write';
import './remote-books.css';

export function RemoteBookDeleteDialog({batch,directory,close}:{batch:RemoteBookDelete;directory:string;close:()=>void}) {
  const [items,setItems]=useState(batch.snapshot()),[stopping,setStopping]=useState(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;batch.cancel();};},[batch]);
  const changed=(next:RemoteDeleteItem[])=>{if(alive.current)setItems(next);};
  const busy=batch.running,ready=items.filter(item=>item.status==='ready').length,done=items.filter(item=>['success','absent'].includes(item.status)).length;
  const initial=items.every(item=>item.status==='pending');
  const leave=()=>{if(batch.running)setStopping(true);else close();};
  return <Modal title="删除远程文件" close={leave} bodyClassName="remote-batch-body">
    <p className="remote-batch-location">服务器：{batch.server.name}<br/>{directory}</p>
    <p className="remote-batch-description">仅删除下列远程文件。本地已导入副本、原文、阅读进度、书签和记录保留。先检查文件版本，再独立确认删除。</p>
    <p className="remote-batch-summary" role="status" aria-live="polite">{done} / {items.length} 项已删除或不存在 · {ready} 项等待确认{busy?' · 正在处理':''}</p>
    <ol className="remote-batch-list" aria-label="远程删除清单">{items.map(item=><li key={item.entry.url} data-status={item.status}><strong>{item.entry.name}</strong><span>{remoteDeleteLabels[item.status]}</span>{item.detail&&<p>{item.detail}</p>}</li>)}</ol>
    <div className="remote-batch-actions">
      {busy?<button onClick={()=>batch.cancel()}>停止并复核</button>:<><button onClick={leave}>{initial?'取消':'完成并刷新目录'}</button>{done<items.length&&<button onClick={()=>void batch.prepare(changed)}>{initial?'检查待删除文件':'重新检查未完成项'}</button>}{!!ready&&<button className="primary" onClick={()=>void batch.run(changed)}>确认删除远程文件（{ready}）</button>}</>}
    </div>
    {stopping&&<Modal title="停止远程删除？" page={false} centered close={()=>setStopping(false)} bodyClassName="remote-confirm"><p>将停止后续项目并复核在途删除。服务器已完成的删除不会撤回；请查看逐项结果。</p><div className="remote-actions"><button onClick={()=>setStopping(false)}>继续等待</button><button onClick={()=>{batch.cancel();setStopping(false);}}>停止并查看结果</button></div></Modal>}
  </Modal>;
}
