const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..');
const requests=[],canceled=[],held=new Map();let peak=0,active=0,empty=-1;
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname.startsWith('/public/request/')){
  const id=Number(url.pathname.split('/').at(-1));requests.push(id);active++;peak=Math.max(peak,active);res.setHeader('Content-Type','application/json');
  let finished=false;const finish=()=>{if(finished)return;finished=true;active--;held.delete(id);};
  held.set(id,()=>{finish();res.end(JSON.stringify({id,empty:id===empty}));});res.on('close',()=>{if(!res.writableEnded)canceled.push(id);finish();});return;
 }
 const file=path.resolve(root,'dist',url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
async function until(test){const end=Date.now()+12000;while(!await test()){if(Date.now()>end)throw Error('Concurrency condition timed out '+JSON.stringify({requests,canceled,active,held:[...held.keys()]}));await new Promise(resolve=>setTimeout(resolve,20));}}
function css(insets){const html=fs.readFileSync(path.join(root,'dist/index.html'),'utf8');return [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(match=>fs.readFileSync(path.join(root,'dist',match[1]),'utf8')).join('\n').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px');}
async function run(){
 const engine=process.env.RSS_CHECK_ENGINE||'webkit',launch={headless:true};
 if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);launch.executablePath=process.env.RSS_CHROMIUM_PATH;launch.ignoreDefaultArgs=['--disable-features='+defaults];launch.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[engine].launch(launch),origin='http://127.0.0.1:'+server.address().port,errors=[];let page,totalRequests=0,totalCancellations=0;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',error=>errors.push(error.message));await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
  const sources=Array.from({length:6},(_,id)=>({bookSourceUrl:origin+'/public/source/'+id,bookSourceName:'Public '+id,customOrder:id,extra:{preserved:id},mainJs:'var localValue='+id+';function search(){var value=JSON.parse(java.ajax("'+origin+'/public/request/'+id+'"));if(value.id!==localValue)throw Error("Shared runtime state");return value.empty?[]:[{name:"Public "+localValue,bookUrl:"'+origin+'/book/"+localValue}];}'}));
  const legacy={timeoutSeconds:180,domain:false,search:true,discovery:false,info:false,toc:false,content:false};
  await page.evaluate(async({sources,legacy})=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),tx=db.transaction(['sources','sourceRevisions','settings'],'readwrite');for(const name of ['sources','sourceRevisions'])tx.objectStore(name).clear();for(const s of sources){tx.objectStore('sources').put(s,s.bookSourceUrl);tx.objectStore('sourceRevisions').put(crypto.randomUUID(),s.bookSourceUrl);}tx.objectStore('settings').put(legacy,'sourceCheckOptions');await new Promise(resolve=>tx.oncomplete=resolve);db.close();},{sources,legacy});
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),out={};for(const name of db.objectStoreNames)out[name]=await new Promise(resolve=>{const q=db.transaction(name).objectStore(name).getAll();q.onsuccess=()=>resolve(q.result);});db.close();return out;});
  const enter=async()=>{await page.getByRole('button',{name:'我的',exact:true}).click();await page.getByRole('button',{name:/^书源管理/}).click();await open();};
  const open=async()=>{await page.getByRole('button',{name:'书源管理菜单',exact:true}).click();await page.getByRole('button',{name:'校验书源',exact:true}).click();};
  const dialog=()=>page.getByRole('dialog',{name:'校验书源',exact:true}),config=()=>page.getByRole('dialog',{name:'校验设置',exact:true});
  const openConfig=async()=>{await dialog().getByRole('button',{name:'校验设置',exact:true}).click();await config().waitFor();};
  const configure=async(concurrency,timeout=180)=>{await openConfig();await config().getByRole('textbox',{name:'同时校验书源数',exact:true}).fill(String(concurrency));await config().getByRole('textbox',{name:'校验超时秒数',exact:true}).fill(String(timeout));await config().getByRole('button',{name:'保存设置',exact:true}).click();await config().waitFor({state:'hidden'});};
  const start=()=>dialog().getByRole('button',{name:'校验当前列表',exact:true}).click();
  const complete=()=>until(()=>dialog().getByRole('button',{name:'校验当前列表',exact:true}).isEnabled());
  const reset=()=>{assert.equal(active,0);totalRequests+=requests.length;totalCancellations+=canceled.length;requests.length=0;canceled.length=0;peak=0;};
  const release=async id=>{await until(()=>held.has(id));held.get(id)();};
  const drain=async(from=0)=>{for(let i=from;i<6;i++)await release(i);await complete();};
  await page.reload();await enter();const old=await snapshot();await openConfig();assert.equal(await config().getByRole('textbox',{name:'同时校验书源数'}).inputValue(),'1');await config().getByRole('button',{name:'保存设置',exact:true}).click();await config().waitFor({state:'hidden'});assert.deepEqual(await snapshot(),old);
  await openConfig();for(const value of ['','0','5','1.5']){await config().getByRole('textbox',{name:'同时校验书源数'}).fill(value);await config().getByRole('button',{name:'保存设置',exact:true}).click();await config().getByRole('alert').waitFor();}await config().getByRole('textbox',{name:'同时校验书源数'}).fill('4');await config().getByRole('button',{name:'取消',exact:true}).click();assert.deepEqual(await snapshot(),old);
  for(const concurrency of [1,2,4]){await configure(concurrency);reset();await start();await until(()=>requests.length===concurrency);await drain();assert.equal(peak,concurrency);assert.ok((await snapshot()).sources.every(s=>s.checkResult.status==='ok'));}
  await configure(2);reset();await start();await until(()=>requests.length===2);await release(1);await until(()=>requests.length===3);const partial=await snapshot();await dialog().getByRole('button',{name:'停止校验',exact:true}).click();await until(()=>canceled.length===2);assert.deepEqual(requests,[0,1,2]);assert.deepEqual(canceled.sort(),[0,2]);assert.deepEqual(await snapshot(),partial);
  reset();await start();await drain();assert.ok((await snapshot()).sources.every(s=>s.checkResult.status==='ok'));
  for(const action of ['stop','close','escape','reload']){
   reset();const before=await snapshot();await start();await until(()=>requests.length===2);
   if(action==='stop')await dialog().getByRole('button',{name:'停止校验',exact:true}).click();else if(action==='close')await dialog().getByRole('button',{name:'关闭',exact:true}).click();else if(action==='escape'){await dialog().getByRole('button',{name:'停止校验',exact:true}).focus();await page.keyboard.press('Escape');}else await page.reload();
   await until(()=>canceled.length===2);assert.deepEqual(requests,[0,1]);assert.deepEqual(await snapshot(),before);if(action==='reload')await enter();else if(action!=='stop')await open();
  }
  await configure(2,1);reset();await start();await until(()=>requests.length===4);assert.deepEqual(canceled.sort(),[0,1]);await drain(2);let saved=(await snapshot()).sources;assert.ok(saved.slice(0,2).every(s=>s.checkResult.message==='校验超时（1 秒）'));assert.ok(saved.slice(2).every(s=>s.checkResult.status==='ok'));
  await configure(4);reset();empty=1;await start();await drain();saved=(await snapshot()).sources;assert.equal(saved[1].checkResult.status,'error');assert.ok(saved.filter((_,i)=>i!==1).every(s=>s.checkResult.status==='ok'));empty=-1;
  reset();await start();await until(()=>requests.length===4);
  await page.evaluate(async sources=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),tx=db.transaction(['sources','sourceRevisions'],'readwrite'),store=tx.objectStore('sources'),rev=tx.objectStore('sourceRevisions');for(const id of [0,1,2,4]){if(id===1){store.delete(sources[id].bookSourceUrl);rev.delete(sources[id].bookSourceUrl);}else{store.put({...sources[id],...(id===0?{bookSourceName:'Edited'}:id===4?{extra:{changed:true}}:{})},sources[id].bookSourceUrl);rev.put(crypto.randomUUID(),sources[id].bookSourceUrl);}}await new Promise(resolve=>tx.oncomplete=resolve);db.close();},sources);
  await drain();assert.match(await dialog().getByLabel('校验日志').textContent(),/未保存校验结果/);saved=(await snapshot()).sources;assert.equal(saved.length,5);assert.equal(saved.find(s=>s.bookSourceUrl===sources[0].bookSourceUrl).bookSourceName,'Edited');assert.deepEqual(saved.find(s=>s.bookSourceUrl===sources[2].bookSourceUrl),sources[2]);assert.deepEqual(saved.find(s=>s.bookSourceUrl===sources[4].bookSourceUrl).extra,{changed:true});
  await page.reload();await enter();await openConfig();assert.equal(await config().getByRole('textbox',{name:'同时校验书源数'}).inputValue(),'4');let layouts=0,safeAreas=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[768,1024],[1024,768],[507,768],[390,330]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){const style=safe?await page.addStyleTag({content:css(insets)}):null,bounds=await config().boundingBox();assert.ok(bounds.x>=(safe?insets.left:0)&&bounds.y>=(safe?insets.top:0)&&bounds.x+bounds.width<=width-(safe?insets.right:0)+1&&bounds.y+bounds.height<=height-(safe?insets.bottom:0)+1,JSON.stringify({width,height,safe,bounds}));const boxes=await config().locator('button,input:not([type=checkbox]),.check-line').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));assert.ok(boxes.every(b=>b.width>=44&&b.height>=44));assert.ok(await config().evaluate(el=>el.scrollWidth<=el.clientWidth+1));await config().getByRole('textbox',{name:'同时校验书源数'}).focus();await page.keyboard.press('End');await config().getByRole('button',{name:'保存设置',exact:true}).scrollIntoViewIfNeeded();const button=await config().getByRole('button',{name:'保存设置',exact:true}).boundingBox();assert.ok(button.y>=bounds.y&&button.y+button.height<=bounds.y+bounds.height+1);if(style){await style.evaluate(el=>el.remove());safeAreas++;}else layouts++;}
  }
  await config().getByRole('button',{name:'取消',exact:true}).focus();await page.keyboard.press('Enter');await config().waitFor({state:'hidden'});assert.deepEqual(errors,[]);reset();
  return {engine,requests:totalRequests,serverVerifiedCancellations:totalCancellations,bounds:[1,2,4],independentRuntimeState:true,completedRetained:true,queuedDeadlines:true,staleResultsRejected:true,legacyNoopAndCancelZeroWrites:true,reload:true,layouts,syntheticSafeAreas:safeAreas,keyboardAndScroll:true};
 }catch(error){if(page&&process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,'concurrency-'+engine+'-failure.png')}).catch(()=>{});throw error;}finally{await browser.close();}
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));console.log(JSON.stringify(await run()));})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();});
