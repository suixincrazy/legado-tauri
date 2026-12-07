const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..'),fixture=require('./fixtures/search-relevance.json');
const requests=[],canceled=[],betaResponses=[];let slow=false,holdBeta=true;
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://public.test');
 if(url.pathname.startsWith('/public/')){
  requests.push(req.url);let finished=false;res.on('finish',()=>{finished=true;});res.on('close',()=>{if(!finished)canceled.push(req.url);});
  if(slow)return;
  const name=url.pathname.split('/').at(-1),page=url.searchParams.get('page')||'1',rows=(fixture[name]?.[page]||[]).map(row=>({...row,url:'http://'+req.headers.host+'/'+name+'/'+row.id}));
  const send=()=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(rows));};
  if(name==='Beta'&&page==='1'&&holdBeta)betaResponses.push(send);else send();return;
 }
 const file=path.resolve(root,'dist',url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
async function until(check){const deadline=Date.now()+12000;while(!check()){if(Date.now()>deadline)throw Error('Public search server timeout '+JSON.stringify({requests,canceled}));await new Promise(resolve=>setTimeout(resolve,20));}}
function css(insets){const html=fs.readFileSync(path.join(root,'dist/index.html'),'utf8');return [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(match=>fs.readFileSync(path.join(root,'dist',match[1]),'utf8')).join('\n').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px');}
async function check(){
 const engine=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
 if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[engine].launch(options),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
  const sources=Object.keys(fixture).map(name=>({bookSourceUrl:origin+'/'+name,bookSourceName:name,searchUrl:origin+'/public/'+name+'?key={{key}}&page={{page}}',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',kind:'$.category',bookUrl:'$.url'}}));
  await page.evaluate(async sources=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const tx=db.transaction(['sources','settings'],'readwrite');tx.objectStore('sources').clear();for(const s of sources)tx.objectStore('sources').put(s,s.bookSourceUrl);tx.objectStore('settings').put({precise:false,markRead:true,exclusions:'',scope:'all',selected:[]},'searchOptions');await new Promise(resolve=>tx.oncomplete=resolve);db.close();},sources);
  await page.reload();await page.getByRole('button',{name:'搜索书籍',exact:true}).click();
  const search=async word=>{await page.getByRole('textbox',{name:'书名或作者',exact:true}).fill(word);await page.getByRole('button',{name:'开始搜索',exact:true}).click();if(holdBeta){await page.locator('.original-search-result h3>span').filter({hasText:'Partial Public'}).waitFor();await until(()=>betaResponses.length===1);holdBeta=false;betaResponses.splice(0).forEach(send=>send());}await page.waitForFunction(()=>!document.querySelector('[aria-label="停止搜索"]')&&document.querySelector('.original-search-result'));};
  const names=()=>page.locator('.original-search-result h3>span').allTextContents();
  const row=name=>page.locator('.original-search-result').filter({has:page.locator('h3>span').filter({hasText:new RegExp('^'+name+'$')})});
  const first=['Public','By writer','Tagged','Partial Public','Public companion','Other early'],second=['Public','By writer','New exact','Tagged','Partial Public','Public companion','Other early'];
  await search('Public');assert.deepEqual(await names(),first);assert.equal(await row('Public').locator('.origin-badge').textContent(),'2');assert.equal(await row('Partial Public').locator('.origin-badge').textContent(),'1');
  await row('Partial Public').click();let dialog=page.getByRole('dialog',{name:'选择书源',exact:true});assert.equal(await dialog.locator('.setting-row').count(),2);await dialog.getByRole('button',{name:'取消',exact:true}).click();
  await page.getByRole('button',{name:'加载下一页',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('[aria-label="停止搜索"]')&&document.body.textContent.includes('New exact'));assert.deepEqual(await names(),second);assert.equal(await row('Partial Public').locator('.origin-badge').textContent(),'2');
  await page.getByRole('button',{name:'搜索菜单',exact:true}).click();await page.getByLabel('精准搜索',{exact:true}).check();await page.getByRole('button',{name:'关闭搜索菜单',exact:true}).click({position:{x:8,y:100}});assert.deepEqual(await names(),second.slice(0,-1));
  await page.getByRole('button',{name:'搜索菜单',exact:true}).click();await page.getByRole('button',{name:'搜索结果屏蔽',exact:true}).click();dialog=page.getByRole('dialog',{name:'搜索结果屏蔽',exact:true});await dialog.getByRole('textbox',{name:'屏蔽关键词',exact:true}).fill('tagged');await dialog.getByRole('button',{name:'确定',exact:true}).click();assert.deepEqual(await names(),second.filter(n=>!['Other early','Tagged'].includes(n)));
  await page.getByRole('dialog',{name:'搜索',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();await page.reload();await page.getByRole('button',{name:'搜索书籍',exact:true}).click();holdBeta=true;await search('Public');assert.deepEqual(await names(),first.filter(n=>!['Other early','Tagged'].includes(n)));
  await page.getByRole('button',{name:'搜索菜单',exact:true}).click();assert.ok(await page.getByLabel('精准搜索',{exact:true}).isChecked());await page.getByRole('button',{name:'搜索结果屏蔽',exact:true}).click();dialog=page.getByRole('dialog',{name:'搜索结果屏蔽',exact:true});assert.equal(await dialog.getByRole('textbox',{name:'屏蔽关键词',exact:true}).inputValue(),'tagged');await dialog.getByRole('textbox',{name:'屏蔽关键词',exact:true}).fill('');await dialog.getByRole('button',{name:'确定',exact:true}).click();
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const names=[...db.objectStoreNames].filter(n=>n!=='sourceRevisions'),tx=db.transaction(names),data={};await Promise.all(names.map(async name=>{const store=tx.objectStore(name),get=method=>new Promise(resolve=>{const q=store[method]();q.onsuccess=()=>resolve(q.result);});data[name]=await Promise.all([get('getAllKeys'),get('getAll')]);}));db.close();return data;});
  const before=await snapshot();slow=true;const count=requests.length;await page.getByRole('button',{name:'加载下一页',exact:true}).click();await until(()=>requests.length===count+2);await page.getByRole('button',{name:'停止搜索',exact:true}).click();await until(()=>canceled.length===2);assert.deepEqual(await names(),first.slice(0,-1));assert.deepEqual(await snapshot(),before);
  slow=false;await page.getByRole('button',{name:'加载下一页',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('[aria-label="停止搜索"]')&&document.body.textContent.includes('New exact'));assert.deepEqual(await names(),second.slice(0,-1));assert.ok(requests.slice(-4).every(url=>url.includes('page=2')));
  let layouts=0,safeAreas=0;
  await row('Partial Public').click();
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){
    const style=safe?await page.addStyleTag({content:css(insets)}):null;dialog=page.getByRole('dialog',{name:'选择书源',exact:true});assert.equal(await dialog.locator('.setting-row').count(),3);
    const box=await dialog.boundingBox();assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=width+1&&box.y+box.height<=height+1,JSON.stringify({width,height,box}));
    for(const control of await dialog.locator('button').all()){const b=await control.boundingBox();assert.ok(b.width>=44&&b.height>=44,JSON.stringify(b));}
    assert.ok(await page.locator('.book-search-page').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(style){await style.evaluate(el=>el.remove());safeAreas++;}else layouts++;
   }
  }
  await dialog.getByRole('button',{name:'取消',exact:true}).focus();await page.keyboard.press('Enter');assert.equal(await page.getByRole('dialog',{name:'选择书源',exact:true}).count(),0);await row('Other early').count();
  assert.deepEqual(errors,[]);return {engine,requests:requests.length,serverVerifiedCancellations:canceled.length,relevanceTiers:true,uniqueSourceCounts:true,allOriginUrlsRetained:true,preciseSubstrings:true,exclusionsAndReload:true,paginationAndRetry:true,stopPersistentSnapshotExact:true,layouts,syntheticSafeAreas:safeAreas,keyboard:true};
 }catch(error){if(page&&process.env.RSS_CHECK_FAILURE_SCREENSHOT)await page.screenshot({path:process.env.RSS_CHECK_FAILURE_SCREENSHOT,fullPage:true});throw error;}finally{await browser.close();}
}
server.listen(0,'127.0.0.1',()=>check().then(v=>console.log(JSON.stringify(v))).catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();}));
