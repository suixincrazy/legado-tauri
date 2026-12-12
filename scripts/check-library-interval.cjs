const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..');
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://public.test');
 const file=path.resolve(root,'dist',url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
function css(insets){return [...fs.readFileSync(path.join(root,'dist/index.html'),'utf8').matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(m=>fs.readFileSync(path.join(root,'dist',m[1]),'utf8')).join('\n').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px');}
async function check(){
 const engine=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
 if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[engine].launch(options),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
  page.setDefaultTimeout(6000);
  await page.evaluate(async()=>{
    const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
    const tx=db.transaction('books','readwrite');
    for(let i=0;i<24;i++){
      const id=String(i).padStart(2,'0');
      tx.objectStore('books').put({id,name:i===6?'Public'.repeat(30):'同名',author:(i===2?'其他':'可见')+id,kind:'txt',chapters:[{title:'正文',content:id}],chapter:0,offset:0.4,added:1,lastRead:0,finished:false,note:id,bookmarks:[]},id);
    }
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
  });
  const button=name=>page.getByRole('button',{name,exact:true});
  const open=async()=>{await page.reload();await button('搜索书籍').waitFor();await button('更多选项').click();await button('书架管理').click();await page.locator('.library-manage-row').nth(23).waitFor();};
  await open();
  const rows=page.locator('.library-manage-row'),search=page.getByLabel('搜索书架'),interval=button('选中所选区间');
  const checked=()=>rows.evaluateAll(items=>items.flatMap((node,i)=>node.querySelector('input').checked?[i]:[]));
  await rows.nth(2).click();await search.fill('可见');assert.equal(await interval.isDisabled(),true);
  await rows.nth(4).click();await rows.nth(1).click();await interval.focus();await page.keyboard.press('Enter');
  assert.deepEqual(await checked(),[1,2,3,4]);
  const layouts=[[320,568,0,0,0],[390,844,47,0,34],[844,390,0,47,21],[834,1194,24,0,20],[1194,834,24,0,20],[640,360,0,32,21],[507,768,24,0,20]];
  for(const [width,height,top,side,bottom] of layouts){
    await page.setViewportSize({width,height});
    const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
    await rows.last().click();await rows.last().click();
    await interval.click();
    const box=await interval.boundingBox();
    assert.ok(box&&box.width>=44&&box.height>=44&&box.x>=side&&box.x+box.width<=width-side+1&&box.y>=top&&box.y+box.height<=height-bottom+1,JSON.stringify({width,box}));
    assert.ok(await page.locator('.activity-page>.modal-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'overflow '+width);
    await button('删除').click();
    const dialog=page.getByRole('dialog',{name:'删除所选书籍'});
    assert.match(await dialog.innerText(),/4 本书/);
    const rect=await dialog.boundingBox();
    assert.ok(rect&&rect.x>=side&&rect.x+rect.width<=width-side+1&&rect.y>=top&&rect.y+rect.height<=height-bottom+1,JSON.stringify({width,rect}));
    await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
    assert.deepEqual(await checked(),[1,2,3,4]);
    await style.evaluate(el=>el.remove());
  }
  await search.fill('');assert.deepEqual(await checked(),[1,2,3,4,5]);
  await search.fill('可见');await button('标为已读').click();
  const saved=async()=>page.evaluate(async()=>{
    const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
    const books=await new Promise(resolve=>{const q=db.transaction('books').objectStore('books').getAll();q.onsuccess=()=>resolve(q.result);});
    db.close();return books.filter(b=>b.finished).map(b=>b.id);
  });
  const end=Date.now()+5000;
  while((await saved()).length<4&&Date.now()<end)await page.waitForTimeout(30);
  await open();assert.deepEqual(await checked(),[]);assert.deepEqual(await saved(),['01','03','04','05']);
  assert.deepEqual(errors,[]);console.log(JSON.stringify({engine,layouts:layouts.length,keyboard:true,filtered:true,reload:true}));
 }finally{await browser.close();}
}
server.listen(0,'127.0.0.1',()=>check().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();}));
