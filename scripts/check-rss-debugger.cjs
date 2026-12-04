const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {webkit}=require(process.env.READER_PLAYWRIGHT||'playwright');
const app=path.resolve(__dirname,'..'),requests=[];
const publicFeed={"id":"public-debug","url":"http://127.0.0.1:18886/source","name":"A Public debug","enabled":true,"legacy":{"sourceUrl":"http://127.0.0.1:18886/source","sourceName":"A Public debug","sortUrl":"News::/list?page={{page}}","searchUrl":"/search,{\"method\":\"POST\",\"body\":\"q={{key}}&page={{page}}\"}","header":"{\"X-Debug\":\"public\"}","ruleArticles":"article","ruleTitle":"h2@text","ruleLink":"a@href","ruleDescription":"p@text","rulePubDate":"time@text","ruleNextPage":"PAGE","ruleContent":"main@text","nextContentUrl":"a.next@href","extension":{"public":42}}};
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'};
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=Buffer.concat(chunks).toString();
 res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Headers','X-Debug,Content-Type');if(req.method==='OPTIONS'){res.end();return;}
 if(['/list','/search','/slow','/error','/body','/second'].includes(url.pathname)){
  const entry={path:req.url,method:req.method,header:req.headers['x-debug'],body,cancelled:false};requests.push(entry);res.on('close',()=>{if(!res.writableEnded)entry.cancelled=true;});res.setHeader('Content-Type','text/html;charset=utf-8');
  if(url.pathname==='/slow'){setTimeout(()=>{if(!res.destroyed)res.end('<main>Late body</main>');},1800);return;}
  if(url.pathname==='/error'){res.writeHead(503);res.end('Public unavailable');return;}
  if(url.pathname==='/body'){res.end('<main>Public first</main><a class="next" href="/second">Next</a>');return;}
  if(url.pathname==='/second'){res.end('<main>Public second</main>');return;}
  const page=url.searchParams.get('page')||new URLSearchParams(body).get('page')||'1';
  if(page==='3'){res.end('Empty');return;}
  res.end(`<article><h2>Public page ${page}</h2><a href="/body?page=${page}">Read</a><p>Summary</p></article>`);return;
 }
 let file=path.join(app,'dist',decodeURIComponent(url.pathname));if(!fs.existsSync(file)||fs.statSync(file).isDirectory())file=path.join(app,'dist/index.html');res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
