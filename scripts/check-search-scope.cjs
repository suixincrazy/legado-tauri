const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..'),fixture=require('./fixtures/search-scope.json');
const requests=[],canceled=[];let slow=false;
const longName='Beta Public '+('Long public source label '.repeat(8));
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://public.test');
 if(url.pathname.startsWith('/public/')){
  requests.push(req.url);let done=false;res.on('finish',()=>{done=true;});res.on('close',()=>{if(!done)canceled.push(req.url);});if(slow)return;
  const id=url.pathname.split('/').at(-1),rows=url.searchParams.get('page')==='1'?fixture.results[id]:[];
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(rows.map(row=>({...row,url:'http://'+req.headers.host+'/'+id+'/'+row.id}))));return;
 }
 const file=path.resolve(root,'dist',url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
async function until(check){const end=Date.now()+12000;while(!check()){if(Date.now()>end)throw Error('Public scope HTTP timeout '+JSON.stringify({requests,canceled}));await new Promise(resolve=>setTimeout(resolve,20));}}
function css(insets){return [...fs.readFileSync(path.join(root,'dist/index.html'),'utf8').matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(m=>fs.readFileSync(path.join(root,'dist',m[1]),'utf8')).join('\n').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px');}
async function check(){
 const engine=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
 if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[engine].launch(options),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
  await page.evaluate(async({fixture,origin,longName})=>{
   const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const tx=db.transaction(['books','records','sources','settings'],'readwrite');
   for(const name of ['books','records','sources'])tx.objectStore(name).clear();
   for(const {id,...value} of fixture.sources){const source={...value,bookSourceName:id==='Beta'?longName:value.bookSourceName,bookSourceUrl:origin+'/'+id,searchUrl:origin+'/public/'+id+'?page={{page}}&key={{key}}',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',bookUrl:'$.url'}};tx.objectStore('sources').put(source,source.bookSourceUrl);}
   tx.objectStore('settings').put({precise:false,markRead:true,exclusions:'',scope:'sources',selected:[origin+'/Zulu',origin+'/deleted']},'searchOptions');await new Promise(resolve=>tx.oncomplete=resolve);db.close();
  },{fixture,origin,longName});await page.reload();
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const names=[...db.objectStoreNames].filter(n=>n!=='sourceRevisions'),tx=db.transaction(names),data={};await Promise.all(names.map(async name=>{const store=tx.objectStore(name),get=method=>new Promise(resolve=>{const q=store[method]();q.onsuccess=()=>resolve(q.result);});data[name]=await Promise.all([get('getAllKeys'),get('getAll')]);}));db.close();return data;});
  const savedScope=async()=>{const s=await snapshot();return s.settings[1][s.settings[0].indexOf('searchOptions')];};
  const names=()=>page.locator('.original-search-result h3>span').allTextContents();
  const settled=()=>page.getByRole('button',{name:'停止搜索',exact:true}).waitFor({state:'detached'});
  const open=async()=>{await page.getByRole('button',{name:'搜索书籍',exact:true}).click();await page.getByRole('textbox',{name:'书名或作者',exact:true}).fill('Public');await page.getByRole('button',{name:'开始搜索',exact:true}).click();};
  const close=()=>page.getByRole('dialog',{name:'搜索',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();
  const scope=()=>page.getByRole('dialog',{name:'搜索范围',exact:true});
  const openScope=()=>page.getByRole('button',{name:'选择搜索范围',exact:true}).click();
  const firstCount=requests.length;await open();await until(()=>requests.length===firstCount+1);await settled();assert.deepEqual(await names(),[]);assert.deepEqual((await savedScope()).selected,[origin+'/Zulu']);assert.ok(requests[0].includes('/Zulu?'));
  const clean=await snapshot();await openScope();await scope().getByRole('button',{name:'书源',exact:true}).click();await scope().getByRole('textbox',{name:'筛选搜索范围',exact:true}).fill('Alpha');await scope().getByRole('checkbox',{name:'Alpha Public',exact:true}).check();await scope().getByRole('textbox',{name:'筛选搜索范围',exact:true}).fill('no matching public source');assert.equal(await scope().getByRole('checkbox').count(),0);await scope().getByRole('button',{name:'取消',exact:true}).click();assert.deepEqual(await snapshot(),clean);assert.equal(requests.length,1);
  await page.getByRole('button',{name:'改用全部书源搜索',exact:true}).click();await until(()=>requests.length===4);await settled();assert.deepEqual((await names()).sort(),['Public Alpha','Public Beta']);assert.equal((await savedScope()).scope,'all');
  const all=await snapshot();await openScope();await scope().getByRole('button',{name:'确定',exact:true}).click();assert.deepEqual(await snapshot(),all);assert.equal(requests.length,4);
  await openScope();await scope().getByRole('checkbox',{name:'Last',exact:true}).check();await scope().getByRole('button',{name:'确定',exact:true}).click();await until(()=>requests.length===5);await settled();assert.deepEqual(await names(),[]);assert.deepEqual((await savedScope()).selected,['Last']);
  slow=true;await page.getByRole('button',{name:'开始搜索',exact:true}).click();await until(()=>requests.length===6);await page.getByRole('textbox',{name:'书名或作者',exact:true}).fill('Unsubmitted');await openScope();await scope().getByRole('button',{name:'书源',exact:true}).click();await scope().getByRole('textbox',{name:'筛选搜索范围',exact:true}).fill('/Alpha');await scope().getByRole('checkbox',{name:'Alpha Public',exact:true}).check();slow=false;await scope().getByRole('button',{name:'确定',exact:true}).click();await until(()=>requests.length===7&&canceled.length===1);await settled();assert.deepEqual(await names(),['Public Alpha']);assert.ok(requests[6].includes('key=Public'));assert.ok(requests[6].includes('page=1'));assert.equal(await page.getByRole('textbox',{name:'书名或作者',exact:true}).inputValue(),'Public');
  const selected=await snapshot();await openScope();await scope().getByRole('button',{name:'书源',exact:true}).click();assert.deepEqual(await scope().locator('.search-scope-list label').allTextContents(),['Alpha Public',longName,'Zulu Public']);await scope().getByRole('textbox',{name:'筛选搜索范围',exact:true}).fill('Shared');assert.equal(await scope().getByRole('checkbox').count(),2);assert.equal(await scope().getByRole('checkbox',{name:'Alpha Public',exact:true}).isChecked(),true);await scope().getByRole('textbox',{name:'筛选搜索范围',exact:true}).fill('');
  let layouts=0,safeAreas=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){const style=safe?await page.addStyleTag({content:css(insets)}):null;assert.ok(await scope().evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    for(const control of await scope().locator('button,.search-scope-filter,.search-scope-list label').all()){await control.scrollIntoViewIfNeeded();const box=await control.boundingBox();assert.ok(box.width>=44&&box.height>=44&&box.x>=0&&box.x+box.width<=width+1,JSON.stringify({width,height,safe,box}));assert.ok(box.y>=-1&&box.y+Math.min(box.height,44)<=height+1);}
    if(style){await style.evaluate(el=>el.remove());safeAreas++;}else layouts++;
   }
  }
  await page.setViewportSize({width:390,height:844});await scope().getByRole('textbox',{name:'筛选搜索范围',exact:true}).focus();await page.keyboard.type('Alpha');await scope().getByRole('checkbox',{name:'Alpha Public',exact:true}).focus();await page.keyboard.press('Space');assert.equal(await scope().getByRole('checkbox',{name:'Alpha Public',exact:true}).isChecked(),false);await page.keyboard.press('Space');await scope().getByRole('button',{name:'确定',exact:true}).focus();await page.keyboard.press('Enter');await scope().waitFor({state:'detached'});assert.deepEqual(await snapshot(),selected);assert.equal(requests.length,7);
  await close();await page.reload();await open();await until(()=>requests.length===8);await settled();assert.deepEqual(await names(),['Public Alpha']);assert.deepEqual((await savedScope()).selected,[origin+'/Alpha']);
  const beforeStop=await snapshot();slow=true;await page.getByRole('button',{name:'加载下一页',exact:true}).click();await until(()=>requests.length===9);await page.getByRole('button',{name:'停止搜索',exact:true}).click();await until(()=>canceled.length===2);assert.deepEqual(await snapshot(),beforeStop);assert.deepEqual(await names(),['Public Alpha']);slow=false;await page.getByRole('button',{name:'加载下一页',exact:true}).click();await until(()=>requests.length===10);await settled();assert.ok(requests[8].includes('page=2')&&requests[9].includes('page=2'));assert.equal(await page.getByRole('button',{name:'加载下一页',exact:true}).count(),0);
  await page.getByRole('button',{name:'重置范围',exact:true}).click();await until(()=>requests.length===13);await settled();assert.deepEqual((await names()).sort(),['Public Alpha','Public Beta']);await close();
  await page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const tx=db.transaction('settings','readwrite'),s=tx.objectStore('settings'),q=s.get('searchOptions');q.onsuccess=()=>s.put({...q.result,scope:'groups',selected:['Deleted public group']},'searchOptions');await new Promise(resolve=>tx.oncomplete=resolve);db.close();});await page.reload();await open();await until(()=>requests.length===16);await settled();assert.equal((await savedScope()).scope,'all');assert.deepEqual((await names()).sort(),['Public Alpha','Public Beta']);
  const final=await snapshot();for(const name of Object.keys(clean).filter(n=>n!=='settings'))assert.deepEqual(final[name],clean[name]);assert.deepEqual(errors,[]);
  return {engine,requests:requests.length,serverVerifiedCancellations:canceled.length,staleSelection:true,filterAndCancelSnapshotExact:true,unchangedConfirmSnapshotExact:true,emptyScopeRecovery:true,committedKeywordRestart:true,sourceOrder:true,persistAndReload:true,stopSnapshotExact:true,pageRetry:true,reset:true,layouts,syntheticSafeAreas:safeAreas,keyboard:true};
 }catch(error){if(page&&process.env.RSS_CHECK_FAILURE_SCREENSHOT)await page.screenshot({path:process.env.RSS_CHECK_FAILURE_SCREENSHOT,fullPage:true});throw error;}finally{await browser.close();}
}
server.listen(0,'127.0.0.1',()=>check().then(value=>console.log(JSON.stringify(value))).catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();}));
