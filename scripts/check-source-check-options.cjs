const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..');
const requests=[],canceled=[],held=new Map();let slow='',stream=false,empty='',categories=0;
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(req.method==='HEAD'||url.pathname.startsWith('/public/')){
  const stage=req.method==='HEAD'?'domain':url.pathname.split('/')[2];requests.push(stage);res.setHeader('Content-Type','text/html; charset=utf-8');
  const body=stage==='categories'?(categories++%2?'Next::/public/explore':'Public::/public/explore'):stage==='search'||stage==='explore'?'<a href="/public/book">Public</a>':stage==='book'?'<a href="/public/toc">Contents</a>':stage==='toc'?'<a href="/public/chapter">Chapter</a>':'<p>Public body</p>';
  if(stage===slow){held.set(stage,()=>res.end(body));res.on('close',()=>{held.delete(stage);if(!res.writableEnded)canceled.push(stage);});if(stream){res.writeHead(200);res.write('<!-- waiting -->');}return;}
  res.end(stage===empty?'':body);return;
 }
 const file=path.resolve(root,'dist',url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
async function until(check){const deadline=Date.now()+12000;while(!await check()){if(Date.now()>deadline)throw Error('Source check condition timed out '+JSON.stringify({requests,canceled,slow}));await new Promise(resolve=>setTimeout(resolve,20));}}
function css(insets){const html=fs.readFileSync(path.join(root,'dist/index.html'),'utf8');return [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(match=>fs.readFileSync(path.join(root,'dist',match[1]),'utf8')).join('\n').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px');}
async function run(){
 const engine=process.env.RSS_CHECK_ENGINE||'webkit',launch={headless:true};
 if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);launch.executablePath=process.env.RSS_CHROMIUM_PATH;launch.ignoreDefaultArgs=['--disable-features='+defaults];launch.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[engine].launch(launch),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
  const source={bookSourceUrl:origin+'/public/source',bookSourceName:'Public',searchUrl:origin+'/public/search',exploreUrl:'@js:java.ajax("'+origin+'/public/categories")',ruleSearch:{bookList:'a',name:'text',bookUrl:'href'},ruleBookInfo:{tocUrl:'a@href'},ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'},ruleContent:{content:'p@text'},extra:{kept:true}};
  await page.evaluate(async source=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const tx=db.transaction(['sources','sourceRevisions'],'readwrite');for(const name of ['sources','sourceRevisions'])tx.objectStore(name).clear();tx.objectStore('sources').put(source,source.bookSourceUrl);tx.objectStore('sourceRevisions').put(crypto.randomUUID(),source.bookSourceUrl);await new Promise(resolve=>tx.oncomplete=resolve);db.close();},source);
  const enter=async()=>{await page.getByRole('button',{name:'我的',exact:true}).click();await page.getByRole('button',{name:/^书源管理/}).click();await page.getByRole('button',{name:'书源管理菜单',exact:true}).click();await page.getByRole('button',{name:'校验书源',exact:true}).click();};
  await page.reload();await enter();
  const dialog=()=>page.getByRole('dialog',{name:'校验书源',exact:true}),config=()=>page.getByRole('dialog',{name:'校验设置',exact:true});
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const tx=db.transaction([...db.objectStoreNames]),out={};await Promise.all([...db.objectStoreNames].map(async name=>{const store=tx.objectStore(name);out[name]=await new Promise(resolve=>{const q=store.getAll();q.onsuccess=()=>resolve(q.result);});}));db.close();return out;});
  const settings=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const value=await new Promise(resolve=>{const q=db.transaction('settings').objectStore('settings').get('sourceCheckOptions');q.onsuccess=()=>resolve(q.result);});db.close();return value;});
  const stored=async()=>(await snapshot()).sources[0];
  const openConfig=async()=>{await dialog().getByRole('button',{name:'校验设置',exact:true}).click();await config().waitFor();};
  const defaults={domain:false,search:true,discovery:true,info:true,toc:true,content:true,timeoutSeconds:180,concurrency:1,quickMode:false,writeSourceComment:true};
  const labels={domain:'域名',search:'搜索',discovery:'发现',info:'详情',toc:'目录',content:'正文'};
  const configure=async values=>{
   await openConfig();const desired={...defaults,...values};
   for(const key of ['domain','search','discovery','info','toc','content']){const item=config().getByRole('checkbox',{name:'校验'+labels[key],exact:true});if(await item.isEnabled())await item.setChecked(desired[key]);else assert.equal(await item.isChecked(),desired[key]);}
   await config().getByRole('textbox',{name:'校验超时秒数',exact:true}).fill(String(desired.timeoutSeconds));await config().getByRole('button',{name:'保存设置',exact:true}).click();await config().waitFor({state:'hidden'});assert.deepEqual(await settings(),desired);
  };
  const check=async()=>{const input=dialog().getByRole('textbox',{name:'校验关键词',exact:true});if(await input.isEnabled())await input.fill('Public');await dialog().getByRole('button',{name:'校验当前列表',exact:true}).click();};
  const complete=async()=>{await until(()=>dialog().getByRole('button',{name:'校验当前列表',exact:true}).isEnabled());return stored();};
  const before=await snapshot();await openConfig();await config().getByRole('textbox',{name:'校验超时秒数'}).fill('2');await config().getByRole('button',{name:'取消',exact:true}).click();assert.deepEqual(await snapshot(),before);
  await openConfig();await config().getByRole('button',{name:'保存设置',exact:true}).click();await config().waitFor({state:'hidden'});assert.deepEqual(await snapshot(),before);
  await openConfig();for(const invalid of ['','0','301','1.5']){await config().getByRole('textbox',{name:'校验超时秒数'}).fill(invalid);await config().getByRole('button',{name:'保存设置',exact:true}).click();await config().getByRole('alert').waitFor();}await page.keyboard.press('Escape');assert.deepEqual(await snapshot(),before);
  for(const [options,expected] of [
   [{discovery:false,info:false,toc:false,content:false},['search']],
   [{discovery:false,toc:false,content:false},['search','book']],
   [{discovery:false,content:false},['search','book','toc']],
   [{search:false},['categories','explore','book','toc','chapter']],
   [{domain:true,search:false,discovery:false,info:false,toc:false,content:false},['domain']],
   [{},['search','book','toc','chapter','categories','explore','book','toc','chapter']]
  ]){await configure(options);const mark=requests.length;await check();assert.equal((await complete()).checkResult.status,'ok');assert.deepEqual(requests.slice(mark),expected);}
  await page.reload();await enter();assert.deepEqual(await settings(),defaults);
  empty='explore';await check();assert.equal((await complete()).checkResult.status,'error');empty='';await check();assert.equal((await complete()).checkResult.status,'ok');
  await configure({domain:true,search:false,discovery:false,info:false,toc:false,content:false,timeoutSeconds:1});slow='domain';let mark=canceled.length;await check();await until(()=>canceled.length===mark+1);assert.equal((await complete()).checkResult.message,'校验超时（1 秒）');slow='';await check();assert.equal((await complete()).checkResult.status,'ok');
  for(const [stage,streaming,action] of [['domain',false,'stop'],['categories',false,'stop'],['categories',true,'close'],['explore',true,'escape'],['explore',false,'unmount']]){
   await configure(stage==='domain'?{domain:true,search:false,discovery:false,info:false,toc:false,content:false}:{search:false});slow=stage;stream=streaming;const saved=await snapshot();mark=canceled.length;await check();await until(()=>held.has(stage));
   if(action==='stop')await dialog().getByRole('button',{name:'停止校验',exact:true}).click();else if(action==='close')await dialog().getByRole('button',{name:'关闭',exact:true}).click();else if(action==='escape'){await dialog().getByRole('button',{name:'停止校验',exact:true}).focus();await page.keyboard.press('Escape');}else await page.reload();
   await until(()=>canceled.length===mark+1);assert.deepEqual(await snapshot(),saved,'Persistent state changed after '+action+' at '+stage);slow='';stream=false;
   if(action==='unmount')await enter();else if(action!=='stop'){await page.getByRole('button',{name:'书源管理菜单',exact:true}).click();await page.getByRole('button',{name:'校验书源',exact:true}).click();}
   await check();assert.equal((await complete()).checkResult.status,'ok');
  }
  await openConfig();let layouts=0,safeAreas=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){
    const style=safe?await page.addStyleTag({content:css(insets)}):null,bounds=await config().boundingBox();assert.ok(bounds.x>=(safe?insets.left:0)&&bounds.y>=(safe?insets.top:0)&&bounds.x+bounds.width<=width-(safe?insets.right:0)+1&&bounds.y+bounds.height<=height-(safe?insets.bottom:0)+1,JSON.stringify({width,height,safe,bounds}));
    const boxes=await config().locator('button,input:not([type=checkbox]),.check-line').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));assert.ok(boxes.every(b=>b.width>=44&&b.height>=44));assert.ok(await config().evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await config().getByRole('button',{name:'保存设置',exact:true}).scrollIntoViewIfNeeded();const button=await config().getByRole('button',{name:'保存设置',exact:true}).boundingBox();assert.ok(button.y>=bounds.y&&button.y+button.height<=bounds.y+bounds.height+1);
    await config().getByRole('textbox',{name:'校验超时秒数'}).focus();await page.keyboard.press('End');if(style){await style.evaluate(el=>el.remove());safeAreas++;}else layouts++;
   }
  }
  await config().getByRole('button',{name:'取消',exact:true}).focus();await page.keyboard.press('Enter');await config().waitFor({state:'hidden'});assert.deepEqual(errors,[]);
  return {engine,requests:requests.length,serverVerifiedCancellations:canceled.length,independentStages:true,discoveryFreshEachCheck:true,domainHead:true,timeoutAndRetry:true,stopCloseEscapeUnmount:true,cancelAndNoopSettingsZeroWrites:true,settingsReload:true,persistentCollectionsPreserved:true,layouts,syntheticSafeAreas:safeAreas,keyboardAndScroll:true};
 }catch(error){if(page&&process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,'check-options-'+engine+'-failure.png')}).catch(()=>{});throw error;}finally{await browser.close();}
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));console.log(JSON.stringify(await run()));})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();});
