const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),engines=require(process.env.READER_PLAYWRIGHT||'playwright');
function wave(seconds=2){const rate=8000,count=rate*seconds,data=Buffer.alloc(44+count*2);data.write('RIFF');data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(rate,24);data.writeUInt32LE(rate*2,28);data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(count*2,40);for(let i=0;i<count;i++)data.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*440/rate)*1500),44+i*2);return data;}
async function main(){
 const build=await require('esbuild').build({entryPoints:[path.join(__dirname,'http-read-aloud-check.tsx')],bundle:true,write:false,outdir:'out',platform:'browser',format:'esm',target:['es2021','safari15'],minify:true,external:['node:fs','fs','path','/legado/*'],define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'raw',setup(b){b.onResolve({filter:/\?raw$/},a=>({path:path.resolve(a.resolveDir,a.path.slice(0,-4)),namespace:'raw'}));b.onLoad({filter:/.*/,namespace:'raw'},a=>({contents:fs.readFileSync(a.path,'utf8'),loader:'text'}));b.onLoad({filter:/legacy-settings\.ts$/},a=>({contents:fs.readFileSync(a.path,'utf8').replace(/import\.meta\.glob<string>\([^;]+\)/,'{}'),loader:'ts'}));}}]});
 const script=build.outputFiles.find(x=>x.path.endsWith('.js')).text,css=build.outputFiles.find(x=>x.path.endsWith('.css')).text,requests=[],cancelled=[];
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://public.test');if(url.pathname==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+css+'</style></head><body><div id="root"></div><script type="module">'+script.replaceAll('</script','<\\/script')+'</script></body></html>');return;}
  if(require('./speech-retry-server.cjs')(req,res,url,requests,cancelled,wave))return;
  if(url.pathname.startsWith('/request-')){
   const row={path:url.pathname,text:url.searchParams.get('text'),mode:url.searchParams.get('mode'),at:Date.now()};requests.push(row);let done=false;res.on('finish',()=>done=true);res.on('close',()=>{if(!done)cancelled.push(url.pathname);});
   if(url.pathname==='/request-slow')return;
   let body='';req.on('data',data=>body+=data);req.on('end',()=>{
    let fields;try{fields=row.mode==='form'?Object.fromEntries(new URLSearchParams(body)):JSON.parse(body);}catch{}
    row.valid=url.pathname==='/request-audio'&&url.searchParams.get('rewrite')==='yes'&&req.method==='POST'&&req.headers['x-request-speed']==='10'&&req.headers['x-request-chain']==='shared'&&fields?.text===row.text&&String(fields?.speed)==='10';
    const status=!row.valid?422:row.mode==='login'&&req.headers.authorization!=='Bearer public-request'?401:row.mode==='retry'&&requests.filter(v=>v.path==='/request-audio'&&v.mode==='retry').length===1?503:200;
    res.writeHead(status,{'Content-Type':status===200?'audio/wav':'application/json','X-Public':'request'});res.end(status===200?wave(.6):JSON.stringify({error:status}));
   });return;
  }
  if(url.pathname.startsWith('/response-')){
   const row={path:url.pathname,text:url.searchParams.get('text'),mode:url.searchParams.get('mode'),at:Date.now()};requests.push(row);let done=false;res.on('finish',()=>done=true);res.on('close',()=>{if(!done)cancelled.push(url.pathname);});
   if(url.pathname==='/response-slow')return;
   const status=row.mode==='login'&&req.headers.authorization!=='Bearer public-response'?401:row.mode==='retry'&&requests.filter(v=>v.path==='/response-audio'&&v.mode==='retry').length===1?503:200;
   res.writeHead(status,{'Content-Type':status===200?'audio/wav':'application/json','X-Public':'response'});res.end(status===200?wave(.6):JSON.stringify({error:status===401?'expired':'retry'}));return;
  }
  if(url.pathname.startsWith('/script-')||url.pathname==='/slow-script'){
   const row={path:url.pathname,text:url.searchParams.get('text'),at:Date.now()};requests.push(row);let done=false;res.on('finish',()=>done=true);res.on('close',()=>{if(!done)cancelled.push(url.pathname);});
   if(url.pathname==='/slow-script')return;
   if(url.pathname==='/script-library'){res.end('function speechEndpoint(base,text,token){return base+"/script-audio?text="+encodeURIComponent(text)+"&token="+encodeURIComponent(token)}');return;}
   if(url.pathname==='/script-token'||url.pathname==='/script-retry'){res.end(url.pathname==='/script-retry'&&requests.filter(v=>v.path==='/script-retry').length===1?'retry-once':'public-token');return;}
   let body='';req.on('data',data=>body+=data);req.on('end',()=>{let value;try{value=JSON.parse(body);}catch{}row.authorized=url.searchParams.get('token')==='public-token'&&value?.speed===10&&value?.voice==='voice'&&value?.emotion==='calm';res.writeHead(row.authorized?200:503,{'Content-Type':row.authorized?'audio/wav':'text/plain'});res.end(row.authorized?wave(.6):'public error');});return;
  }
  if(!['/audio','/retry','/slow','/slow-body','/error','/empty','/text','/large','/invalid','/timing','/timing-retry'].includes(url.pathname)){res.writeHead(404);res.end();return;}
  requests.push({path:url.pathname,text:url.searchParams.get('text'),speed:url.searchParams.get('speed'),at:Date.now()});let done=false;res.on('finish',()=>done=true);res.on('close',()=>{if(!done)cancelled.push(url.pathname);});
  if(url.pathname==='/slow')return;
  if(url.pathname==='/slow-body'){res.writeHead(200,{'Content-Type':'audio/wav'});res.write(wave(1).subarray(0,80));return;}
  if(url.pathname==='/error'||['/retry','/timing-retry'].includes(url.pathname)&&requests.filter(r=>r.path===url.pathname).length===1){res.writeHead(503,{'Content-Type':'text/plain'});res.end('public error');return;}
  if(url.pathname==='/empty'){res.writeHead(200,{'Content-Type':'audio/wav'});res.end();return;}
  if(url.pathname==='/text'){res.writeHead(200,{'Content-Type':'text/html'});res.end('not audio');return;}
  if(url.pathname==='/large'){res.writeHead(200,{'Content-Type':'audio/wav','Content-Length':String(8*1024*1024+1)});res.end();return;}
  res.writeHead(200,{'Content-Type':'audio/wav'});res.end(url.pathname==='/invalid'?Buffer.from('invalid audio'):wave(url.pathname.startsWith('/timing')?.24:2));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
 try{
  const engine=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
  if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(','),'--autoplay-policy=no-user-gesture-required'];}
  browser=await engines[engine].launch(options);const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port);
  if(!await page.evaluate(()=>typeof window.seedSpeech==='function'))throw Error('HTTP speech fixture failed to initialize: '+errors.join('; '));
  const command=(action,args={})=>page.evaluate(({action,args})=>window.speechCommand(action,args),{action,args}),seed=(path='/audio')=>page.evaluate(path=>window.seedSpeech(path),path),start=()=>page.evaluate(()=>window.startSpeech());
  const state=async expected=>{const deadline=Date.now()+12000;let actual;do{actual=await command('status');if(Object.entries(expected).every(([k,v])=>actual[k]===v))return;await page.waitForTimeout(20);}while(Date.now()<deadline);throw Error('Speech state timeout '+JSON.stringify({expected,actual}));};
  await seed();await command('engines');assert.equal(requests.length,0);const before=await page.evaluate(()=>window.speechData());await start();await state({state:'playing',index:0});const audioDeadline=Date.now()+5000;while((await command('status')).audioSeconds<=.1){if(Date.now()>audioDeadline)throw Error('No audio progress '+JSON.stringify(await command('status')));await page.waitForTimeout(20);}await command('pause');const paused=await command('status');assert.ok(paused.audioSeconds>.1,JSON.stringify(paused));await page.waitForTimeout(150);assert.equal((await command('status')).audioSeconds,paused.audioSeconds);assert.equal(requests.length,1);await command('resume');await state({state:'playing',index:1});await state({state:'ended'});assert.equal(requests.length,2);assert.deepEqual(requests.map(x=>x.text),['Public first paragraph.','Public second paragraph.']);assert.ok(requests.every(x=>x.speed==='10'));assert.deepEqual({...await page.evaluate(()=>window.speechData()),created:before.created},before);
  let failures=0;
  for(const path of ['/error','/empty','/text','/invalid','/large']){await seed(path);await start();await state({state:'error'});failures++;}
  const baselineCancel=cancelled.length;
  for(const path of ['/slow','/slow-body']){await seed(path);const count=requests.length;await start();while(requests.length===count)await page.waitForTimeout(20);await command('pause');await state({state:'paused'});}
  const until=Date.now()+5000;while(cancelled.length<baselineCancel+2&&Date.now()<until)await page.waitForTimeout(20);assert.ok(cancelled.includes('/slow')&&cancelled.includes('/slow-body'));
  await seed();await start();await state({state:'playing'});await command('skip',{direction:1});await state({state:'playing',index:1});await command('skip',{direction:-1});await state({state:'playing',index:0});await page.evaluate(()=>window.changeSpeechRule());await state({state:'error'});await command('stop');
  await seed();await page.evaluate(()=>window.showSpeechPanel());await page.getByRole('button',{name:'朗读引擎: Public HTTP voice',exact:true}).waitFor();let layouts=0,safeAreas=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){
    const style=safe?await page.addStyleTag({content:css.replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px')}):null;
    const boxes=await page.locator('.aloud-transport button').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,vw:innerWidth,vh:innerHeight};}));
    for(const b of boxes)assert.ok(b.w>=44&&b.h>=44&&b.x>=-1&&b.x+b.w<=b.vw+1&&b.y>=-1&&b.y+b.h<=b.vh+1,JSON.stringify(b));
    assert.ok(await page.locator('.read-aloud-panel').evaluate(n=>n.scrollWidth<=n.clientWidth+1));if(style){await style.evaluate(n=>n.remove());safeAreas++;}else layouts++;
   }
  }
  await page.setViewportSize({width:390,height:844});const restored=await page.evaluate(()=>window.restoreSpeech());assert.equal(restored.restored,true);assert.deepEqual(errors,[]);
  await page.evaluate(()=>window.showSpeechApp());await page.locator('[data-book-id="public-reader"] .book-open').click();
  await page.locator('.chapter-body').waitFor();
  await page.getByRole('button',{name:'朗读',exact:true}).click({button:'right'});
  const choose=async name=>{await page.getByRole('button',{name:/^朗读引擎:/}).click();await page.getByRole('radio',{name,exact:false}).click();if(name.startsWith('Public'))await page.getByRole('button',{name:'完成选择',exact:true}).click();await page.getByRole('dialog',{name:'朗读引擎',exact:true}).waitFor({state:'hidden'});};
  const play=()=>page.getByRole('button',{name:'播放',exact:true}).click();
  const appBaseline=requests.length;await choose('Public HTTP voice');assert.equal(requests.length,appBaseline);
  await play();await state({state:'playing',index:0});await page.getByRole('button',{name:'暂停',exact:true}).click();await state({state:'paused'});
  const pausedRequests=requests.length;await play();await state({state:'playing'});assert.equal(requests.length,pausedRequests);
  await page.getByRole('button',{name:'下一段',exact:true}).click();await state({state:'playing',index:1});
  await page.getByRole('button',{name:'上一段',exact:true}).click();await state({state:'playing',index:0});
  await page.getByRole('button',{name:'关闭朗读菜单',exact:true}).click();await state({state:'playing'});
  await page.getByRole('button',{name:'显示阅读菜单',exact:true}).click();await page.getByRole('button',{name:'朗读',exact:true}).click();
  const beforeEngine=requests.length;await choose('系统默认');await state({state:'paused'});assert.equal(requests.length,beforeEngine);
  await choose('Public retry voice');assert.equal(requests.length,beforeEngine);await play();await state({state:'error'});
  await page.getByRole('dialog',{name:'朗读',exact:true}).getByRole('alert').filter({hasText:'503'}).waitFor();await play();await state({state:'playing'});
  await page.getByRole('button',{name:'停止',exact:true}).click();await state({state:'idle'});
  await page.reload();console.log('HTTP speech timing '+JSON.stringify(await require('./check-speech-timing.cjs')(page,requests,command,state)));
  await page.reload();await require('./check-speech-script.cjs')(page,requests,cancelled,command,state);
  await page.reload();await require('./check-speech-response.cjs')(page,requests,cancelled,command,state);
  await page.reload();await require('./check-speech-request.cjs')(page,requests,cancelled,command,state);
  await page.reload();await require('./check-speech-retry.cjs')(page,requests,cancelled,command,state,errors,engine);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({engine,actualAudioDecodedAndPlayed:true,pauseResumeWithoutFetch:true,continuousParagraphs:true,failures,serverConfirmedHeaderAndBodyCancellation:true,skipAndRuleInvalidation:true,layouts,syntheticSafeAreas:safeAreas,ownBackup:restored,fullReaderUI:true,explicitEngineSelection:true,retryCurrentParagraph:true,menuDismissKeepsPlayback:true,requests:requests.length,cancelled}));
 }finally{await browser?.close();server.closeAllConnections();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
