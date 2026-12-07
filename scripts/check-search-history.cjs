const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..'),fixture=require('./fixtures/search-history.json');
const requests=[],canceled=[];let mode='normal';
const longName='Public history source';
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://public.test');
 if(url.pathname.startsWith('/public/')){
  requests.push(req.url);let done=false;res.on('finish',()=>{done=true;});res.on('close',()=>{if(!done)canceled.push(req.url);});if(mode==='slow')return;
  if(mode==='error'){res.writeHead(503);res.end('Public source failure');return;}
  res.setHeader('Content-Type','application/json');res.end('[]');return;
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
   const source={bookSourceName:longName,bookSourceGroup:'Limited',bookSourceUrl:origin+'/history',searchUrl:origin+'/public/history?page={{page}}&key={{key}}',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',bookUrl:'$.url'}};tx.objectStore('sources').put(source,source.bookSourceUrl);tx.objectStore('settings').put(fixture.history,'searchHistory');
   tx.objectStore('settings').put(fixture.options,'searchOptions');await new Promise(resolve=>tx.oncomplete=resolve);db.close();
  },{fixture,origin,longName});await page.reload();
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const names=[...db.objectStoreNames].filter(n=>n!=='sourceRevisions'),tx=db.transaction(names),data={};await Promise.all(names.map(async name=>{const store=tx.objectStore(name),get=method=>new Promise(resolve=>{const q=store[method]();q.onsuccess=()=>resolve(q.result);});data[name]=await Promise.all([get('getAllKeys'),get('getAll')]);}));db.close();return data;});
  const button=name=>page.getByRole('button',{name,exact:true}),input=()=>page.getByRole('textbox',{name:'书名或作者',exact:true}),names=()=>page.locator('.history-row .history-item>span:last-child').allTextContents();
  const historyDialog=()=>page.getByRole('dialog',{name:'清空搜索历史',exact:true});
  const setHistory=(value,history)=>{value.settings[1][value.settings[0].indexOf('searchHistory')]=history;return value;};
  await button('搜索书籍').click();await input().waitFor();assert.deepEqual(await names(),fixture.history);const before=await snapshot();
  await input().fill('  PUBLIC  ');assert.deepEqual(await names(),['Public Alpha','public 中文']);await button('清空').click();assert.ok((await historyDialog().textContent()).includes('全部 4 条'));await historyDialog().getByRole('button',{name:'取消',exact:true}).click();assert.deepEqual(await snapshot(),before);assert.equal(requests.length,0);
  await input().fill('missing');assert.deepEqual(await names(),[]);await page.getByText('没有匹配的搜索历史',{exact:true}).waitFor();await input().fill('');
  let layouts=0,safeAreas=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){const style=safe?await page.addStyleTag({content:css(insets)}):null;assert.ok(await page.getByRole('dialog',{name:'搜索',exact:true}).evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    for(const control of await page.locator('.search-help button').all()){await control.evaluate(el=>el.scrollIntoView({block:'center'}));const box=await control.boundingBox();assert.ok(box.width>=44&&box.height>=44&&box.x>=(safe?insets.left:0)-1&&box.x+box.width<=width-(safe?insets.right:0)+1,JSON.stringify({width,height,safe,box}));}
    await button('清空').click();assert.ok(await historyDialog().evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    for(const control of await historyDialog().getByRole('button').all()){await control.evaluate(el=>el.scrollIntoView({block:'center'}));const box=await control.boundingBox();assert.ok(box.width>=44&&box.height>=44&&box.x>=(safe?insets.left:0)-1&&box.x+box.width<=width-(safe?insets.right:0)+1&&box.y>=(safe?insets.top:0)-1&&box.y+box.height<=height-(safe?insets.bottom:0)+1,JSON.stringify({width,height,safe,box,insets}));}
    await historyDialog().getByRole('button',{name:'取消',exact:true}).click();if(style){await style.evaluate(el=>el.remove());safeAreas++;}else layouts++;
   }
  }
  await page.setViewportSize({width:390,height:844});await input().fill('public');await button('清空').focus();await page.keyboard.press('Enter');const clearAll=historyDialog().getByRole('button',{name:'清空全部',exact:true});await clearAll.focus();await page.keyboard.press('Tab');assert.ok(await historyDialog().evaluate(el=>el.contains(document.activeElement)));await page.keyboard.press('Escape');assert.equal(await historyDialog().count(),0);assert.equal(await input().inputValue(),'public');assert.deepEqual(await snapshot(),before);assert.equal(requests.length,0);
  await button('删除搜索历史 Public Alpha').click();assert.deepEqual(await names(),['public 中文']);const deleted=await snapshot();assert.deepEqual(deleted,setHistory(structuredClone(before),fixture.history.filter(w=>w!=='Public Alpha')));
  await button('public 中文').click();await until(()=>requests.length===1);await button('停止搜索').waitFor({state:'detached'});const url=new URL(requests[0],origin);assert.equal(url.searchParams.get('key'),'public 中文');assert.equal(url.searchParams.get('page'),'1');const used=await snapshot();assert.deepEqual(used,setHistory(structuredClone(deleted),['public 中文','Hidden Beta',fixture.history[3]]));
  mode='slow';await button('开始搜索').click();await until(()=>requests.length===2);await input().fill('missing');await button('清空').click();await historyDialog().getByRole('button',{name:'清空全部',exact:true}).click();await button('停止搜索').click();await until(()=>canceled.length===1);await page.getByText('暂无搜索历史',{exact:true}).waitFor();const cleared=await snapshot();assert.deepEqual(cleared,setHistory(structuredClone(used),[]));
  await page.getByRole('dialog',{name:'搜索',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();await page.reload();await button('搜索书籍').click();await page.getByText('暂无搜索历史',{exact:true}).waitFor();assert.deepEqual(await snapshot(),cleared);assert.equal(requests.length,2);assert.deepEqual(errors,[]);
  return {engine,requests:requests.length,serverVerifiedCancellations:canceled.length,filteringNoWrite:true,clearCancelSnapshotExact:true,clearHiddenHistory:true,singleDeletePreservesHidden:true,exactKeywordPageOne:true,lateSearchDoesNotRestoreHistory:true,reloadPersists:true,layouts,syntheticSafeAreas:safeAreas,keyboard:true};
 }catch(error){if(page&&process.env.RSS_CHECK_FAILURE_SCREENSHOT)await page.screenshot({path:process.env.RSS_CHECK_FAILURE_SCREENSHOT,fullPage:true});throw error;}finally{await browser.close();}
}
server.listen(0,'127.0.0.1',()=>check().then(value=>console.log(JSON.stringify(value))).catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();}));
