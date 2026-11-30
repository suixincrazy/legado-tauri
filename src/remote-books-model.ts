export type RemoteBookServer={id:string;name:string;url:string;username:string;password:string};
export type RemoteBooksConfig={servers:RemoteBookServer[];selectedId:string};
export const emptyRemoteBooksConfig:RemoteBooksConfig={servers:[],selectedId:''};

function cleanPath(path:string) {
  return path.split('/').map(part=>{
    const decoded=decodeURIComponent(part);
    let checked=decoded;
    for(;;){
      if(checked==='.'||checked==='..'||/[\\/\u0000-\u001f\u007f]/.test(checked))throw new Error('远程路径不能包含越界片段或分隔符');
      if(!/%[0-9a-f]{2}/i.test(checked))break;
      let next:string;try{next=decodeURIComponent(checked);}catch{break;}
      if(next===checked)break;checked=next;
    }
    return encodeURIComponent(decoded);
  }).join('/');
}
function cleanUrl(input:string,base?:string) {
  const url=new URL(input,base);
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw new Error('请输入 HTTP(S) 根目录地址，账号和密码请单独填写');
  url.pathname=cleanPath(url.pathname);
  return url;
}
export function remoteBookRoot(input:string):string {
  try{const url=cleanUrl(input.trim());url.pathname=url.pathname.replace(/\/?$/,'/');return url.href;}
  catch{throw new Error('请输入有效的 HTTP(S) 根目录地址，不含账号、查询参数或越界路径');}
}
export function remoteBookUrl(root:string,input:string,base=root):string {
  const boundary=remoteBookRoot(root),url=cleanUrl(input,base),origin=new URL(boundary);
  if(url.origin!==origin.origin||!url.pathname.startsWith(origin.pathname))throw new Error('远程路径超出所选服务器的根目录');
  return url.href;
}
export function validateRemoteBooksConfig(value:unknown):asserts value is RemoteBooksConfig {
  const config=value as RemoteBooksConfig;
  if(!config||!Array.isArray(config.servers)||typeof config.selectedId!=='string')throw new Error('远程书籍服务器配置损坏');
  const ids=new Set<string>();
  for(const server of config.servers){
    if(!server||['id','name','url','username','password'].some(key=>typeof server[key as keyof RemoteBookServer]!=='string')||!server.id||!server.name.trim()||ids.has(server.id)||/[:\r\n]/.test(server.username))throw new Error('远程书籍服务器配置损坏');
    remoteBookRoot(server.url);ids.add(server.id);
  }
  if(config.selectedId&&!ids.has(config.selectedId))throw new Error('所选远程书籍服务器不存在');
}
