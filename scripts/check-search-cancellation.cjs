const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..');
const requests=[],canceled=[];
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname.startsWith('/public/')){
  requests.push(req.url);res.setHeader('Content-Type','text/html; charset=utf-8');
  if(url.pathname.includes('slow')){
   res.on('close',()=>{if(!res.writableEnded)canceled.push(req.url);});
   if(url.pathname.includes('body')){res.writeHead(200);res.write('<a href="/book">Partial');}
   return;
  }
  res.end('<a href="/book/'+url.searchParams.get('page')+'">Public '+url.searchParams.get('key')+' '+url.searchParams.get('page')+'</a>');return;
 }
 const file=path.resolve(root,'dist',url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
async function until(check){const deadline=Date.now()+12000;while(!check()){if(Date.now()>deadline)throw Error('Public server condition timed out: '+JSON.stringify({requests,canceled}));await new Promise(resolve=>setTimeout(resolve,20));}}
function css(insets){const html=fs.readFileSync(path.join(root,'dist/index.html'),'utf8');return [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(match=>fs.readFileSync(path.join(root,'dist',match[1]),'utf8')).join('\n').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px');}
async function check(){
 const engine=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
 if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[engine].launch(options),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
  const rule={bookList:'a',name:'text',bookUrl:'href'};
  const source=(name,route)=>({bookSourceUrl:origin+'/'+name,bookSourceName:name,enabled:true,enabledExplore:true,searchUrl:origin+'/public/'+route+'?key={{key}}&page={{page}}',ruleSearch:rule,ruleExplore:rule});
  const seed=async sources=>{
   await page.evaluate(async sources=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const tx=db.transaction(['sources','settings'],'readwrite');tx.objectStore('sources').clear();for(const s of sources)tx.objectStore('sources').put(s,s.bookSourceUrl);tx.objectStore('settings').put({...await new Promise(resolve=>{const q=tx.objectStore('settings').get('reader');q.onsuccess=()=>resolve(q.result);}),showExplore:true},'reader');await new Promise(resolve=>tx.oncomplete=resolve);db.close();},sources);
   await page.reload();await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
  };
  const enter=()=>page.getByRole('button',{name:'搜索书籍',exact:true}).click();
  const run=async word=>{await page.getByRole('textbox',{name:'书名或作者',exact:true}).fill(word);await page.getByRole('button',{name:'开始搜索',exact:true}).click();};
  const leave=()=>page.getByRole('dialog',{name:'搜索',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();
  let discoveryLayouts=0,discoverySafeAreas=0;
  const checkDiscoveryLayout=async()=>{
   for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
    await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
    for(const safe of [false,true]){
     const style=safe?await page.addStyleTag({content:css(insets)}):null;
     const controls=page.locator('.explore-heading,.explore-kinds button,.explore-kinds input,.explore-loading button');
     const boxes=await controls.evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));assert.ok(boxes.every(b=>b.width>=44&&b.height>=44),JSON.stringify({width,height,boxes}));
     assert.ok(await page.locator('.explore-categories').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
     const stop=await page.getByRole('button',{name:'停止加载',exact:true}).boundingBox();assert.ok(stop.x>=0&&stop.y>=0&&stop.x+stop.width<=width+1&&stop.y+stop.height<=height+1);
     if(style){await style.evaluate(el=>el.remove());discoverySafeAreas++;}else discoveryLayouts++;
    }
   }
   await page.setViewportSize({width:390,height:844});
  };
  await seed([source('Fast','fast'),source('Headers','slow-header'),source('Body','slow-body')]);await enter();await run('First');
  await until(()=>requests.filter(u=>u.includes('slow')).length===2);await page.getByRole('button',{name:/Public First 1/}).waitFor();
  await page.getByRole('button',{name:'停止搜索',exact:true}).click();await until(()=>canceled.length===2);assert.ok(await page.getByRole('button',{name:/Public First 1/}).isVisible());
  await page.getByRole('button',{name:'加载下一页',exact:true}).click();await until(()=>requests.filter(u=>u.includes('slow')).length===4);await page.getByRole('button',{name:/Public First 2/}).waitFor();await page.getByRole('button',{name:'停止搜索',exact:true}).click();await until(()=>canceled.length===4);
  assert.ok(requests.filter(u=>u.includes('slow')).every(u=>u.includes('page=1')));assert.ok(!await page.getByText(/个书源搜索失败/).count());await leave();
  await seed([{...source('Replace','fast'),mainJs:'function search(key,page){var address="'+origin+'/public/"+(key==="Fresh"?"fast":"slow-header")+"?key="+key+"&page="+page;var body=java.ajax(address);return [{name:key,author:"Public",bookUrl:"'+origin+'/"+key}]}'}]);
  await enter();await run('Old');await until(()=>requests.some(u=>u.includes('key=Old')));await run('Fresh');await until(()=>canceled.some(u=>u.includes('key=Old')));await page.locator('.original-search-result h3').filter({hasText:'Fresh'}).waitFor();assert.equal(await page.locator('.original-search-result h3').filter({hasText:'Old'}).count(),0);
  await run('Leaving');await until(()=>requests.some(u=>u.includes('key=Leaving')));await leave();await until(()=>canceled.some(u=>u.includes('key=Leaving')));
  await seed([{...source('Library','fast'),jsLib:JSON.stringify({public:origin+'/public/slow-library'})}]);await enter();await run('Library');await until(()=>requests.some(u=>u.endsWith('slow-library')));await page.getByRole('button',{name:'停止搜索',exact:true}).click();await until(()=>canceled.some(u=>u.endsWith('slow-library')));await leave();
  await seed([{...source('Discovery','fast'),exploreUrl:'@js:java.ajax("'+origin+'/public/slow-categories")'}]);
  await page.getByRole('button',{name:'发现',exact:true}).click();await page.getByRole('button',{name:'Discovery',exact:true}).click();await until(()=>requests.some(u=>u.endsWith('slow-categories')));await page.getByRole('button',{name:'停止加载',exact:true}).click();await until(()=>canceled.some(u=>u.endsWith('slow-categories')));
  await page.getByRole('button',{name:'重新加载',exact:true}).click();await until(()=>requests.filter(u=>u.endsWith('slow-categories')).length===2);await page.getByRole('button',{name:'Discovery',exact:true}).click();await until(()=>canceled.filter(u=>u.endsWith('slow-categories')).length===2);
  await page.getByRole('button',{name:'书架',exact:true}).click();
  await seed([{...source('Controls','fast'),exploreUrl:JSON.stringify([{title:'Action',type:'button',action:'java.ajax("'+origin+'/public/slow-action")'},{title:'Category',url:origin+'/public/fast?key=Explore&page={{page}}'},{title:'Text',type:'text',action:'java.ajax("'+origin+'/public/slow-text")'}])}]);
  await page.getByRole('button',{name:'发现',exact:true}).click();await page.getByRole('button',{name:'Controls',exact:true}).click();await page.getByRole('button',{name:'Action',exact:true}).click();await until(()=>requests.some(u=>u.endsWith('slow-action')));await checkDiscoveryLayout();await page.getByRole('button',{name:'Action',exact:true}).click();await page.getByRole('button',{name:'停止加载',exact:true}).click();await until(()=>canceled.some(u=>u.endsWith('slow-action')));assert.equal(requests.filter(u=>u.endsWith('slow-action')).length,1);
  await page.getByRole('button',{name:'重新加载',exact:true}).click();await page.getByRole('button',{name:'Action',exact:true}).click();await until(()=>requests.filter(u=>u.endsWith('slow-action')).length===2);await page.getByRole('button',{name:'Category',exact:true}).click();await until(()=>canceled.filter(u=>u.endsWith('slow-action')).length===2);await page.getByRole('button',{name:/Public Explore 1/}).waitFor();await leave();
  await page.getByRole('button',{name:'重新加载',exact:true}).click();await page.getByRole('textbox',{name:'Text',exact:true}).fill('Public');await page.getByRole('button',{name:'书架',exact:true}).click();await page.waitForTimeout(700);assert.equal(requests.filter(u=>u.endsWith('slow-text')).length,0);
  await enter();await run('SlowLayout');
  let layouts=0,safeAreas=0;
  await leave();await seed([source('Layout','slow-header')]);await enter();await run('Layout');await until(()=>requests.some(u=>u.includes('key=Layout')));
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){
    const style=safe?await page.addStyleTag({content:css(insets)}):null;
    for(const name of ['停止搜索','开始搜索']){const box=await page.getByRole('button',{name,exact:true}).boundingBox();assert.ok(box.width>=44&&box.height>=44,JSON.stringify({name,box}));assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=width+1&&box.y+box.height<=height+1,JSON.stringify({width,height,name,box}));if(safe&&name==='停止搜索')assert.ok(box.x>=insets.left&&box.x+box.width<=width-insets.right&&box.y+box.height<=height-insets.bottom);}
    assert.ok(await page.locator('.book-search-page').evaluate(el=>el.scrollWidth<=el.clientWidth+1));if(style){await style.evaluate(el=>el.remove());safeAreas++;}else layouts++;
   }
  }
  await page.getByRole('button',{name:'停止搜索',exact:true}).focus();await page.keyboard.press('Enter');await until(()=>canceled.some(u=>u.includes('key=Layout')));assert.ok(!await page.getByText(/个书源搜索失败/).count());
  assert.deepEqual(errors,[]);return {engine,layouts,syntheticSafeAreas:safeAreas,discoveryLayouts,discoverySafeAreas,serverVerifiedCancellations:canceled.length,requests:requests.length,headersAndBodyCanceled:true,paginationPreserved:true,replacementAndUnmount:true,scriptAndLibrary:true,discoveryActionsAndDebounce:true,categoryNavigationCancellation:true,keyboardStop:true};
 }catch(error){if(page&&process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,'search-cancel-'+engine+'-failure.png')}).catch(()=>{});throw error;}finally{await browser.close();}
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));console.log(JSON.stringify(await check()));})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();});
