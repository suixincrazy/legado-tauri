const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright');
const root=path.resolve(__dirname,'..'),requests=[];
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1'),chunks=[];for await(const part of req)chunks.push(part);const body=Buffer.concat(chunks).toString();
 if(['/lib.js','/slow.js','/bad.js','/list','/search','/body','/second'].includes(url.pathname)){
  const event={path:req.url,header:req.headers['x-library'],body,cancelled:false};requests.push(event);res.on('close',()=>{if(!res.writableEnded)event.cancelled=true;});res.setHeader('Content-Type','text/plain;charset=utf-8');
  if(url.pathname==='/slow.js'){setTimeout(()=>{if(!res.destroyed)res.end('throw Error("Late library")');},3000);return;}
  if(url.pathname==='/bad.js'){res.writeHead(503);res.end('Public library unavailable');return;}
  if(url.pathname==='/lib.js'){res.end('prefix += " Remote"; function category(){return "News::/list?page={{page}}"} function label(text){return prefix+" "+text}');return;}
  assert.equal(event.header,'Public Remote Last');
  if(url.pathname==='/body'){res.end('<main>First</main><a class="next" href="/second">Next</a>');return;}
  if(url.pathname==='/second'){res.end('<main>Second</main>');return;}
  const n=url.searchParams.get('page')||new URLSearchParams(body).get('page')||'1';res.end(`<article><h2>Page ${n}</h2><a href="/body?page=${n}">Read</a></article>`);return;
 }
 let file=path.join(root,'dist',url.pathname);if(!fs.existsSync(file)||fs.statSync(file).isDirectory())file=path.join(root,'dist/index.html');res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
