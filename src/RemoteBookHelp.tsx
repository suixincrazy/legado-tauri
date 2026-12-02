import {useRef,useState} from 'react';
import {Modal} from './ui';
import * as storage from './storage';

export function RemoteBookHelp({close}:{close:()=>void}){
  const [error,setError]=useState(''),saving=useRef(false);
  const leave=async()=>{if(saving.current)return;saving.current=true;try{await storage.put('settings','remoteBookHelpSeen',true);close();}catch{setError('帮助阅读状态未能保存，请重试');}finally{saving.current=false;}};
  return <Modal title="远程书籍帮助" close={()=>void leave()} bodyClassName="remote-help-body">
    <article className="source-rule-help">
      <p>首次打开时显示本页，关闭后记住已读状态。以后可从远程书籍顶部的帮助按钮再次查看。</p>
      <h3>连接自己的 WebDAV 书库</h3>
      <p>本应用不提供云端存储。通过“添加服务器”填写名称、HTTP(S) 根目录、账号和密码，然后保存并浏览。这里的服务器与“备份与恢复”的服务器独立配置；删除连接配置会保留远端文件和已导入书籍。</p>
      <p>进入文件夹、返回上级或根目录，刷新列表；名称筛选和排序只作用于当前目录。浏览器连接需由服务器允许跨域的 PROPFIND、GET、PUT、DELETE 及认证和条件请求头。401/403 通常需要检查账号或权限；404 请刷新目录；连接失败请检查地址、网络和跨域设置。</p>
      <h3>下载与导入</h3>
      <p>TXT 和文字 EPUB 可单本或多选导入，每本最多 50 MB。先核对清单，再确认创建新的书架副本。重名书、已有阅读进度和书签会保留；成功项不重复重试，失败项可重试，取消项可继续。</p>
      <p>ZIP 最多 50 MB，先确认下载，查看进度，再选择成员并单独确认导入。最多 1000 项、单本解压后 50 MB、总解压量 200 MB；不支持加密成员、嵌套归档、RAR/7z、图文或媒体阅读。文件名规则用于导入名称，不修改远端原文件。</p>
      <p>导入需在前台完成，关闭进程不恢复队列。下载和解析可取消，已保存的副本保留。相同服务器的文件需在另一台设备手动导入，不会自动出现在书架；阅读进度同步属于单独的备份与同步流程。</p>
      <h3>上传与远端删除</h3>
      <p>从本地书籍详情菜单选择“上传原始书籍”，上传保存的原始 TXT 或 EPUB。先检查目录与目标，再独立确认新建或覆盖所检查的版本。远端删除也需要先检查再确认，仅删除所选远端文件，本地副本保持不变。</p>
      <p>服务器需要支持可靠的文件版本和条件请求。停止传输不会撤回已完成的远端写入；结果不明时先读取复核，查看“结果未知”或“远端已变化”，再决定是否重试。</p>
      <h3>操作日志</h3>
      <p>顶部日志按钮可查看目录、导入、ZIP、上传和删除的结果，筛选后打开详情或导出当前结果。仅保留本机最近 200 条，记录时间、操作、结果和文件标签，不记录正文、账号、密码或完整网址。解析错误只保留分类说明。</p>
      <p>日志与帮助已读状态在重启后保留，仅属于当前设备，不随书库备份或恢复。清空需确认，只清日志，保留书籍、连接配置、进度和书签。</p>
    </article>
    {error&&<p role="alert">{error}</p>}<div className="remote-actions"><button className="primary" onClick={()=>void leave()}>知道了</button></div>
  </Modal>;
}
