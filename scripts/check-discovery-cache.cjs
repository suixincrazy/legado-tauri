const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..');
let title='First',slow=false,requests=0,canceled=0;
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname==='/public/categories'){
  requests++;res.setHeader('Content-Type','application/json');
  if(slow){res.on('close',()=>{if(!res.writableEnded)canceled++;});return;}
  res.end(JSON.stringify([{title,url:'/public/books'},{title:'Order',type:'select',chars:['Old','New'],default:'Old',viewName:'"Current "+infoMap.get("Order")'},{title:'Script refresh',type:'button',action:'source.refreshExplore();'}]));return;
 }
 const file=path.resolve(root,'dist',url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
async function until(check){const end=Date.now()+12000;while(!check()){if(Date.now()>end)throw Error('Public cache server condition timed out');await new Promise(resolve=>setTimeout(resolve,20));}}
function css(insets){const html=fs.readFileSync(path.join(root,'dist/index.html'),'utf8');return [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(match=>fs.readFileSync(path.join(root,'dist',match[1]),'utf8')).join('\n').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px');}
async function check(){
 const engine=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
 if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[engine].launch(options),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
  const source={bookSourceUrl:origin+'/public/source',bookSourceName:'Public cache',enabled:true,enabledExplore:true,exploreUrl:'@js:java.ajax("'+origin+'/public/categories")'};
  const seed=async patch=>page.evaluate(async({source,patch})=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const tx=db.transaction(['sources','settings'],'readwrite');tx.objectStore('sources').put({...source,...patch},source.bookSourceUrl);const q=tx.objectStore('settings').get('reader');q.onsuccess=()=>tx.objectStore('settings').put({...q.result,showDiscovery:true},'reader');await new Promise(resolve=>tx.oncomplete=resolve);db.close();},{source,patch});
  await seed({});await page.reload();await page.getByRole('button',{name:'发现',exact:true}).click();
  const heading=()=>page.getByRole('button',{name:'Public cache',exact:true});
  const refresh=async()=>{await heading().click({button:'right'});await page.getByRole('button',{name:'刷新',exact:true}).click();};
  await heading().click();await page.getByRole('button',{name:'First',exact:true}).waitFor();assert.equal(requests,1);
  await page.getByRole('combobox',{name:'Current Old',exact:true}).selectOption('New');await page.getByRole('combobox',{name:'Current New',exact:true}).waitFor();title='Second';
  await heading().click();await heading().click();await page.getByRole('button',{name:'First',exact:true}).waitFor();assert.equal(requests,1);await page.getByRole('combobox',{name:'Current New',exact:true}).waitFor();
  await page.reload();await page.getByRole('button',{name:'发现',exact:true}).click();await heading().click();await page.getByRole('button',{name:'First',exact:true}).waitFor();assert.equal(requests,1);
  await refresh();await page.getByRole('button',{name:'Second',exact:true}).waitFor();assert.equal(requests,2);await page.getByRole('combobox',{name:'Current New',exact:true}).waitFor();
  title='Third';await page.getByRole('button',{name:'Script refresh',exact:true}).click();await page.getByRole('button',{name:'Third',exact:true}).waitFor();assert.equal(requests,3);
  title='Edited';await seed({header:'{"Public":"changed"}'});await page.reload();await page.getByRole('button',{name:'发现',exact:true}).click();await heading().click();await page.getByRole('button',{name:'Edited',exact:true}).waitFor();assert.equal(requests,4);
  let layouts=0,safeAreas=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){
    const style=safe?await page.addStyleTag({content:css(insets)}):null;
    const boxes=await page.locator('.explore-heading,.explore-kinds button,.explore-kinds select').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));assert.ok(boxes.every(b=>b.width>=44&&b.height>=44),JSON.stringify({width,height,boxes}));
    assert.ok(await page.locator('.explore-categories').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(style){await style.evaluate(el=>el.remove());safeAreas++;}else layouts++;
   }
  }
  await page.setViewportSize({width:390,height:844});slow=true;await refresh();await until(()=>requests===5);await page.getByRole('button',{name:'停止加载',exact:true}).click();await until(()=>canceled===1);
  slow=false;title='After stop';await page.getByRole('button',{name:'重新加载',exact:true}).click();await page.getByRole('button',{name:'After stop',exact:true}).waitFor();assert.equal(requests,6);
  slow=true;await refresh();await until(()=>requests===7);await heading().click();await until(()=>canceled===2);
  slow=false;title='After close';await heading().click();await page.getByRole('button',{name:'After close',exact:true}).waitFor();assert.equal(requests,8);
  await heading().click();await heading().click();await page.getByRole('button',{name:'After close',exact:true}).waitFor();assert.equal(requests,8);
  title='Keyboard';await page.getByRole('button',{name:'Script refresh',exact:true}).focus();await page.keyboard.press('Enter');await page.getByRole('button',{name:'Keyboard',exact:true}).waitFor();assert.equal(requests,9);
  assert.deepEqual(errors,[]);return {engine,requests,serverVerifiedCancellations:canceled,layouts,syntheticSafeAreas:safeAreas,reopenAndReloadCache:true,explicitAndScriptRefresh:true,sourceConfigurationInvalidation:true,currentControls:true,stopAndUnmountRetry:true,keyboard:true};
 }catch(error){if(page&&process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,'discovery-cache-'+engine+'-failure.png')}).catch(()=>{});throw error;}finally{await browser.close();}
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));console.log(JSON.stringify(await check()));})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();});
