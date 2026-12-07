const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..'),fixture=require('./fixtures/search-empty-recovery.json');
const requests=[],canceled=[];let mode='normal';
const longName='Alpha Public '+('Long public source label '.repeat(8));
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://public.test');
 if(url.pathname.startsWith('/public/')){
  requests.push(req.url);let done=false;res.on('finish',()=>{done=true;});res.on('close',()=>{if(!done)canceled.push(req.url);});if(mode==='slow')return;
  if(mode==='error'){res.writeHead(503);res.end('Public source failure');return;}
  const id=url.pathname.split('/').at(-1),rows=mode==='empty'&&id==='Alpha'?[]:fixture.results[id];
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(rows.map(row=>({...row,url:'http://'+req.headers.host+'/'+id+'/'+row.id}))));return;
 }
 const file=path.resolve(root,'dist',url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
async function until(check){const end=Date.now()+12000;while(!check()){if(Date.now()>end)throw Error('Public empty recovery HTTP timeout '+JSON.stringify({requests,canceled}));await new Promise(resolve=>setTimeout(resolve,20));}}
function css(insets){return [...fs.readFileSync(path.join(root,'dist/index.html'),'utf8').matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(m=>fs.readFileSync(path.join(root,'dist',m[1]),'utf8')).join('\n').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px');}
async function check(){
 const engine=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
 if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[engine].launch(options),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
  await page.evaluate(async({fixture,origin,longName})=>{
   const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const tx=db.transaction(['sources','settings'],'readwrite');tx.objectStore('sources').clear();
   for(const {id,...value} of fixture.sources){const source={...value,bookSourceName:id==='Alpha'?longName:value.bookSourceName,bookSourceUrl:origin+'/'+id,searchUrl:origin+'/public/'+id+'?page={{page}}&key={{key}}',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',bookUrl:'$.url'}};tx.objectStore('sources').put(source,source.bookSourceUrl);}
   tx.objectStore('settings').put(fixture.options,'searchOptions');await new Promise(resolve=>tx.oncomplete=resolve);db.close();
  },{fixture,origin,longName});await page.reload();
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const names=[...db.objectStoreNames].filter(n=>n!=='sourceRevisions'),tx=db.transaction(names),data={};await Promise.all(names.map(async name=>{const store=tx.objectStore(name),get=method=>new Promise(resolve=>{const q=store[method]();q.onsuccess=()=>resolve(q.result);});data[name]=await Promise.all([get('getAllKeys'),get('getAll')]);}));db.close();return data;});
  const savedOptions=async()=>{const s=await snapshot();return s.settings[1][s.settings[0].indexOf('searchOptions')];};
  const button=name=>page.getByRole('button',{name,exact:true}),names=()=>page.locator('.original-search-result h3>span').allTextContents();
  const settled=()=>button('停止搜索').waitFor({state:'detached'}),state=()=>page.locator('.search-empty');
  const open=async()=>{await button('搜索书籍').click();await page.getByRole('textbox',{name:'书名或作者',exact:true}).fill('Public');await button('开始搜索').click();};
  await open();await until(()=>requests.length===1);await settled();assert.deepEqual(await names(),[]);assert.equal(await button('改用全部书源搜索').count(),0);await button('关闭精准搜索并重搜').waitFor();const before=await snapshot();
  await button('查看屏蔽规则').click();assert.equal(await page.getByRole('textbox',{name:'屏蔽关键词',exact:true}).inputValue(),'Blocked');await button('取消').click();assert.deepEqual(await snapshot(),before);assert.equal(requests.length,1);
  let layouts=0,safeAreas=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){const style=safe?await page.addStyleTag({content:css(insets)}):null;assert.ok(await page.getByRole('dialog',{name:'搜索',exact:true}).evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    for(const control of await state().getByRole('button').all()){await control.evaluate(el=>el.scrollIntoView({block:'center'}));const box=await control.boundingBox();assert.ok(box.width>=44&&box.height>=44&&box.x>=(safe?insets.left:0)-1&&box.x+box.width<=width-(safe?insets.right:0)+1,JSON.stringify({width,height,safe,box}));assert.ok(box.y>=-1&&box.y+Math.min(box.height,44)<=height-(safe?insets.bottom:0)+1,JSON.stringify({width,height,safe,box,insets}));}
    if(style){await style.evaluate(el=>el.remove());safeAreas++;}else layouts++;
   }
  }
  await page.setViewportSize({width:390,height:844});await page.getByRole('textbox',{name:'书名或作者',exact:true}).fill('Unsubmitted');await page.keyboard.press('Escape');await button('关闭精准搜索并重搜').focus();await page.keyboard.press('Enter');await until(()=>requests.length===2);await settled();assert.deepEqual(await names(),['Other result']);assert.ok(requests[1].includes('key=Public')&&requests[1].includes('page=1'));assert.deepEqual(await savedOptions(),{...fixture.options,precise:false});const relaxed=await snapshot();
  before.settings[1][before.settings[0].indexOf('searchOptions')]={...fixture.options,precise:false};assert.deepEqual(relaxed,before);
  await page.getByRole('dialog',{name:'搜索',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();await page.reload();await open();await until(()=>requests.length===3);await settled();assert.deepEqual(await names(),['Other result']);assert.deepEqual(await snapshot(),relaxed);
  mode='slow';await button('开始搜索').click();await until(()=>requests.length===4);assert.equal(await state().count(),0);await button('停止搜索').click();await until(()=>canceled.length===1);assert.equal(await state().textContent(),'搜索已停止');assert.deepEqual(await snapshot(),relaxed);assert.equal(await state().getByRole('button').count(),0);
  mode='error';await button('开始搜索').click();await until(()=>requests.length===5);await settled();assert.equal(await state().textContent(),'书源搜索失败，请查看日志');assert.equal(await state().getByRole('button').count(),0);await button('1 个书源搜索失败，查看日志').click();assert.ok((await page.getByRole('dialog',{name:'日志',exact:true}).textContent()).includes('HTTP 503'));await page.getByRole('dialog',{name:'日志',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();assert.deepEqual(await snapshot(),relaxed);
  mode='empty';await button('开始搜索').click();await until(()=>requests.length===6);await settled();await button('改用全部书源搜索').click();await until(()=>requests.length===8);await settled();assert.deepEqual(await names(),['Public alternative']);assert.deepEqual(await savedOptions(),{...fixture.options,precise:false,scope:'all',selected:[]});
  const final=await snapshot();for(const name of Object.keys(relaxed).filter(n=>n!=='settings'))assert.deepEqual(final[name],relaxed[name]);assert.deepEqual(errors,[]);
  return {engine,requests:requests.length,serverVerifiedCancellations:canceled.length,explicitPrecisionRecovery:true,scopeAndExclusionPreserved:true,committedKeywordPageOne:true,ignoredAndFilterCancelSnapshotExact:true,reloadPersists:true,stoppedAndErrorsDistinct:true,explicitAllRecovery:true,layouts,syntheticSafeAreas:safeAreas,keyboard:true};
 }catch(error){if(page&&process.env.RSS_CHECK_FAILURE_SCREENSHOT)await page.screenshot({path:process.env.RSS_CHECK_FAILURE_SCREENSHOT,fullPage:true});throw error;}finally{await browser.close();}
}
server.listen(0,'127.0.0.1',()=>check().then(value=>console.log(JSON.stringify(value))).catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();}));