async function probe(name,engine,options){
 const browser=await engine.launch(options),page=await browser.newPage({viewport:{width:834,height:1194}}),origin='http://127.0.0.1:'+server.address().port,errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(origin);await page.waitForSelector('.bottom-nav');
  await page.evaluate(async origin=>{
   const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const tx=db.transaction(['feeds','settings'],'readwrite');
   tx.objectStore('feeds').put({id:'library',name:'Public library',url:origin+'/source',enabled:true,legacy:{sourceUrl:origin+'/source',jsLib:'function old(){return 1}',sortUrl:'@js:category()',header:'@js:({"X-Library":prefix})',ruleArticles:'article',ruleTitle:'h2@text@js:label(result)',ruleLink:'a@href',ruleNextPage:'PAGE',searchUrl:'/search,{"method":"POST","body":"q={{key}}&page={{page}}"}',ruleContent:'main@text@js:label(result)',nextContentUrl:'a.next@href',extension:{public:42}}},'library');tx.objectStore('settings').put({startPage:'subscriptions',welcomeShowTime:0,readingRecordEnabled:false},'reader');await new Promise(resolve=>tx.oncomplete=resolve);db.close();
  },origin);await page.reload();
  const snap=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const output={};for(const name of db.objectStoreNames)if(name!=='backups')output[name]=await new Promise(resolve=>{const q=db.transaction(name).objectStore(name).getAll();q.onsuccess=()=>resolve(q.result);});db.close();return output;});
  await page.getByRole('button',{name:'更多选项',exact:true}).click();await page.getByRole('button',{name:'订阅源管理',exact:true}).click();
  const edit=async value=>{await page.getByRole('button',{name:'编辑订阅 Public library',exact:true}).click();await page.getByRole('button',{name:'请求',exact:true}).click();if(value!==undefined)await page.getByLabel('脚本库',{exact:true}).fill(value);};
  const library=filename=>JSON.stringify({first:'var prefix="Public";',remote:origin+'/'+filename,last:'prefix += " Last";'});
  const initial=await snap(),startCount=requests.length;await edit();let layoutChecks=0;
  for(const [width,height] of [[320,568],[390,844],[834,1194],[1194,834],[640,360]]){
   await page.setViewportSize({width,height});await page.getByLabel('脚本库',{exact:true}).scrollIntoViewIfNeeded();await page.getByLabel('脚本库',{exact:true}).focus();
   const layout=await page.evaluate(()=>{const field=document.querySelector('[aria-label="脚本库"]'),body=field.closest('.modal-body'),r=field.getBoundingClientRect();return {width:r.width,height:r.height,left:r.left,right:r.right,overflow:body.scrollWidth-body.clientWidth};});assert.ok(layout.width>=44&&layout.height>=44&&layout.left>=0&&layout.right<=width+1&&layout.overflow<=1);layoutChecks++;
  }
  await page.setViewportSize({width:834,height:1194});await page.getByLabel('脚本库',{exact:true}).fill('throw Error("Never run on save")');await page.getByRole('button',{name:'取消',exact:true}).click();assert.deepEqual(await snap(),initial);assert.equal(requests.length,startCount);
  await edit('{"bad":false}');await page.getByRole('button',{name:'保存',exact:true}).click();await page.getByRole('alert').waitFor();assert.deepEqual(await snap(),initial);
  await page.getByLabel('脚本库',{exact:true}).fill(library('lib.js'));await page.getByRole('button',{name:'保存',exact:true}).click();await page.waitForSelector('.rss-source-editor',{state:'detached'});assert.equal(requests.length,startCount);const saved=await snap();assert.equal(saved.feeds[0].legacy.jsLib,library('lib.js'));assert.deepEqual(saved.feeds[0].legacy.extension,{public:42});
  const open=async()=>{await page.getByRole('button',{name:'调试订阅 Public library',exact:true}).click();await page.waitForSelector('.rss-debugger');};
  const start=async()=>{await page.getByRole('button',{name:'开始调试',exact:true}).click();await page.getByText('调试完成',{exact:true}).waitFor();};
  await open();await start();await page.locator('.rss-debug-results button').click();await start();await page.getByRole('button',{name:'调试正文 Public Remote Last Page 1',exact:true}).waitFor();await page.getByRole('button',{name:'调试下一页',exact:true}).click();await page.getByRole('button',{name:'调试正文 Public Remote Last Page 2',exact:true}).click();await start();
  await page.getByLabel('订阅调试日志筛选',{exact:true}).selectOption('result');await page.locator('.rss-debug-log button').click();assert.equal(await page.locator('.rss-debug-detail pre').innerText(),'Public Remote Last First\n\nPublic Remote Last Second');await page.keyboard.press('Escape');
  await page.getByLabel('订阅调试目标',{exact:true}).selectOption('search');await page.getByLabel('订阅调试输入',{exact:true}).fill('public word');await page.getByLabel('订阅调试输入',{exact:true}).press('Enter');await page.getByRole('button',{name:'调试正文 Public Remote Last Page 1',exact:true}).waitFor();await page.getByLabel('订阅调试输入',{exact:true}).fill('changed');await page.getByRole('button',{name:'调试下一页',exact:true}).click();await page.getByRole('button',{name:'调试正文 Public Remote Last Page 2',exact:true}).waitFor();await page.keyboard.press('Escape');assert.deepEqual(await snap(),saved);
  assert.deepEqual(requests.slice(startCount).filter(r=>r.path==='/search').map(r=>r.body),['q=public%20word&page=1','q=public%20word&page=2']);assert.ok(requests.slice(startCount).filter(r=>r.path==='/lib.js').length>=7);assert.ok(requests.filter(r=>r.path.endsWith('.js')).every(r=>r.header===undefined));
  await edit(library('bad.js'));await page.getByRole('button',{name:'保存',exact:true}).click();await page.waitForSelector('.rss-source-editor',{state:'detached'});await open();const beforeError=requests.length;await page.getByRole('button',{name:'开始调试',exact:true}).click();const debugError=page.locator('.rss-debugger').getByRole('alert');await debugError.waitFor();const errorText=await debugError.innerText();assert.equal(requests.length,beforeError+1,errorText);assert.ok(errorText.includes('503'),errorText);await page.keyboard.press('Escape');
  await edit(library('slow.js'));await page.getByRole('button',{name:'保存',exact:true}).click();await page.waitForSelector('.rss-source-editor',{state:'detached'});const beforeCancel=await snap();let cancellations=0;
  for(const action of ['stop','restart','clear','close']){
   await open();const count=requests.length;await page.getByRole('button',{name:'开始调试',exact:true}).click();let deadline=Date.now()+10000;while(requests.length===count){if(Date.now()>deadline)throw Error('Library request missing');await page.waitForTimeout(30);}const event=requests.at(-1);assert.equal(event.path,'/slow.js');
   if(action==='stop')await page.getByRole('button',{name:'停止调试',exact:true}).click();
   if(action==='clear')await page.getByRole('button',{name:'清空调试',exact:true}).click();
   if(action==='close')await page.keyboard.press('Escape');
   if(action==='restart'){await page.getByRole('button',{name:'重新开始',exact:true}).click();await page.getByRole('button',{name:'停止调试',exact:true}).click();}
   await page.waitForTimeout(1100);assert.ok(event.cancelled);cancellations++;await page.waitForTimeout(2200);assert.ok(!(await page.locator('body').innerText()).includes('Late library'));if(action!=='close')await page.keyboard.press('Escape');
  }
  assert.deepEqual(await snap(),beforeCancel);assert.deepEqual(errors,[]);return {name,layoutChecks,cancellations,saveWithoutNetwork:true,persistedDataExact:true};
 }finally{await browser.close();}
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const engine=process.env.RSS_CHECK_ENGINE||'webkit';const options={headless:true};if(engine==='chromium'){options.executablePath=process.env.RSS_CHROMIUM_PATH;options.args=['--disable-features=AutofillAiWalletPrivatePasses'];}console.log(JSON.stringify(await probe(engine,engines[engine],options)));})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
