const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..'),fixture=require('./fixtures/search-source-results.json');
const requests=[],canceled=[];let slow=false,fail=false,empty=false;
const longName='Beta Public '+('Long public source label '.repeat(8));
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://public.test');
 if(url.pathname.startsWith('/public/')){
  requests.push(req.url);let done=false;res.on('finish',()=>{done=true;});res.on('close',()=>{if(!done)canceled.push(req.url);});if(slow)return;
  if(fail){fail=false;res.writeHead(503);res.end('Public source failure');return;}
  const id=url.pathname.split('/').at(-1),rows=empty?[]:fixture.pages[url.searchParams.get('page')]||[];
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify(rows.map(row=>({...row,url:'http://'+req.headers.host+'/book/'+id+'/'+row.id}))));return;
 }
 if(url.pathname.startsWith('/book/')){res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<html><body><h1>Public Candidate</h1><a class="ch" href="/ch1">第一章</a></body></html>');return;}
 const file=path.resolve(root,'dist',url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
async function until(check){const end=Date.now()+12000;while(!check()){if(Date.now()>end)throw Error('Public source results HTTP timeout '+JSON.stringify({requests,canceled}));await new Promise(resolve=>setTimeout(resolve,20));}}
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
   for(const {id,...value} of fixture.sources){const source={...value,bookSourceName:id==='Beta'?longName:value.bookSourceName,bookSourceUrl:origin+'/'+id,searchUrl:origin+'/public/'+id+'?page={{page}}&key={{key}}',ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',bookUrl:'$.url'},ruleToc:{chapterList:'a.ch',chapterName:'text',chapterUrl:'href'}};tx.objectStore('sources').put(source,source.bookSourceUrl);}
   const first=fixture.pages['1'][0],second=fixture.pages['1'][1];
   tx.objectStore('books').put({id:'public-shelf-book',name:first.name,author:first.author,kind:'online',sourceUrl:origin+'/Alpha',url:origin+'/book/Alpha/'+first.id,chapters:[{title:'第一章',url:origin+'/ch1'}],chapter:0,offset:0,added:1,lastRead:0,finished:false,note:'',bookmarks:[]},'public-shelf-book');
   tx.objectStore('records').put({id:'public-read-record',bookId:'off-shelf',bookName:second.name,author:second.author,chapter:'第一章',started:1,seconds:60},'public-read-record');
   tx.objectStore('settings').put({precise:false,markRead:true,exclusions:'',scope:'groups',selected:['Public']},'searchOptions');await new Promise(resolve=>tx.oncomplete=resolve);db.close();
  },{fixture,origin,longName});await page.reload();
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const names=[...db.objectStoreNames].filter(n=>n!=='sourceRevisions'),tx=db.transaction(names),data={};await Promise.all(names.map(async name=>{const store=tx.objectStore(name),get=method=>new Promise(resolve=>{const q=store[method]();q.onsuccess=()=>resolve(q.result);});data[name]=await Promise.all([get('getAllKeys'),get('getAll')]);}));db.close();return data;});
  const main=()=>page.getByRole('dialog',{name:'搜索',exact:true}),sheet=()=>page.locator('.search-source-overlay');
  const source=(name='Alpha Public')=>page.getByRole('button',{name:'查看书源结果 '+name,exact:true});
  const settled=()=>page.getByRole('button',{name:'停止搜索',exact:true}).waitFor({state:'detached'}),sourceSettled=()=>sheet().getByRole('button',{name:'停止加载',exact:true}).waitFor({state:'detached'});
  const rows=()=>sheet().locator('.original-search-result'),close=()=>sheet().getByRole('button',{name:'关闭',exact:true}).click();
  const search=async(key='Public')=>{await page.getByRole('textbox',{name:'书名或作者',exact:true}).fill(key);await page.getByRole('button',{name:'开始搜索',exact:true}).click();};
  await page.getByRole('button',{name:'搜索书籍',exact:true}).click();await search();await until(()=>requests.length===2);await settled();const baseline=await snapshot();
  await source().click();await until(()=>requests.length===3);await sourceSettled();assert.equal(await rows().count(),8);
  assert.equal(await sheet().getByRole('img',{name:'已在书架',exact:true}).count(),1);assert.equal(await sheet().getByRole('img',{name:'有阅读记录',exact:true}).count(),1);
  fail=true;await sheet().getByRole('button',{name:'加载下一页',exact:true}).click();await sheet().getByRole('alert').waitFor();assert.ok((await sheet().getByRole('alert').textContent()).includes('HTTP 503'));assert.equal(await rows().count(),8);await sheet().getByRole('button',{name:'重试',exact:true}).click();await until(()=>requests.length===5);await sourceSettled();assert.equal(await rows().count(),10);assert.ok(requests[3].includes('page=2')&&requests[4].includes('page=2'));
  await sheet().locator('.search-source-results').evaluate(el=>{el.scrollTop=234;el.dispatchEvent(new Event('scroll',{bubbles:true}));});const scroll=await sheet().locator('.search-source-results').evaluate(el=>el.scrollTop);assert.ok(scroll>0);
  await close();await source().click();assert.equal(requests.length,5);assert.equal(await rows().count(),10);assert.equal(await sheet().locator('.search-source-results').evaluate(el=>el.scrollTop),scroll);
  slow=true;await sheet().getByRole('button',{name:'加载下一页',exact:true}).click();await until(()=>requests.length===6);await close();await until(()=>canceled.length===1);await source().click();assert.equal(requests.length,6);slow=false;await sheet().getByRole('button',{name:'继续加载',exact:true}).click();await until(()=>requests.length===7);await sourceSettled();await sheet().getByText('已显示全部结果',{exact:true}).waitFor();assert.ok(requests[5].includes('page=3')&&requests[6].includes('page=3'));
  await page.evaluate(()=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();});await page.keyboard.press('Tab');assert.equal(await sheet().evaluate(el=>el.contains(document.activeElement)),true);await close();
  await source(longName).click();await until(()=>requests.length===8);await sourceSettled();assert.equal(await rows().count(),8);slow=true;await sheet().getByRole('button',{name:'加载下一页',exact:true}).click();await until(()=>requests.length===9);await sheet().getByRole('button',{name:'停止加载',exact:true}).click();await until(()=>canceled.length===2);assert.equal(await rows().count(),8);slow=false;await sheet().getByRole('button',{name:'继续加载',exact:true}).click();await until(()=>requests.length===10);await sourceSettled();assert.equal(await rows().count(),10);assert.ok(requests[8].includes('page=2')&&requests[9].includes('page=2'));
  let layouts=0,safeAreas=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){const style=safe?await page.addStyleTag({content:css(insets)}):null;const dialog=sheet().getByRole('dialog');assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const closeBox=await sheet().getByRole('button',{name:'关闭',exact:true}).boundingBox();assert.ok(closeBox.y>=(safe?insets.top:0)-1&&closeBox.x>=(safe?insets.left:0)-1,JSON.stringify({width,height,safe,closeBox}));
    for(const control of await sheet().getByRole('button').all()){await control.scrollIntoViewIfNeeded();const box=await control.boundingBox();assert.ok(box.width>=44&&box.height>=44&&box.x>=(safe?insets.left:0)-1&&box.x+box.width<=width-(safe?insets.right:0)+1,JSON.stringify({width,height,safe,box}));assert.ok(box.y>=(safe?insets.top:0)-1&&box.y+Math.min(box.height,44)<=height-(safe?insets.bottom:0)+1,JSON.stringify({width,height,safe,box}));}
    if(style){await style.evaluate(el=>el.remove());safeAreas++;}else layouts++;
   }
  }
  await page.setViewportSize({width:390,height:844});await sheet().getByRole('button',{name:'关闭',exact:true}).focus();await page.keyboard.press('Shift+Tab');assert.equal(await sheet().getByRole('button',{name:'加载下一页',exact:true}).evaluate(el=>el===document.activeElement),true);await page.keyboard.press('Tab');assert.equal(await sheet().getByRole('button',{name:'关闭',exact:true}).evaluate(el=>el===document.activeElement),true);await page.keyboard.press('Escape');await sheet().waitFor({state:'detached'});await main().waitFor();assert.deepEqual(await snapshot(),baseline);
  let mainLayouts=0,mainSafeAreas=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){const style=safe?await page.addStyleTag({content:css(insets)}):null;assert.ok(await main().locator('.book-search-page').evaluate(el=>el.scrollWidth<=el.clientWidth+1),JSON.stringify({width,height,safe}));
    for(const control of await main().locator('.search-source-links button').all()){await control.scrollIntoViewIfNeeded();const box=await control.boundingBox();assert.ok(box.width>=44&&box.height>=44&&box.x>=(safe?insets.left:0)-1&&box.x+box.width<=width-(safe?insets.right:0)+1,JSON.stringify({width,height,safe,box}));}
    if(style){await style.evaluate(el=>el.remove());mainSafeAreas++;}else mainLayouts++;
   }
  }
  await page.setViewportSize({width:390,height:844});
  // Opening and returning does not reset the main list's scroll offset.
  await main().locator(':scope > .modal-body').evaluate(el=>{el.scrollTop=123;});const mainScroll=await main().locator(':scope > .modal-body').evaluate(el=>el.scrollTop);assert.ok(mainScroll>0);await source(longName).evaluate(el=>el.click());await close();assert.equal(await main().locator(':scope > .modal-body').evaluate(el=>el.scrollTop),mainScroll);
  await page.getByRole('textbox',{name:'书名或作者',exact:true}).fill('Unsubmitted');await page.keyboard.press('Escape');await source(longName).click();assert.equal(await sheet().locator('.search-source-context').textContent(),'关键词：Public');assert.equal(requests.length,10);await close();
  // Uncached source also uses the committed keyword while the input still holds unsubmitted text.
  await source().click();await until(()=>requests.length===11);await sourceSettled();assert.ok(requests[10].includes('/Alpha?page=1&key=Public'));assert.equal(await rows().count(),8);await close();
  empty=true;await source(longName).click();await until(()=>requests.length===12);await sourceSettled();await sheet().getByText('没有搜索到书籍',{exact:true}).waitFor();empty=false;await close();
  slow=true;await source().click();await until(()=>requests.length===13);await close();await until(()=>canceled.length===3);slow=false;await source(longName).click();await until(()=>requests.length===14);await sourceSettled();assert.ok(requests[13].includes('/Beta?page=1&key=Public'));assert.equal(await rows().count(),8);await close();
  // Opening a candidate from SearchSourceResults opens BookDetails (both shelf and non-shelf) without losing main search.
  await source(longName).click();await rows().nth(0).click();await sheet().waitFor({state:'detached'});await page.getByRole('dialog',{name:'书籍详情',exact:true}).waitFor();await page.getByRole('dialog',{name:'书籍详情',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();await main().waitFor();assert.deepEqual(await snapshot(),baseline);
  await source().click();await until(()=>requests.length===15);await sourceSettled();await rows().nth(0).click();await sheet().waitFor({state:'detached'});await page.getByRole('dialog',{name:'书籍详情',exact:true}).waitFor();await page.getByRole('dialog',{name:'书籍详情',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();await main().waitFor();assert.deepEqual(await snapshot(),baseline);
  slow=true;await page.getByRole('button',{name:'加载下一页',exact:true}).click();await until(()=>requests.length===17);slow=false;await source(longName).click();await until(()=>requests.length===18&&canceled.length===5);await sourceSettled();assert.equal(await rows().count(),8);assert.ok(requests[17].includes('/Beta?page=1&key=Public'));await close();
  await search('Fresh');await until(()=>requests.length===20);await settled();await source().click();await until(()=>requests.length===21);await sourceSettled();assert.ok(requests[20].includes('key=Fresh')&&requests[20].includes('page=1'));assert.equal(await rows().count(),8);await close();
  const final=await snapshot();for(const name of Object.keys(baseline).filter(n=>n!=='settings'))assert.deepEqual(final[name],baseline[name]);assert.equal(final.settings[1][final.settings[0].indexOf('searchOptions')].scope,'groups');assert.deepEqual(errors,[]);
  return {engine,requests:requests.length,serverVerifiedCancellations:canceled.length,sourcePaging:true,errorRetrySamePage:true,stopRetrySamePage:true,deduplication:true,terminal:true,emptyFirstPage:true,statusIndicators:true,candidateDetails:true,reopenScroll:true,mainScroll:true,committedKeywordUncached:true,newQueryClearsPages:true,navigationSnapshotExact:true,layouts,syntheticSafeAreas:safeAreas,mainLayouts,mainSafeAreas,keyboard:true};
 }catch(error){if(page&&process.env.RSS_CHECK_FAILURE_SCREENSHOT)await page.screenshot({path:process.env.RSS_CHECK_FAILURE_SCREENSHOT,fullPage:true});throw error;}finally{await browser.close();}
}
server.listen(0,'127.0.0.1',()=>check().then(value=>console.log(JSON.stringify(value))).catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();}));
