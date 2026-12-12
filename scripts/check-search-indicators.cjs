const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..'),fixture=require('./fixtures/search-indicators.json');
const requests=[],canceled=[];let slow=false;
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://public.test');
 if(url.pathname.startsWith('/public/')){
  requests.push(req.url);let done=false;res.on('finish',()=>{done=true;});res.on('close',()=>{if(!done)canceled.push(req.url);});if(slow)return;
  const name=url.pathname.split('/').at(-1),rows=url.searchParams.get('page')==='1'?fixture.results[name]:[];
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(rows.map(row=>({...row,url:'http://'+req.headers.host+'/'+name+'/'+row.id}))));return;
 }
 const file=path.resolve(root,'dist',url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
async function until(check){const end=Date.now()+12000;while(!check()){if(Date.now()>end)throw Error('Public indicator HTTP timeout '+JSON.stringify({requests,canceled}));await new Promise(resolve=>setTimeout(resolve,20));}}
function css(insets){return [...fs.readFileSync(path.join(root,'dist/index.html'),'utf8').matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(m=>fs.readFileSync(path.join(root,'dist',m[1]),'utf8')).join('\n').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px');}
async function check(){
 const engine=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
 if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[engine].launch(options),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
  await page.evaluate(async({fixture,origin})=>{
   const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const tx=db.transaction(['books','records','sources','settings'],'readwrite');
   for(const store of ['books','records','sources'])tx.objectStore(store).clear();
   for(const item of fixture.books){const book={kind:'txt',chapters:[{title:'Public chapter',content:'Public body.'}],chapter:0,offset:0,added:1,lastRead:0,finished:false,note:'',bookmarks:[],...item,url:item.url?origin+item.url:undefined};tx.objectStore('books').put(book,book.id);}
   for(const record of fixture.records)tx.objectStore('records').put({started:1,seconds:10,chapter:'Public chapter',...record},record.id);
   for(const name of Object.keys(fixture.results)){const source={bookSourceUrl:origin+'/'+name,bookSourceName:name,searchUrl:origin+'/public/'+name+'?page={{page}}&key={{key}}',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',bookUrl:'$.url'}};tx.objectStore('sources').put(source,source.bookSourceUrl);}
   tx.objectStore('settings').put({precise:false,markRead:true,exclusions:'',scope:'all',selected:[]},'searchOptions');await new Promise(resolve=>tx.oncomplete=resolve);db.close();
  },{fixture,origin});await page.reload();
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const names=[...db.objectStoreNames].filter(n=>n!=='sourceRevisions'),tx=db.transaction(names),data={};await Promise.all(names.map(async name=>{const store=tx.objectStore(name),get=method=>new Promise(resolve=>{const q=store[method]();q.onsuccess=()=>resolve(q.result);});data[name]=await Promise.all([get('getAllKeys'),get('getAll')]);}));db.close();return data;});
  const statuses=()=>page.locator('.original-search-result').evaluateAll(rows=>Object.fromEntries(rows.map(row=>[row.querySelector('h3>span').textContent,row.querySelector('[role="img"]')?.getAttribute('aria-label')||null])));
  const search=async()=>{await page.getByRole('button',{name:'搜索书籍',exact:true}).click();await page.getByRole('textbox',{name:'书名或作者',exact:true}).fill('Public');await page.getByRole('button',{name:'开始搜索',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.original-search-result').length===8&&!document.querySelector('[aria-label="停止搜索"]'));};
  const closeSearch=()=>page.getByRole('dialog',{name:'搜索',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();
  const toggle=async enabled=>{await page.getByRole('button',{name:'搜索菜单',exact:true}).click();await page.getByLabel('标记已读书籍',{exact:true}).setChecked(enabled);await page.getByRole('button',{name:'关闭搜索菜单',exact:true}).click({position:{x:8,y:100}});};
  const expected={'Shelf Public':'已在书架','Alias Public':'已在书架','Blank Public':'已在书架','Read Public':'有阅读记录','Old Public':'有阅读记录','Edited Public':'有阅读记录','Different Public':null,'Unseen Public':null};
  await search();assert.deepEqual(await statuses(),expected);const baseline=await snapshot();await toggle(false);assert.equal(await page.getByRole('img',{name:'已在书架',exact:true}).count(),3);assert.equal(await page.getByRole('img',{name:'有阅读记录',exact:true}).count(),0);
  const off=await snapshot();assert.equal(off.settings[1][off.settings[0].indexOf('searchOptions')].markRead,false);const normalized=structuredClone(off);normalized.settings=baseline.settings;assert.deepEqual(normalized,baseline);
  await closeSearch();await page.reload();await search();assert.equal(await page.getByRole('img',{name:'有阅读记录',exact:true}).count(),0);await toggle(true);assert.deepEqual(await statuses(),expected);
  let layouts=0,safeAreas=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){const style=safe?await page.addStyleTag({content:css(insets)}):null;assert.deepEqual(await statuses(),expected);assert.ok(await page.locator('.book-search-page').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    for(const row of await page.locator('.original-search-result').all()){await row.scrollIntoViewIfNeeded();const box=await row.boundingBox();assert.ok(box.width>=44&&box.height>=44&&box.x>=0&&box.x+box.width<=width+1);}
    for(const mark of await page.locator('.shelf-dot,.read-dot').all()){assert.ok(await mark.evaluate(el=>{const box=el.getBoundingClientRect(),head=el.closest('h3').getBoundingClientRect();return box.width===8&&box.height===8&&box.x>=head.x&&box.right<=head.right;}));}
    if(style){await style.evaluate(el=>el.remove());safeAreas++;}else layouts++;
   }
  }
  await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'搜索菜单',exact:true}).focus();await page.keyboard.press('Enter');await page.getByLabel('标记已读书籍',{exact:true}).focus();await page.keyboard.press('Space');assert.equal(await page.getByRole('img',{name:'有阅读记录',exact:true}).count(),0);await page.keyboard.press('Space');await page.getByRole('button',{name:'关闭搜索菜单',exact:true}).click({position:{x:8,y:100}});
  const beforeStop=await snapshot(),count=requests.length;slow=true;await page.getByRole('button',{name:'加载下一页',exact:true}).click();await until(()=>requests.length===count+2);await page.getByRole('button',{name:'停止搜索',exact:true}).click();await until(()=>canceled.length===2);assert.deepEqual(await statuses(),expected);assert.deepEqual(await snapshot(),beforeStop);slow=false;
  await page.getByRole('button',{name:'加载下一页',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('[aria-label="停止搜索"]')&&!document.querySelector('.search-load-more'));assert.deepEqual(await statuses(),expected);await closeSearch();
  await page.getByRole('button',{name:'更多选项',exact:true}).click();await page.getByRole('button',{name:'书架管理',exact:true}).click();let dialog=page.getByRole('dialog',{name:'书架管理',exact:true});await dialog.getByRole('textbox',{name:'搜索书架',exact:true}).fill('Shelf Public');await dialog.getByRole('checkbox').check();await dialog.getByRole('button',{name:'删除',exact:true}).click();
  const confirmDelete=dialog.getByRole('dialog',{name:'删除所选书籍',exact:true});
  assert.match(await confirmDelete.innerText(),/删除选中的 1 本书/);
  await confirmDelete.getByRole('button',{name:'确认删除',exact:true}).click();
  await confirmDelete.waitFor({state:'detached'});
  await dialog.getByRole('checkbox').waitFor({state:'detached'});await dialog.getByRole('button',{name:'关闭',exact:true}).click();
  await search();assert.deepEqual(await statuses(),{...expected,'Shelf Public':'有阅读记录'});await closeSearch();
  await page.getByRole('button',{name:'我的',exact:true}).click();await page.getByRole('button',{name:'阅读记录 记录阅读时长',exact:true}).click();await page.getByRole('button',{name:'编辑《Read Public》 · Writer的阅读记录',exact:true}).click();dialog=page.getByRole('dialog',{name:'编辑阅读记录',exact:true});await dialog.getByRole('textbox',{name:'记录显示书名',exact:true}).fill('Unseen Public');await dialog.getByRole('button',{name:'保存显示信息',exact:true}).click();await dialog.waitFor({state:'detached'});await page.getByRole('dialog',{name:'阅读记录',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();await page.getByRole('button',{name:'书架',exact:true}).click();
  await search();assert.deepEqual(await statuses(),{...expected,'Shelf Public':'有阅读记录','Read Public':null,'Unseen Public':'有阅读记录'});await closeSearch();
  await page.getByRole('button',{name:'我的',exact:true}).click();await page.getByRole('button',{name:'阅读记录 记录阅读时长',exact:true}).click();await page.getByRole('button',{name:'阅读记录菜单',exact:true}).click();await page.getByRole('menuitem',{name:'清除全部阅读记录',exact:true}).click();await page.getByRole('button',{name:'确认清除全部记录',exact:true}).click();await page.getByRole('button',{name:'确认清除全部记录',exact:true}).waitFor({state:'detached'});await page.getByRole('dialog',{name:'阅读记录',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();await page.getByRole('button',{name:'书架',exact:true}).click();
  await search();assert.deepEqual(await statuses(),{...expected,'Shelf Public':null,'Read Public':null,'Old Public':null,'Edited Public':null});await closeSearch();await page.reload();await search();assert.equal(await page.getByRole('img',{name:'有阅读记录',exact:true}).count(),0);assert.equal(await page.getByRole('img',{name:'已在书架',exact:true}).count(),2);
  const final=await snapshot();assert.equal(final.records[1].length,0);assert.deepEqual(final.books[1],baseline.books[1].filter(b=>b.id!=='shelf'));for(const name of Object.keys(baseline).filter(n=>!['books','records','settings'].includes(n)))assert.deepEqual(final[name],baseline[name]);assert.deepEqual(errors,[]);
  return {engine,requests:requests.length,serverVerifiedCancellations:canceled.length,shelfPrecedence:true,groupedUrl:true,missingAuthor:true,offShelfRecords:true,displayEdit:true,clearAndReload:true,togglePersists:true,stopSnapshotExact:true,unrelatedDataExact:true,layouts,syntheticSafeAreas:safeAreas,keyboard:true};
 }catch(error){if(page&&process.env.RSS_CHECK_FAILURE_SCREENSHOT)await page.screenshot({path:process.env.RSS_CHECK_FAILURE_SCREENSHOT,fullPage:true});throw error;}finally{await browser.close();}
}
server.listen(0,'127.0.0.1',()=>check().then(value=>console.log(JSON.stringify(value))).catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();}));
