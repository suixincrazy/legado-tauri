const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..');
const requests=[],canceled=[],held=new Map();let slow='',stream=false,fail='',category='First';
const bodies={search:'<a href="/public/book">Public book</a>',explore:'<a href="/public/book">Public discovery</a>',book:'<a href="/public/toc">Contents</a>',toc:'<a href="/public/chapter">Chapter</a>',chapter:'<script>window.publicInjected=true</script>\n<p>Public body '+('Long public text '.repeat(120))+'</p>',nested:'Nested response'};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname.startsWith('/public/')){
  const stage=url.pathname.split('/')[2];requests.push(stage);res.setHeader('Content-Type',stage==='categories'?'application/json':'text/html; charset=utf-8');
  const body=stage==='categories'?JSON.stringify([{title:category,url:'/public/explore'},{title:'Other',url:'/public/explore'}]):bodies[stage]||'';
  if(stage===slow){held.set(stage,()=>res.end(body));res.on('close',()=>{held.delete(stage);if(!res.writableEnded)canceled.push(stage);});if(stream){res.writeHead(200);res.write(stage==='categories'?' ':'<!-- pending -->');}return;}
  if(stage===fail){res.writeHead(503);res.end('Public unavailable');return;}
  res.end(body);return;
 }
 const file=path.resolve(root,'dist',url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
async function until(check){const end=Date.now()+12000;while(!await check()){if(Date.now()>end)throw Error('Debugger condition timed out: '+JSON.stringify({requests,canceled,slow}));await new Promise(resolve=>setTimeout(resolve,20));}}
function css(insets){const html=fs.readFileSync(path.join(root,'dist/index.html'),'utf8');return [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(match=>fs.readFileSync(path.join(root,'dist',match[1]),'utf8')).join('\n').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px');}
async function check(){
 const engine=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
 if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[engine].launch(options),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
  const source={bookSourceUrl:origin+'/public/source',bookSourceName:'Public debugger',enabled:true,extra:{preserved:true},searchUrl:origin+'/public/search?q={{key}}',exploreUrl:'@js:JSON.parse(java.ajax("'+origin+'/public/categories"))',ruleSearch:{bookList:'a',name:'text',bookUrl:'href'},ruleBookInfo:{tocUrl:'a@href'},ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'},ruleContent:{content:'p@text@js:java.ajax("'+origin+'/public/nested"); for(var i=0;i<310;i++)java.log("Public log "+i); result'}};
  await page.evaluate(async source=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const tx=db.transaction('sources','readwrite');tx.objectStore('sources').clear();tx.objectStore('sources').put(source,source.bookSourceUrl);await new Promise(resolve=>tx.oncomplete=resolve);db.close();},source);await page.reload();
  await page.waitForFunction(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const config=await new Promise(resolve=>{const q=db.transaction('settings').objectStore('settings').get('backupConfig');q.onsuccess=()=>resolve(q.result);});db.close();return !!config?.deviceName;});
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),out={};for(const name of db.objectStoreNames)if(name!=='backups')out[name]=await new Promise(resolve=>{const q=db.transaction(name).objectStore(name).getAll();q.onsuccess=()=>resolve(q.result);});db.close();return out;});
  const dialog=()=>page.getByRole('dialog',{name:'调试源',exact:true});
  const enter=async()=>{await page.getByRole('button',{name:'我的',exact:true}).click();await page.getByRole('button',{name:/^书源管理/}).click();await page.getByRole('button',{name:'编辑 Public debugger',exact:true}).click();await page.getByRole('button',{name:'调试源',exact:true}).click();};
  const open=async()=>{await page.getByRole('button',{name:'调试源',exact:true}).click();};
  const settled=()=>dialog().getByRole('button',{name:'停止加载发现',exact:true}).waitFor({state:'hidden'});
  const run=async value=>{await dialog().getByRole('textbox',{name:'调试输入',exact:true}).fill(value);await dialog().getByRole('button',{name:'开始调试',exact:true}).click();};
  const complete=async()=>{await dialog().getByText(/︽正文页解析完成/).waitFor();await dialog().getByRole('button',{name:'停止调试',exact:true}).waitFor({state:'hidden'});};
  const refresh=async()=>{await dialog().getByRole('button',{name:'调试菜单',exact:true}).click();await dialog().getByRole('menuitem',{name:'刷新发现',exact:true}).click();};
  const raw=async(label,body)=>{await dialog().getByRole('button',{name:'调试菜单',exact:true}).click();await dialog().getByRole('menuitem',{name:label,exact:true}).click();const view=page.getByRole('dialog',{name:label,exact:true});assert.equal(await view.locator('pre').textContent(),body);assert.equal(await view.locator('script').count(),0);await view.getByRole('button',{name:'关闭',exact:true}).click();};
  await enter();await settled();const baseline=await snapshot();
  for(const value of ['Public','分类::'+origin+'/public/explore',origin+'/public/book','++'+origin+'/public/toc','--'+origin+'/public/chapter']){await run(value);await complete();await raw('正文源码',bodies.chapter);assert.ok(await dialog().locator('.source-debug-log li').count()<=300);const logs=await dialog().locator('.source-debug-log pre').allTextContents();assert.equal(logs.filter(text=>/^Public log \d+$/.test(text)).length,100);assert.ok(logs.includes('Public log 99'));assert.ok(!logs.includes('Public log 100'));}
  await run('Public');await complete();for(const [label,stage] of [['搜索源码','search'],['书籍源码','book'],['目录源码','toc']])await raw(label,bodies[stage]);assert.equal(await page.evaluate(()=>window.publicInjected),undefined);
  for(const stage of ['search','explore','book','toc','chapter'])for(const streaming of [false,true]){
   slow=stage;stream=streaming;const mark=canceled.length;await run(stage==='explore'?'分类::'+origin+'/public/explore':'Public');await until(()=>held.has(stage));const count=requests.length;await dialog().getByRole('button',{name:'停止调试',exact:true}).click();await until(()=>canceled.length>=mark+1);assert.equal(requests.length,count);assert.ok((await dialog().textContent()).includes('已停止调试'));if(stage==='book')await raw('搜索源码',bodies.search);
   slow='';await run('Public');await complete();
  }
  fail='search';await run('Public');await dialog().getByRole('button',{name:'停止调试',exact:true}).waitFor({state:'hidden'});assert.ok((await dialog().textContent()).includes('503'));fail='';await run('Public');await complete();
  for(const streaming of [false,true]){slow='categories';stream=streaming;const mark=canceled.length;await refresh();await until(()=>held.has(slow));await dialog().getByRole('button',{name:'停止加载发现',exact:true}).click();await until(()=>canceled.length>=mark+1);slow='';category='After stop '+streaming;await dialog().getByRole('button',{name:'重新加载发现',exact:true}).click();await settled();await dialog().getByRole('button',{name:category+'::/public/explore',exact:true}).waitFor();}
  fail='categories';await refresh();await settled();await dialog().getByRole('alert').waitFor();fail='';await dialog().getByRole('button',{name:'重新加载发现',exact:true}).click();await settled();
  slow='categories';stream=false;let mark=canceled.length;await refresh();await until(()=>held.has(slow));slow='';await run('Public');await until(()=>canceled.length>=mark+1);await complete();
  slow='search';mark=canceled.length;await run('Public');await until(()=>held.has(slow));slow='';category='Replaced';await refresh();await until(()=>canceled.length>=mark+1);await settled();await dialog().getByRole('button',{name:'Replaced::/public/explore',exact:true}).waitFor();
  slow='categories';mark=canceled.length;await refresh();await until(()=>held.has(slow));slow='';category='Newest';await refresh();await until(()=>canceled.length>=mark+1);await settled();await dialog().getByRole('button',{name:'Newest::/public/explore',exact:true}).waitFor();
  assert.deepEqual(await snapshot(),baseline);
  for(const mode of ['debug','discovery'])for(const action of ['close','escape','unmount']){
   slow=mode==='debug'?'search':'categories';stream=false;const mark=canceled.length;if(mode==='debug')await run('Public');else await refresh();await until(()=>held.has(slow));
   if(action==='close')await dialog().locator(':scope > header').getByRole('button',{name:'关闭',exact:true}).click();else if(action==='escape')await page.keyboard.press('Escape');else await page.reload();await until(()=>canceled.length>=mark+1);slow='';if(action==='unmount')await enter();else await open();await settled();
  }
  const after=await snapshot();delete after.sourceRevisions;delete baseline.sourceRevisions;assert.deepEqual(after,baseline);
  let layouts=0,safeAreas=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){
    const style=safe?await page.addStyleTag({content:css(insets)}):null;await dialog().getByRole('textbox',{name:'调试输入',exact:true}).focus();
    const boxes=await dialog().locator('header button,header input,.source-debug-hints button,.source-debug-hints select').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));assert.ok(boxes.every(b=>b.width>=44&&b.height>=44&&b.x>=(safe?insets.left:0)-1&&b.x+b.width<=width-(safe?insets.right:0)+1),JSON.stringify({width,height,safe,boxes}));
    assert.ok(await dialog().evaluate(el=>el.scrollWidth<=el.clientWidth+1));await run('Public');await complete();const log=dialog().locator('.source-debugger');await log.evaluate(el=>el.scrollTop=el.scrollHeight);assert.ok(await log.evaluate(el=>el.scrollTop>0));
    await dialog().getByRole('button',{name:'调试菜单',exact:true}).click();const menu=dialog().getByRole('menu',{name:'调试菜单',exact:true});await menu.getByRole('menuitem',{name:'帮助',exact:true}).scrollIntoViewIfNeeded();const b=await menu.boundingBox();assert.ok(b.y>=0&&b.y+b.height<=height-(safe?insets.bottom:0)+1);await page.keyboard.press('Escape');
    if(style){await style.evaluate(el=>el.remove());safeAreas++;}else layouts++;
   }
  }
  await page.setViewportSize({width:390,height:360});slow='search';mark=canceled.length;await run('Keyboard');await until(()=>held.has(slow));await dialog().getByRole('button',{name:'停止调试',exact:true}).focus();await page.keyboard.press('Enter');await until(()=>canceled.length>=mark+1);slow='';assert.deepEqual(errors,[]);
  return {engine,requests:requests.length,serverVerifiedCancellations:canceled.length,fiveEntryModes:true,headersAndStreamingBody:true,completedRawAndBoundedLogs:true,exactTextNoExecution:true,failureRetry:true,discoveryReplacementAndRetry:true,closeEscapeUnmount:true,persistentCollectionsPreserved:true,layouts,syntheticSafeAreas:safeAreas,keyboardAndLongLogScroll:true};
 }catch(error){if(page&&process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,'source-debugger-'+engine+'-failure.png')}).catch(()=>{});throw error;}finally{await browser.close();}
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));console.log(JSON.stringify(await check()));})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();});
