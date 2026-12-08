// Restrict only this RSS runtime; reuse the shared request builder after validation.
(function(original){
  function object(value,label){
    if(typeof value==='string')value=JSON.parse(value);
    if(!value||typeof value!=='object'||Array.isArray(value))throw new Error(label+'需要 JSON 对象');
    return value;
  }
  function headers(value){
    const result={};
    if(value==null||value==='')return result;
    for(const [name,text] of Object.entries(object(value,'请求头'))){
      if(!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)||typeof text!=='string'||/[\r\n\0]/.test(text))throw new Error('请求头名称或内容无效');
      result[name.toLowerCase()]=text;
    }
    if(JSON.stringify(result).length>65536)throw new Error('请求头超过 64 Ki 字符上限');
    return result;
  }
  const loginHeaders=source.getLoginHeaderMap.bind(source);
  source.getLoginHeaderMap=()=>headers(loginHeaders());
  cookie.getCookie=function(url,name){const all=callHost('rssCookie','get',url);return name?this.cookieToMap(all)[name]||'':all;};
  cookie.setCookie=(url,value)=>callHost('rssCookie','set',url,String(value||''));
  cookie.removeCookie=url=>callHost('rssCookie','set',url,'');
  __makeRequest=function(template,extra,resolved=false){
    let value=String(template).trim();
    if(!value||value.length>65536)throw new Error('订阅地址为空或超过 64 Ki 字符上限');
    if(!resolved&&/^@js:/i.test(value))value=(0,eval)(value.slice(4));
    else if(!resolved&&value.startsWith('<js>')&&value.endsWith('</js>'))value=(0,eval)(value.slice(4,-5));
    if(typeof value!=='string')throw new Error('地址脚本需要返回文本');
    if(!resolved)value=value.replace(/\{\{([\s\S]*?)\}\}/g,(_,code)=>{const v=(0,eval)(code);return v==null?'':code.trim()==='key'?encodeURIComponent(String(v)):String(v);});
    if(value.length>65536)throw new Error('动态地址超过 64 Ki 字符上限');
    const split=value.search(/,\s*\{/),options=split<0?{}:object(value.slice(split+1),'请求选项');
    let address=split<0?value:value.slice(0,split);
    if(/\{\{|@js:|<\/?js>/i.test(address))throw new Error('动态地址无效或包含混合脚本');
    address=address.replace(/<([^<>]*)>/g,(_,choices)=>{const parts=choices.split(',');return parts[Math.min(page,parts.length)-1].trim();});
    const all=Object.assign({},options,extra||{});
    for(const name of Object.keys(all))if(!['method','body','header','headers','charset'].includes(name))throw new Error('暂不支持订阅请求选项：'+name);
    const method=String(all.method||'GET').toUpperCase();
    if(!['GET','POST','HEAD'].includes(method))throw new Error('暂不支持订阅请求方法：'+method);
    if(all.charset!=null&&!/^utf-?8$/i.test(all.charset))throw new Error('订阅请求选项目前仅支持 UTF-8 编码');
    if(all.body!=null&&method!=='POST')throw new Error('只有 POST 订阅请求可以设置正文');
    if(all.body!=null&&typeof all.body!=='string'&&(typeof all.body!=='object'||Array.isArray(all.body)))throw new Error('请求正文需要文本或 JSON 对象');
    const parsed=new URL(address,baseUrl);
    if(!/^https?:$/.test(parsed.protocol)||parsed.username||parsed.password)throw new Error('订阅地址必须是无账号密码的 HTTP 或 HTTPS');
    parsed.hash='';
    let configured=source.header||'{}';
    if(typeof configured==='string'&&configured.trim().startsWith('@js:'))configured=(0,eval)(configured.trim().slice(4));
    const merged=Object.assign({},headers(configured),source.getLoginHeaderMap(),headers(options.header),headers(options.headers),headers(extra?.header),headers(extra?.headers));
    const body=all.body==null?undefined:typeof all.body==='string'?all.body:JSON.stringify(all.body);
    if(body&&body.length>65536)throw new Error('请求正文超过 64 Ki 字符上限');
    if(body!==undefined&&!merged['content-type'])merged['content-type']=typeof all.body==='object'?'application/json':'application/x-www-form-urlencoded; charset=UTF-8';
    const saved=source.header;
    let request;
    try{source.header={};request=original(parsed.href,{method,headers:merged,...body!==undefined?{body}:{},...all.charset?{charset:'utf-8'}:{}});}finally{source.header=saved;}
    request.headers=headers(request.headers);
    if(!Object.prototype.hasOwnProperty.call(merged,'cookie'))delete request.headers.cookie;
    // Keep plain GET requests on the same transport path as existing RSS sources.
    if(request.method==='GET')delete request.method;
    if(!Object.keys(request.headers).length)delete request.headers;
    delete request.responseHex;
    return request;
  };
})(__makeRequest);
