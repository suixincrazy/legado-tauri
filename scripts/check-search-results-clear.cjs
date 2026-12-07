const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..'),fixture=require('./fixtures/search-results-clear.json');
const requests=[],canceled=[];let mode='normal';const longName='Public source '+'LongSource'.repeat(18);
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://public.test');
 if(url.pathname.startsWith('/public/')){
  requests.push(req.url);let done=false;res.on('finish',()=>{done=true;});res.on('close',()=>{if(!done)canceled.push(req.url);});if(mode==='slow')return;
  if(mode==='error'){res.writeHead(503);res.end('Public failure');return;}
  const page=Number(url.searchParams.get('page'));res.setHeader('Content-Type','application/json');res.end(JSON.stringify(fixture.rows.map(row=>({...row,url:row.url+'/'+page,name:row.name+' '+page}))));return;
 }
 const file=path.resolve(root,'dist',url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
async function until(check){const end=Date.now()+12000;while(!check()){if(Date.now()>end)throw Error('Public clear HTTP timeout '+JSON.stringify({requests,canceled}));await new Promise(resolve=>setTimeout(resolve,20));}}
function css(insets){return [...fs.readFileSync(path.join(root,'dist/index.html'),'utf8').matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(m=>fs.readFileSync(path.join(root,'dist',m[1]),'utf8')).join('\n').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px');}
async function check(){
 const engine=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
 if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[engine].launch(options),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
  await page.evaluate(async({fixture,origin,longName})=>{
   const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const tx=db.transaction(['sources','settings'],'readwrite');tx.objectStore('sources').clear();
   const source={bookSourceName:longName,bookSourceGroup:'Limited',bookSourceUrl:origin+'/clear',searchUrl:origin+'/public/clear?page={{page}}&key={{key}}',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',bookUrl:'$.url',intro:'$.intro'}};tx.objectStore('sources').put(source,source.bookSourceUrl);tx.objectStore('settings').put(fixture.history,'searchHistory');tx.objectStore('settings').put(fixture.options,'searchOptions');await new Promise(resolve=>tx.oncomplete=resolve);db.close();
  },{fixture,origin,longName});await page.reload();
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const names=[...db.objectStoreNames].filter(n=>n!=='sourceRevisions'),tx=db.transaction(names),data={};await Promise.all(names.map(async name=>{const store=tx.objectStore(name),get=method=>new Promise(resolve=>{const q=store[method]();q.onsuccess=()=>resolve(q.result);});data[name]=await Promise.all([get('getAllKeys'),get('getAll')]);}));db.close();return data;});
  const button=name=>page.getByRole('button',{name,exact:true}),input=()=>page.getByRole('textbox',{name:'书名或作者',exact:true}),names=()=>page.locator('.history-row .history-item>span:last-child').allTextContents(),dialog=()=>page.getByRole('dialog',{name:'搜索',exact:true}),sheet=()=>page.locator('.search-source-overlay');
  const clear=async()=>{await button('搜索菜单').click();await button('清空搜索结果').click();};
  const settled=()=>button('停止搜索').waitFor({state:'detached'});
  const idle=async()=>{assert.equal(await input().inputValue(),'');assert.equal(await page.locator('.original-search-result,.search-progress,.search-stop,.search-source-links,.search-empty,.search-error-link,.search-load-more,.search-source-overlay').count(),0);assert.deepEqual(await names(),fixture.history);};
  await button('搜索书籍').click();await input().waitFor();const before=await snapshot();await input().fill('Public');await button('开始搜索').click();await settled();await button('加载下一页').click();await settled();assert.equal(await page.locator('.original-search-result').count(),2);await input().fill('Unsubmitted');await clear();await idle();assert.deepEqual(await snapshot(),before);assert.equal(requests.length,2);
  let layouts=0,safeAreas=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){const style=safe?await page.addStyleTag({content:css(insets)}):null;await input().fill('LongKeyword'.repeat(20));await button('搜索菜单').click();const action=button('清空搜索结果');await action.scrollIntoViewIfNeeded();const box=await action.boundingBox();assert.ok(box.width>=44&&box.height>=44&&box.x>=(safe?insets.left:0)-1&&box.x+box.width<=width-(safe?insets.right:0)+1&&box.y>=(safe?insets.top:0)-1&&box.y+box.height<=height-(safe?insets.bottom:0)+1,JSON.stringify({width,height,safe,box}));assert.ok(await dialog().evaluate(el=>el.scrollWidth<=el.clientWidth+1));await action.click();await idle();assert.ok(await input().evaluate(el=>document.activeElement===el));if(style){await style.evaluate(el=>el.remove());safeAreas++;}else layouts++;
   }
  }
  await page.setViewportSize({width:390,height:844});await input().fill('Unsubmitted');await button('搜索菜单').click();await button('清空搜索结果').focus();await page.keyboard.press('Enter');await idle();assert.deepEqual(await snapshot(),before);assert.equal(requests.length,2);
  mode='slow';await button('Public').click();await until(()=>requests.length===3);await clear();await until(()=>canceled.length===1);await idle();assert.deepEqual(await snapshot(),before);
  mode='normal';await button('Public').click();await settled();assert.equal(new URL(requests.at(-1),origin).searchParams.get('page'),'1');await button('查看书源结果 '+longName).click();await sheet().locator('.original-search-result').waitFor();await sheet().getByRole('button',{name:'加载下一页',exact:true}).click();await until(()=>requests.length===6);await sheet().locator('.original-search-result').nth(1).waitFor();mode='slow';await sheet().getByRole('button',{name:'加载下一页',exact:true}).click();await until(()=>requests.length===7);await sheet().getByRole('button',{name:'关闭',exact:true}).click();await clear();await until(()=>canceled.length===2);await idle();assert.deepEqual(await snapshot(),before);
  mode='normal';await button('Public').click();await settled();await button('查看书源结果 '+longName).click();await sheet().locator('.original-search-result').waitFor();assert.equal(requests.length,9);assert.equal(new URL(requests.at(-1),origin).searchParams.get('page'),'1');assert.equal(await sheet().locator('.original-search-result').count(),1);await sheet().getByRole('button',{name:'关闭',exact:true}).click();await clear();
  mode='error';await button('Public').click();await settled();await page.locator('.search-error-link').waitFor();await clear();await idle();assert.deepEqual(await snapshot(),before);
  await dialog().getByRole('button',{name:'关闭',exact:true}).click();await page.reload();await button('搜索书籍').click();await input().waitFor();await idle();assert.deepEqual(await snapshot(),before);assert.equal(requests.length,10);assert.deepEqual(errors,[]);
  return {engine,requests:requests.length,serverVerifiedCancellations:canceled.length,clearSnapshotExact:true,clearsCompletedAndActive:true,sourceCacheReset:true,keywordAndPagingReset:true,errorReset:true,reloadPersists:true,layouts,syntheticSafeAreas:safeAreas,keyboard:true};
 }catch(error){if(page&&process.env.RSS_CHECK_FAILURE_SCREENSHOT)await page.screenshot({path:process.env.RSS_CHECK_FAILURE_SCREENSHOT,fullPage:true});throw error;}finally{await browser.close();}
}
server.listen(0,'127.0.0.1',()=>check().then(value=>console.log(JSON.stringify(value))).catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();}));
