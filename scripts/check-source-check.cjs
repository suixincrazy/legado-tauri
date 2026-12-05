const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..');
const requests=[],canceled=[],held=new Map();let slow='',stream=false,fail=false;
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname.startsWith('/public/')){
  const [, ,name,stage]=url.pathname.split('/');requests.push({name,stage});res.setHeader('Content-Type','text/html; charset=utf-8');
  const body=stage==='search'?'<a href="/public/'+name+'/book">Public book</a>':stage==='book'?'<a href="/public/'+name+'/toc">Contents</a>':stage==='toc'?'<a href="/public/'+name+'/chapter">Chapter</a>':'<p>Public body</p>';
  if(name==='Target'&&stage===slow){held.set(stage,()=>res.end(body));res.on('close',()=>{held.delete(stage);if(!res.writableEnded)canceled.push({name,stage});});if(stream){res.writeHead(200);res.write('<!-- pending -->');}return;}
  if(name==='Target'&&fail){res.writeHead(503);res.end('Public unavailable');return;}
  res.end(body);return;
 }
 const file=path.resolve(root,'dist',url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
async function until(check){const deadline=Date.now()+12000;while(!await check()){if(Date.now()>deadline)throw Error('Public check condition timed out: '+JSON.stringify({requests,canceled}));await new Promise(resolve=>setTimeout(resolve,20));}}
function css(insets){const html=fs.readFileSync(path.join(root,'dist/index.html'),'utf8');return [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(match=>fs.readFileSync(path.join(root,'dist',match[1]),'utf8')).join('\n').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px');}
async function check(){
 const engine=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
 if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[engine].launch(options),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
  const source=(name,customOrder=0)=>({bookSourceUrl:origin+'/public/'+name,bookSourceName:name,customOrder,enabled:true,respondTime:7,checkResult:{status:'ok',time:1,message:'Prior',stages:[]},extra:{preserved:true},searchUrl:origin+'/public/'+name+'/search',ruleSearch:{bookList:'a',name:'text',bookUrl:'href'},ruleBookInfo:{tocUrl:'a@href'},ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'},ruleContent:{content:'p@text'}});
  const seed=async sources=>{
   await page.evaluate(async sources=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const tx=db.transaction(['sources','sourceRevisions'],'readwrite');for(const n of ['sources','sourceRevisions'])tx.objectStore(n).clear();for(const s of sources){tx.objectStore('sources').put(s,s.bookSourceUrl);tx.objectStore('sourceRevisions').put(crypto.randomUUID(),s.bookSourceUrl);}await new Promise(resolve=>tx.oncomplete=resolve);db.close();},sources);
   await page.reload();await page.getByRole('button',{name:'我的',exact:true}).click();await page.getByRole('button',{name:/^书源管理/}).click();
  };
  const stored=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const result=await new Promise(resolve=>{const q=db.transaction('sources').objectStore('sources').getAll();q.onsuccess=()=>resolve(q.result);});db.close();return result;});
  const enter=async()=>{await page.getByRole('button',{name:'书源管理菜单',exact:true}).click();await page.getByRole('button',{name:'校验书源',exact:true}).click();};
  const dialog=()=>page.getByRole('dialog',{name:'校验书源',exact:true});
  const run=async(selected=false)=>{await dialog().getByRole('textbox',{name:'校验关键词',exact:true}).fill('Public');await dialog().getByRole('button',{name:selected?'校验选中':'校验当前列表',exact:true}).click();};
  const complete=async(count=1)=>{await dialog().getByRole('button',{name:'校验当前列表',exact:true}).waitFor();await until(()=>dialog().getByRole('button',{name:'校验当前列表',exact:true}).isEnabled());await until(async()=> (await stored()).filter(s=>s.checkResult?.time>1).length===count);};
  for(const stage of ['search','book','toc','chapter'])for(const streaming of [false,true]){
   const fixtures=[source('Fast'),source('Target',1),source('Queued',2)];slow=stage;stream=streaming;const mark=requests.length,oldCanceled=canceled.length;
   await seed(fixtures);await enter();await run();await until(()=>held.has(stage));await dialog().getByRole('button',{name:'停止校验',exact:true}).click();await until(()=>canceled.length===oldCanceled+1);
   const data=await stored();assert.equal(data.find(s=>s.bookSourceName==='Fast').checkResult.status,'ok');assert.ok(data.find(s=>s.bookSourceName==='Fast').checkResult.time>1);for(const expected of fixtures.slice(1))assert.deepEqual(data.find(s=>s.bookSourceUrl===expected.bookSourceUrl),expected);assert.ok(!requests.slice(mark).some(r=>r.name==='Queued'));
   slow='';await run();await complete(3);assert.ok((await stored()).every(s=>s.checkResult.status==='ok'));await dialog().getByRole('button',{name:'关闭',exact:true}).click();
  }
  for(const action of ['close','escape','unmount']){
   slow='search';stream=false;await seed([source('Target')]);await enter();await run();await until(()=>held.has('search'));const mark=canceled.length;
   if(action==='close')await dialog().getByRole('button',{name:'关闭',exact:true}).click();
   else if(action==='escape'){await dialog().getByRole('button',{name:'停止校验',exact:true}).focus();await page.keyboard.press('Escape');}
   else await page.reload();
   await until(()=>canceled.length===mark+1);assert.deepEqual(await stored(),[source('Target')]);
  }
  slow='';fail=true;await seed([source('Target')]);await enter();await run();await complete();assert.equal((await stored())[0].checkResult.status,'error');fail=false;await run();await until(async()=> (await stored())[0].checkResult.status==='ok');await until(()=>dialog().getByRole('button',{name:'校验当前列表',exact:true}).isEnabled());
  for(const action of ['edit','delete','recreate']){
   slow='chapter';stream=false;await seed([source('Target')]);await enter();await run();await until(()=>held.has(slow));
   const expected=await page.evaluate(async({action,key})=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const tx=db.transaction(['sources','sourceRevisions'],'readwrite'),store=tx.objectStore('sources');const current=await new Promise(resolve=>{const q=store.get(key);q.onsuccess=()=>resolve(q.result);});store.delete(key);tx.objectStore('sourceRevisions').delete(key);if(action!=='delete'){if(action==='edit'){current.bookSourceGroup='Changed';current.extra={concurrent:true};}store.put(current,key);tx.objectStore('sourceRevisions').put(crypto.randomUUID(),key);}await new Promise(resolve=>tx.oncomplete=resolve);db.close();return action==='delete'?[]:[current];},{action,key:source('Target').bookSourceUrl});
   const release=held.get(slow);slow='';release();await dialog().getByText('Target：书源已变更或删除，未保存校验结果',{exact:false}).waitFor();await dialog().getByRole('button',{name:'停止校验',exact:true}).waitFor({state:'hidden'});assert.deepEqual(await stored(),expected);
  }
  slow='';const selectedFixtures=[source('First'),source('Target',1),source('Last',2)];await seed(selectedFixtures);await page.getByRole('button',{name:'Target',exact:true}).click();assert.ok(await page.getByRole('checkbox',{name:'选择 Target',exact:true}).isChecked());const mark=requests.length;await enter();await run(true);await until(()=>dialog().getByRole('button',{name:'校验选中',exact:true}).isEnabled());assert.deepEqual([...new Set(requests.slice(mark).map(r=>r.name))],['Target']);const selectedData=await stored();for(const expected of [selectedFixtures[0],selectedFixtures[2]])assert.deepEqual(selectedData.find(s=>s.bookSourceUrl===expected.bookSourceUrl),expected);
  await seed([{...source('Target'),bookSourceName:'Public long name '+('unbroken'.repeat(70))}]);await enter();await run();await complete();let layouts=0,safeAreas=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){
    const style=safe?await page.addStyleTag({content:css(insets)}):null;const bounds=await dialog().boundingBox();assert.ok(bounds.x>=(safe?insets.left:0)&&bounds.y>=(safe?insets.top:0)&&bounds.x+bounds.width<=width-(safe?insets.right:0)+1&&bounds.y+bounds.height<=height-(safe?insets.bottom:0)+1,JSON.stringify({width,height,safe,bounds}));
    const boxes=await dialog().locator('button,input:not([type=checkbox]),.check-line').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));assert.ok(boxes.every(b=>b.width>=44&&b.height>=44),JSON.stringify({width,height,boxes}));assert.ok(await dialog().evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await dialog().getByRole('button',{name:'关闭',exact:true}).scrollIntoViewIfNeeded();const close=await dialog().getByRole('button',{name:'关闭',exact:true}).boundingBox();assert.ok(close.y>=bounds.y&&close.y+close.height<=bounds.y+bounds.height+1);
    await dialog().getByRole('textbox',{name:'校验关键词',exact:true}).focus();await page.keyboard.press('End');
    if(style){await style.evaluate(el=>el.remove());safeAreas++;}else layouts++;
   }
  }
  await dialog().getByRole('button',{name:'关闭',exact:true}).focus();await page.keyboard.press('Enter');await dialog().waitFor({state:'hidden'});assert.deepEqual(errors,[]);
  return {engine,requests:requests.length,serverVerifiedCancellations:canceled.length,fourStagesHeadersAndBody:true,completedAndQueuedPreserved:true,freshRetry:true,closeEscapeUnmount:true,ordinaryFailureRetry:true,selectedOnly:true,concurrentEditDeleteRecreateRejected:true,layouts,syntheticSafeAreas:safeAreas,keyboardAndLongLogScroll:true};
 }catch(error){if(page&&process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,'source-check-'+engine+'-failure.png')}).catch(()=>{});throw error;}finally{await browser.close();}
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));console.log(JSON.stringify(await check()));})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();});
