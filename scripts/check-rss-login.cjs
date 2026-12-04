const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..'),requests=[];
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1'),chunks=[];for await(const part of req)chunks.push(part);const body=Buffer.concat(chunks).toString();
 if(['/login','/source','/body','/slow','/denied'].includes(url.pathname)){
  const event={path:url.pathname,body,auth:req.headers.authorization,cancelled:false};requests.push(event);res.on('close',()=>{if(!res.writableEnded)event.cancelled=true;});res.setHeader('Content-Type','text/plain;charset=utf-8');
  if(url.pathname==='/slow'){setTimeout(()=>{if(!res.destroyed)res.end('late-token');},3000);return;}
  if(url.pathname==='/denied'){res.writeHead(403);res.end('Denied');return;}
  if(url.pathname==='/login'){assert.equal(JSON.parse(body).User,'reader');assert.equal(JSON.parse(body).Password,'public-password');res.end('public-token');return;}
  if(event.auth!=='Bearer public-token'){res.writeHead(401);res.end('Login required');return;}
  res.end(url.pathname==='/body'?'<main>Protected body</main>':'<article><h2>Protected article</h2><a href="/body">Read</a></article>');return;
 }
 let file=path.join(root,'dist',url.pathname);if(!fs.existsSync(file)||fs.statSync(file).isDirectory())file=path.join(root,'dist/index.html');res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