async function probe(name,engine,options){
 const browser=await engine.launch(options),page=await browser.newPage({viewport:{width:834,height:1194}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const origin='http://127.0.0.1:'+server.address().port;
 try{
  await page.goto(origin);await page.waitForSelector('.bottom-nav');
  await page.evaluate(async({origin,fixture})=>{
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('legado-reader');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
   fixture.url=origin+'/source';fixture.legacy.sourceUrl=fixture.url;
   const tx=db.transaction(['feeds','settings'],'readwrite');tx.objectStore('feeds').put(fixture,fixture.id);tx.objectStore('settings').put({startPage:'subscriptions',welcomeShowTime:0,readingRecordEnabled:false},'reader');await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});db.close();
  },{origin,fixture:publicFeed});
  await page.reload();
  await page.waitForFunction(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const config=await new Promise(resolve=>{const q=db.transaction('settings').objectStore('settings').get('backupConfig');q.onsuccess=()=>resolve(q.result);});db.close();return !!config?.deviceName;});
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const r=indexedDB.open('legado-reader');r.onsuccess=()=>resolve(r.result);});const result={};for(const name of db.objectStoreNames){if(name==='backups')continue;result[name]=await new Promise(resolve=>{const r=db.transaction(name).objectStore(name).getAll();r.onsuccess=()=>resolve(r.result);});}db.close();return result;});
  const before=await snapshot();await page.getByRole('button',{name:'更多选项',exact:true}).click();await page.getByRole('button',{name:'订阅源管理',exact:true}).click();
  const debugButton=page.getByRole('button',{name:'调试订阅 A Public debug',exact:true});await debugButton.click();await page.waitForSelector('.rss-debugger');
  const startCount=requests.length;const layout=[];
  for(const [width,height] of [[320,568],[390,844],[834,1194],[1194,834],[640,360]]){
   await page.setViewportSize({width,height});
   for(const target of ['categories','list','search','content']){
    await page.getByLabel('订阅调试目标',{exact:true}).selectOption(target);
    const result=await page.evaluate(()=>{const dialog=document.querySelector('.rss-debugger').closest('.modal'),body=dialog.querySelector('.modal-body');return {overflow:body.scrollWidth-body.clientWidth,controls:[...dialog.querySelectorAll('button,input,select')].filter(e=>e.getClientRects().length).map(e=>{const r=e.getBoundingClientRect();return {width:r.width,height:r.height,left:r.left,right:r.right};})};});
    assert.ok(result.overflow<=1,`${name} ${width} ${target} overflow`);for(const control of result.controls){assert.ok(control.width>=44&&control.height>=44,`${name} ${width} ${target} target size`);assert.ok(control.left>=0&&control.right<=width+1,`${name} ${width} ${target} bounds`);}layout.push({width,height,target,...result});
   }
  }
  assert.equal(requests.length,startCount);
  await page.setViewportSize({width:834,height:1194});await page.getByLabel('订阅调试目标',{exact:true}).selectOption('categories');await page.getByRole('button',{name:'开始调试',exact:true}).click();await page.getByText('调试完成',{exact:true}).waitFor();
  assert.equal(requests.length,startCount);await page.locator('.rss-debug-results button').first().click();assert.equal(requests.length,startCount);
  await page.getByLabel('订阅调试输入',{exact:true}).press('Enter');await page.getByRole('button',{name:'调试正文 Public page 1',exact:true}).waitFor();await page.getByRole('button',{name:'调试下一页',exact:true}).click();await page.getByRole('button',{name:'调试正文 Public page 2',exact:true}).waitFor();
  const afterList=requests.length;await page.getByRole('button',{name:'调试正文 Public page 2',exact:true}).click();assert.equal(requests.length,afterList);await page.getByRole('button',{name:'开始调试',exact:true}).click();await page.getByText('调试完成',{exact:true}).waitFor();
  await page.getByLabel('订阅调试日志筛选',{exact:true}).selectOption('result');await page.locator('.rss-debug-log button').click();await page.getByRole('dialog',{name:'调试详情',exact:true}).waitFor();assert.equal(await page.locator('.rss-debug-detail pre').innerText(),'Public first\n\nPublic second');await page.keyboard.press('Escape');
  await page.getByLabel('订阅调试目标',{exact:true}).selectOption('search');await page.getByLabel('订阅调试输入',{exact:true}).fill('public word');await page.getByLabel('订阅调试输入',{exact:true}).press('Enter');await page.getByRole('button',{name:'调试正文 Public page 1',exact:true}).waitFor();
  await page.getByLabel('订阅调试输入',{exact:true}).fill('changed draft');await page.getByRole('button',{name:'调试下一页',exact:true}).click();await page.getByRole('button',{name:'调试正文 Public page 2',exact:true}).waitFor();
  const searches=requests.slice(startCount).filter(item=>item.path==='/search');assert.equal(searches.length,2);assert.deepEqual(searches.map(item=>({method:item.method,header:item.header,body:item.body})),[{method:'POST',header:'public',body:'q=public%20word&page=1'},{method:'POST',header:'public',body:'q=public%20word&page=2'}]);
  await page.getByLabel('订阅调试目标',{exact:true}).selectOption('content');
  await page.getByLabel('订阅调试输入',{exact:true}).fill('/error');await page.getByRole('button',{name:'开始调试',exact:true}).click();await page.getByRole('alert').waitFor();await page.getByLabel('订阅调试日志筛选',{exact:true}).selectOption('response');await page.locator('.rss-debug-log button').click();assert.equal(await page.locator('.rss-debug-detail pre').innerText(),'Public unavailable');await page.keyboard.press('Escape');
  let cancellations=0;
  for(const action of ['stop','restart','clear','close']){
   const previous=requests.length;await page.getByLabel('订阅调试输入',{exact:true}).fill('/slow');await page.getByRole('button',{name:'开始调试',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[role=status]')?.textContent==='正在调试');
   const deadline=Date.now()+5000;while(requests.length===previous||!requests.at(-1)?.path.startsWith('/slow')){if(Date.now()>deadline)throw Error('Slow request absent');await new Promise(resolve=>setTimeout(resolve,20));}
   const event=requests.at(-1);
   if(action==='stop')await page.getByRole('button',{name:'停止调试',exact:true}).click();
   else if(action==='clear')await page.getByRole('button',{name:'清空调试',exact:true}).click();
   else if(action==='close')await page.keyboard.press('Escape');
   else{await page.getByLabel('订阅调试输入',{exact:true}).fill('/body');await page.getByRole('button',{name:'重新开始',exact:true}).click();await page.getByText('调试完成',{exact:true}).waitFor();}
   await page.waitForTimeout(1000);assert.ok(event.cancelled,`${name}: ${action} cancels actual request`);cancellations++;
   await page.waitForTimeout(1800);assert.ok(!(await page.locator('body').innerText()).includes('Late body'));
  }
  assert.deepEqual(await snapshot(),before);assert.deepEqual(errors,[]);
  await debugButton.click();
  return {name,layoutChecks:layout.length,layout,cancellations,allStoredDataExact:true,errors,requests:requests.slice(startCount)};
 }catch(error){console.error(JSON.stringify({error:String(error),text:await page.locator('body').innerText(),requests}));throw error;}finally{await browser.close();}
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const result=await probe('webkit',webkit,{headless:true});console.log(JSON.stringify({layoutChecks:result.layoutChecks,cancellations:result.cancellations,allStoredDataExact:result.allStoredDataExact,errors:result.errors}));})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
