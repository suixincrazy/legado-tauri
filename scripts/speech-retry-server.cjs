module.exports=(req,res,url,requests,cancelled,wave)=>{
 if(!url.pathname.startsWith('/auto-'))return false;
 const row={path:url.pathname,mode:url.searchParams.get('mode'),at:Date.now()};requests.push(row);
 let done=false;res.on('finish',()=>done=true);res.on('close',()=>{if(!done)cancelled.push(row.mode);});
 if(row.path==='/auto-prepare'){res.end('prepared');return true;}
 let body='';req.on('data',data=>body+=data);req.on('end',()=>{
  row.body=body;row.prepared=req.headers['x-retry-prepared'];let fields;try{fields=JSON.parse(body);}catch{}
  row.valid=req.method==='POST'&&fields?.text==='重试甲&乙。'&&fields?.speed===10;
  const count=requests.filter(v=>v.path==='/auto-audio'&&v.mode===row.mode).length;
  if(['cancel','invalidate'].includes(row.mode)){res.writeHead(503,{'Content-Type':'text/plain','Content-Length':'100000'});res.write('partial');return;}
  if(row.mode==='network'){res.writeHead(200,{'Content-Type':'audio/wav','Content-Length':'10000'});res.write('RIFF',()=>setTimeout(()=>res.destroy(),80));return;}
  if(row.mode==='redirect'){res.writeHead(302,{Location:'/auto-unexpected'});res.end();return;}
  const status=!row.valid?422:row.mode==='login'&&req.headers.authorization!=='Bearer public-retry'?401:row.mode==='exhausted'||row.mode==='limit'||row.mode==='normal'&&count<=2?503:200;
  res.writeHead(status,{'Content-Type':status===200?'audio/wav':'text/plain','X-Public':'retry',...status===503?{'Retry-After':'0'}:{}});
  res.end(row.mode==='limit'?Buffer.alloc(5*1024*1024):status===200?wave(.8):'discarded intermediate');
 });return true;
};