async function check(){
 const name=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};if(name==='chromium'){options.executablePath=process.env.RSS_CHROMIUM_PATH;options.args=['--disable-features=AutofillAiWalletPrivatePasses'];}
 const browser=await engines[name].launch(options),page=await browser.newPage({viewport:{width:834,height:1194}}),origin='http://127.0.0.1:'+server.address().port,errors=[];page.on('pageerror',error=>errors.push(error.message));
 try{
  await page.goto(origin);await page.waitForSelector('.bottom-nav');
  await page.evaluate(async origin=>{
   const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const tx=db.transaction(['feeds','settings'],'readwrite');
   tx.objectStore('feeds').put({id:'public-login',name:'Public login',url:origin+'/source',enabled:true,legacy:{sourceUrl:origin+'/source',loginUi:'[{"name":"User"},{"name":"Password","type":"password"}]',loginUrl:'function login(){var r=java.post("/login",JSON.stringify(result));if(r.code()!==200)throw Error("Login failed");source.putLoginHeader({Authorization:"Bearer "+r.body()});}',loginCheckJs:'if(result.code()===401)throw Error("Login required");result',ruleArticles:'article',ruleTitle:'h2@text',ruleLink:'a@href',ruleContent:'main@text',extension:{public:true}}},'public-login');tx.objectStore('settings').put({startPage:'subscriptions',welcomeShowTime:0,readingRecordEnabled:false},'reader');await new Promise(resolve=>tx.oncomplete=resolve);db.close();
  },origin);await page.reload();
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const out={};for(const name of db.objectStoreNames)if(name!=='backups')out[name]=await new Promise(resolve=>{const q=db.transaction(name).objectStore(name).getAll();q.onsuccess=()=>resolve(q.result);});db.close();return out;});
  await page.getByRole('button',{name:'更多选项',exact:true}).click();await page.getByRole('button',{name:'订阅源管理',exact:true}).click();
  const open=()=>page.getByRole('button',{name:'登录订阅 Public login',exact:true}).click();const status=()=>page.locator('.rss-source-login [role=status]');
  await open();await page.getByLabel('User',{exact:true}).waitFor();const before=await snapshot(),count=requests.length;let layoutChecks=0;
  for(const [width,height] of [[320,568],[390,844],[834,1194],[1194,834],[640,360]]){
   await page.setViewportSize({width,height});await page.getByLabel('Password',{exact:true}).scrollIntoViewIfNeeded();await page.getByLabel('Password',{exact:true}).focus();
   const sizes=await page.locator('.rss-source-login').evaluate(element=>({overflow:element.scrollWidth-element.clientWidth,controls:[...element.querySelectorAll('button,input')].map(item=>{const r=item.getBoundingClientRect();return {width:r.width,height:r.height,left:r.left,right:r.right};})}));assert.ok(sizes.overflow<=1);assert.ok(sizes.controls.every(r=>r.width>=44&&r.height>=44&&r.left>=0&&r.right<=width+1),JSON.stringify(sizes));layoutChecks++;
  }
  await page.setViewportSize({width:834,height:1194});await page.getByLabel('User',{exact:true}).fill('reader');await page.getByLabel('Password',{exact:true}).fill('public-password');assert.deepEqual(await snapshot(),before);assert.equal(requests.length,count);
  await page.getByLabel('Password',{exact:true}).press('Enter');await page.getByText('登录动作已完成',{exact:true}).waitFor();assert.equal(requests.length,count+1);await page.keyboard.press('Escape');const logged=await snapshot();assert.ok(JSON.stringify(logged.sourceState).includes('Bearer public-token'));
  await page.getByRole('button',{name:'调试订阅 Public login',exact:true}).click();await page.getByLabel('订阅调试目标',{exact:true}).selectOption('list');await page.getByRole('button',{name:'开始调试',exact:true}).click();await page.getByRole('button',{name:'调试正文 Protected article',exact:true}).click();await page.getByRole('button',{name:'开始调试',exact:true}).click();await page.getByText('调试完成',{exact:true}).waitFor();await page.keyboard.press('Escape');assert.deepEqual(await snapshot(),logged);
  const edit=async path=>{await page.getByRole('button',{name:'编辑订阅 Public login',exact:true}).click();await page.getByRole('button',{name:'登录',exact:true}).click();await page.getByLabel('登录地址或脚本',{exact:true}).fill(`function login(){var r=java.post("${path}",JSON.stringify(result));if(r.code()!==200)throw Error("Login failed");source.putLoginHeader({Authorization:"Bearer "+r.body()});}`);const n=requests.length;await page.getByRole('button',{name:'保存',exact:true}).click();await page.waitForSelector('.rss-source-editor',{state:'detached'});assert.equal(requests.length,n);};
  await edit('/denied');await open();await page.getByLabel('User',{exact:true}).waitFor();await page.getByRole('button',{name:'登录',exact:true}).click();await page.locator('.rss-source-login [role=alert]').waitFor();assert.ok((await page.locator('.rss-source-login [role=alert]').innerText()).includes('Login failed'));assert.deepEqual((await snapshot()).sourceState,logged.sourceState);await page.keyboard.press('Escape');
  await edit('/slow');let cancellations=0;
  for(const action of ['stop','close']){
   await open();await page.getByLabel('User',{exact:true}).waitFor();const n=requests.length;await page.getByRole('button',{name:'登录',exact:true}).click();let end=Date.now()+10000;while(requests.length===n){if(Date.now()>end)throw Error('Login request missing');await page.waitForTimeout(20);}const event=requests.at(-1);
   if(action==='stop')await page.getByRole('button',{name:'取消登录',exact:true}).click();else await page.keyboard.press('Escape');await page.waitForTimeout(3200);assert.ok(event.cancelled);assert.deepEqual((await snapshot()).sourceState,logged.sourceState);cancellations++;if(action==='stop'){assert.equal(await status().innerText(),'已取消登录');await page.keyboard.press('Escape');}
  }
  await open();await page.getByLabel('User',{exact:true}).waitFor();await page.getByRole('button',{name:'清除登录状态',exact:true}).click();await page.getByRole('button',{name:'保留登录',exact:true}).click();assert.deepEqual((await snapshot()).sourceState,logged.sourceState);await page.getByRole('button',{name:'清除登录状态',exact:true}).click();await page.getByRole('button',{name:'确认清除登录',exact:true}).click();await page.getByText('已清除本订阅登录状态',{exact:true}).waitFor();assert.deepEqual((await snapshot()).sourceState,[]);await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'调试订阅 Public login',exact:true}).click();await page.getByLabel('订阅调试目标',{exact:true}).selectOption('list');await page.getByRole('button',{name:'开始调试',exact:true}).click();await page.locator('.rss-debugger [role=alert]').waitFor();assert.ok((await page.locator('.rss-debugger [role=alert]').innerText()).includes('Login required'));assert.deepEqual(errors,[]);
  return {name,layoutChecks,cancellations,explicitLogin:true,saveAndOpenWithoutNetwork:true,errorSessionPreserved:true,debugReadOnly:true,clearVerified:true};
 }catch(error){console.error(JSON.stringify({error:String(error),text:await page.locator('body').innerText(),errors,requests}));throw error;}finally{await browser.close();}
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));console.log(JSON.stringify(await check()));})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
