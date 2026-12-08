const http=require('node:http'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright');
function wave(){const rate=8000,count=24000,data=Buffer.alloc(44+count*2);data.write('RIFF');data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(rate,24);data.writeUInt32LE(rate*2,28);data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(count*2,40);for(let i=0;i<count;i++)data.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*440/rate)*1500),44+i*2);return data;}
async function main(){
 const {html,css}=await require('./build-http-tts-login-check.cjs')(),requests=[],cancellations=[];
 const {outputFiles}=await require('esbuild').build({entryPoints:[require('node:path').join(__dirname,'http-tts-login-fixture.ts')],bundle:true,write:false,platform:'node',format:'cjs'}),fixture={exports:{}};new Function('module','exports',outputFiles[0].text)(fixture,fixture.exports);
 const server=http.createServer((req,res)=>{
  const base='http://127.0.0.1:'+server.address().port,url=new URL(req.url,base);if(url.pathname==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}if(url.pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}
  if(!['/catalog','/login','/slow-login','/protected'].includes(url.pathname)){res.writeHead(404);res.end();return;}
  let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
   const entry={path:url.pathname,body,auth:req.headers.authorization,...Object.fromEntries(url.searchParams)};requests.push(entry);let done=false;res.on('finish',()=>done=true);res.on('close',()=>{if(!done)cancellations.push(url.pathname);});
   if(url.pathname==='/catalog'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify([fixture.exports.publicHttpTtsRule(base)]));return;}
   if(url.pathname==='/slow-login')return;
   if(url.pathname==='/login'){let values={};try{values=JSON.parse(body);}catch{}const ok=values.user==='reader'&&values.password==='public-password';res.writeHead(ok?200:401,{'Content-Type':'application/json'});res.end(JSON.stringify(ok?{token:'public'}:{error:'login failed'}));return;}
   if(url.pathname==='/protected'){const ok=req.headers.authorization==='Bearer public'&&url.searchParams.get('voice')==='public-female'&&url.searchParams.get('emotion')==='happy';res.writeHead(ok?200:401,{'Content-Type':ok?'audio/wav':'text/plain'});res.end(ok?wave():'login or selection missing');return;}
   res.writeHead(404);res.end();
  });
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
 try{
  const engine=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
  if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(','),'--autoplay-policy=no-user-gesture-required'];}
  browser=await engines[engine].launch(options);const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port);
  const command=(action,args={})=>page.evaluate(({action,args})=>window.speechCommand(action,args),{action,args});
  const wait=async condition=>{const deadline=Date.now()+12000;while(!await condition()){if(Date.now()>deadline)throw Error('HTTP login check timed out');await page.waitForTimeout(20);}};
  await page.evaluate(()=>window.seedHttpLogin());assert.deepEqual(requests.map(row=>row.path),['/catalog']);await page.evaluate(()=>window.showHttpLoginPanel());await page.getByRole('button',{name:/^朗读引擎:/}).click();
  await page.getByLabel('HTTP 发音人',{exact:true}).selectOption('public-female');await page.getByLabel('HTTP 情绪',{exact:true}).selectOption('happy');assert.equal(requests.length,1);
  const before=await page.evaluate(()=>window.httpLoginData());await page.getByRole('button',{name:'登录此规则',exact:true}).click();const login=page.getByRole('dialog',{name:'HTTP 朗读登录',exact:true});await login.getByRole('button',{name:'登录',exact:true}).waitFor();assert.equal(requests.length,1);
  await login.getByLabel('用户名',{exact:true}).fill('reader');await login.getByLabel('密码',{exact:true}).fill('wrong');await login.getByRole('button',{name:'登录',exact:true}).click();await login.getByRole('alert').waitFor();assert.deepEqual({...await page.evaluate(()=>window.httpLoginData()),created:before.created},before);
  await login.getByLabel('密码',{exact:true}).fill('public-password');await login.getByRole('button',{name:'登录',exact:true}).click();await login.getByRole('status').filter({hasText:'登录动作已完成'}).waitFor();
  let layouts=0,safeAreas=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){const style=safe?await page.addStyleTag({content:css.replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px')}):null;
    assert.ok(await login.evaluate(el=>el.scrollWidth<=el.clientWidth+1));const boxes=await login.locator('button,input,select').evaluateAll(nodes=>nodes.filter(n=>n.getBoundingClientRect().width>0).map(n=>{const r=n.getBoundingClientRect();return {x:r.x,w:r.width,h:r.height,vw:innerWidth};}));for(const b of boxes)assert.ok(b.w>=44&&b.h>=44&&b.x>=-1&&b.x+b.w<=b.vw+1,JSON.stringify(b));if(style){await style.evaluate(el=>el.remove());safeAreas++;}else layouts++;
   }
  }
  await page.setViewportSize({width:390,height:844});await page.keyboard.press('Escape');await login.waitFor({state:'hidden'});await page.getByRole('button',{name:'完成选择',exact:true}).click();assert.equal(requests.filter(row=>row.path==='/protected').length,0);
  await page.getByRole('button',{name:'播放',exact:true}).click();await wait(async()=>(await command('status')).audioSeconds>.1);await page.getByRole('button',{name:'暂停',exact:true}).click();const count=requests.length,paused=await command('status');await page.waitForTimeout(150);assert.equal((await command('status')).audioSeconds,paused.audioSeconds);await page.getByRole('button',{name:'播放',exact:true}).click();await wait(async()=>(await command('status')).state==='playing');assert.equal(requests.length,count);await wait(async()=>(await command('status')).state==='ended');
  assert.equal(requests.filter(row=>row.path==='/protected').length,2);for(const row of requests.filter(row=>row.path==='/protected')){assert.equal(row.auth,'Bearer public');assert.equal(row.speaker,'公开女声');assert.equal(row.emotionName,'开心');}
  const backup=await page.evaluate(()=>window.httpLoginBackupRestore());assert.ok(backup.restored);await page.reload();await page.evaluate(()=>window.showHttpLoginPanel());await page.getByRole('button',{name:'播放',exact:true}).click();await wait(async()=>(await command('status')).audioSeconds>.1);await command('stop');
  await page.evaluate(()=>window.changeHttpLoginRule('/slow-login'));const cancelBefore=await page.evaluate(()=>window.httpLoginData());await page.evaluate(()=>window.showHttpLogin());const slow=page.getByRole('dialog',{name:'HTTP 朗读登录',exact:true});await slow.getByRole('button',{name:'登录',exact:true}).click();await wait(()=>Promise.resolve(requests.some(row=>row.path==='/slow-login')));await slow.getByRole('button',{name:'取消登录',exact:true}).click();await wait(()=>Promise.resolve(cancellations.length===1));assert.deepEqual({...await page.evaluate(()=>window.httpLoginData()),created:cancelBefore.created},cancelBefore);
  assert.deepEqual(errors,[]);console.log(JSON.stringify({engine,actualCatalogAndLoginHTTP:true,actualAudioDecodedAndPlayed:true,failureRetry:true,selectionZeroRequests:true,continuousParagraphs:true,pauseResumeWithoutFetch:true,cancelledLoginZeroWrite:true,encryptedBackup:backup,restoredColdPagePlayback:true,layouts,syntheticSafeAreas:safeAreas,requests:requests.length,cancellations}));
 }finally{await browser?.close();server.closeAllConnections();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
