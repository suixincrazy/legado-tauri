const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..');
let coverHits=0,coverOffline=false;
const requests=[],aborted=[];
let catalogMode='slow';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMoyV34HwAFXQKCQwXHOAAAAABJRU5ErkJggg==','base64');
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://public.test');
 if(url.pathname.startsWith('/catalog/')){
   requests.push(url.pathname);
   const [, ,action,id]=url.pathname.split('/');
   res.setHeader('Content-Type','text/html; charset=utf-8');
   res.setHeader('Cache-Control','no-store');
   if(action==='info')res.end('<h1>源书名</h1><p>源作者</p><section>新简介</section><a href="/catalog/toc/'+id+'">目录</a>');
   else if(action==='toc'&&catalogMode==='slow')res.on('close',()=>aborted.push(url.pathname));
   else if(action==='toc'&&catalogMode==='fail-first'&&id==='00')res.end('<p>暂无目录</p>');
   else if(action==='toc')res.end('<a href="/catalog/chapter/b">乙</a><a href="/catalog/chapter/a">甲修订</a><a href="/catalog/chapter/c">丙</a>');
   else res.end('Unexpected chapter request');
   return;
 }
 if(url.pathname==='/fixture-cover.png'){
   coverHits++;
   res.writeHead(coverOffline?503:200,{'Content-Type':'image/png','Cache-Control':'no-store'});
   res.end(coverOffline?undefined:png);return;
 }
 const file=path.resolve(root,'dist',url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
function css(insets){return [...fs.readFileSync(path.join(root,'dist/index.html'),'utf8').matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(m=>fs.readFileSync(path.join(root,'dist',m[1]),'utf8')).join('\n').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px');}
async function check(){
 const engine=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
 if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.headless=false;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--headless=new','--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[engine].launch(options),origin='http://127.0.0.1:'+server.address().port,errors=[];
 try{
  const layouts=[[320,568,0,0,0],[390,844,47,0,34],[844,390,0,47,21],[834,1194,24,0,20],[1194,834,24,0,20],[640,360,0,32,21],[507,768,24,0,20]];
  // Keep a page alive while WebKit closes each isolated shelf context.
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await require('./check-shelf-orientation.cjs')(browser,origin,layouts,css);
  await require('./check-shelf-card-colors.cjs')(browser,origin,layouts,css);
  await require('./check-shelf-immersive.cjs')(browser,origin,layouts,css);
  await require('./check-shelf-wait-count.cjs')(browser,origin,layouts,css);
  await require('./check-shelf-update-badge.cjs')(browser,origin,layouts,css);
  await require('./check-shelf-update-time.cjs')(browser,origin,layouts,css);
  await require('./check-shelf-search-action.cjs')(browser,origin,layouts,css);
  await require('./check-shelf-group-menu.cjs')(browser,origin,layouts,css);
  await require('./check-shelf-selected-group.cjs')(browser,origin,layouts,css);
  await require('./check-txt-volume-rule.cjs')(browser,origin,layouts,css);
  await require('./check-reader-underline.cjs')(browser,origin,layouts,css);
  await require('./check-shelf-compact-details.cjs')(browser,origin,layouts,css);
  await require('./check-shelf-more-info.cjs')(browser,origin,layouts,css);
  await require('./check-shelf-title-lines.cjs')(browser,origin,layouts,css);
  await require('./check-main-navigation-order.cjs')(browser,origin,layouts,css);
  await require('./check-main-navigation-transition.cjs')(browser,origin,layouts,css);
  await require('./check-floating-bottom-bar.cjs')(browser,origin,layouts,css);
  await require('./check-main-page-swipe.cjs')(browser,origin,layouts,css);
  await require('./check-main-navigation-icons.cjs')(browser,origin,layouts,css);
  await require('./check-navigation-icon-packs.cjs')(browser,origin,layouts,css);
  await require('./check-start-recent-reading.cjs')(browser,origin,layouts,css);
  await require('./check-shelf-recent-layouts.cjs')(browser,origin,layouts,css);
  await require('./check-shelf-fast-scroll.cjs')(browser,origin,layouts,css);
  await require('./check-shelf-drag.cjs')(browser,origin,layouts,css);
  await require('./check-discovery-fast-scroll.cjs')(browser,origin,layouts,css);
  await require('./check-shelf-tag-layouts.cjs')(browser,origin,layouts,css);
  page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
  page.setDefaultTimeout(6000);
  await page.evaluate(async()=>{
    const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
    const tx=db.transaction(['books','settings','sources'],'readwrite'),settings=tx.objectStore('settings');
    for(const enabled of [true,false]){
      const key='https://source.test/'+String(enabled).repeat(40);
      tx.objectStore('sources').put({bookSourceName:'公开书源',bookSourceGroup:'测试分组',bookSourceUrl:key,enabled,
        mainJs:'function search(){return [{name:"同名",author:"可见01",bookUrl:"/new"}]}function getChapters(){return [{title:"第一章",url:"/one"},{title:"正文",url:"/two"}]}'},key);
    }
    settings.put({startPage:'books',welcomeShowTime:0,shelfSmartGroups:true,shelfGroupStyle:'tabs',shelfSort:'manual',shelfSortDirection:'asc'},'reader');
    settings.put([
      {id:'legado-group--1',name:'全部书籍',order:0,show:true,enableRefresh:true},
      {id:'public-group-a',name:'Public Group Name That Is Deliberately Long 0123456789',order:1,show:true,enableRefresh:true,bookSort:3},
      {id:'public-group-b',name:'Management Group Beta',order:2,show:true,enableRefresh:true,bookSort:3},
      {id:'legado-group--2',name:'本地',order:3,show:false,enableRefresh:true},
      {id:'public-hidden-empty',name:'Hidden Empty Group',order:4,show:false,enableRefresh:true}
    ],'bookGroups');
    for(let i=0;i<24;i++){
      const id=String(i).padStart(2,'0');
      tx.objectStore('books').put({id,name:i===6?'Public'.repeat(30):'同名',author:(i===2?'其他':'可见')+id,kind:i<2?'online':'txt',...(i<2?{sourceUrl:'https://old.test',url:'https://old.test/'+id}:{}),chapters:[{title:'正文',content:id}],chapter:0,offset:0.4,added:1,lastRead:0,finished:false,canUpdate:true,note:id,bookmarks:[],order:i,groups:[i<12?'public-group-a':'public-group-b']},id);
    }
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
  });
  const button=name=>page.getByRole('button',{name,exact:true});
  const open=async()=>{
    await page.reload();
    await page.getByRole('tab',{name:'全部书籍',exact:true}).click();
    await button('更多选项').click();await button('书架管理').click();await page.locator('.library-manage-row').nth(23).waitFor();
  };
  await open();
  const rows=page.locator('.library-manage-row'),search=page.getByLabel('搜索书架'),interval=button('选中所选区间');
  const checked=()=>rows.evaluateAll(items=>items.flatMap((node,i)=>node.querySelector('input').checked?[i]:[]));
  await rows.nth(2).locator('.library-check').click();await search.fill('可见');assert.equal(await interval.isDisabled(),true);
  await rows.nth(4).locator('.library-check').click();await rows.nth(1).locator('.library-check').click();await interval.focus();await page.keyboard.press('Enter');
  assert.deepEqual(await checked(),[1,2,3,4]);
  const change=button('批量换源'),picker=page.locator('.library-source-picker');
  const saveCover=button('保存网络封面到本地'),coverDialog=page.getByRole('dialog',{name:'保存网络封面到本地',exact:true});
  const restoreCover=button('恢复网络封面'),restoreDialog=page.getByRole('dialog',{name:'恢复网络封面',exact:true});
  const filter=picker.getByLabel('筛选目标书源'),delay=picker.getByLabel('换源间隔（秒）'),choice=picker.locator('.library-source-row');
  for(const [width,height,top,side,bottom] of layouts){
    await page.setViewportSize({width,height});
    const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
    await rows.last().locator('.library-check').click();await rows.last().locator('.library-check').click();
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
    await change.focus();await page.keyboard.press('Enter');await picker.waitFor();
    assert.equal(await choice.count(),1);assert.match(await picker.innerText(),/已选 4 本/);
    await filter.fill('无匹配');assert.equal(await choice.count(),0);await filter.fill('测试分组');
    await delay.fill('10000');assert.ok(await choice.isDisabled());await delay.fill('3');
    for(const field of [filter,delay,choice]){
      await field.scrollIntoViewIfNeeded();
      const box=await field.boundingBox();
      assert.ok(box&&box.width>=44&&box.height>=44&&box.x>=side&&box.x+box.width<=width-side+1&&box.y>=top-1&&box.y+box.height<=height-bottom+1,JSON.stringify({width,sourceField:box}));
    }
    assert.ok(await picker.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'source overflow '+width);
    await filter.focus();await page.keyboard.press('Escape');await picker.waitFor({state:'detached'});
    assert.ok(await change.evaluate(el=>el===document.activeElement));
    assert.deepEqual(await checked(),[1,2,3,4]);
    await saveCover.scrollIntoViewIfNeeded();
    const saveBox=await saveCover.boundingBox();
    assert.ok(saveBox&&saveBox.width>=44&&saveBox.height>=44&&saveBox.x>=side&&saveBox.x+saveBox.width<=width-side+1&&saveBox.y>=top-1&&saveBox.y+saveBox.height<=height-bottom+1,JSON.stringify({width,saveBox}));
    await saveCover.click();await coverDialog.getByRole('button',{name:'完成'}).waitFor();
    assert.match(await coverDialog.innerText(),/保存 0 本，跳过 4 本，失败 0 本/);
    for(const field of [coverDialog.getByRole('button',{name:'完成'}),coverDialog.getByRole('button',{name:'关闭'})]){
      const box=await field.boundingBox();
      assert.ok(box&&box.width>=44&&box.height>=44&&box.x>=side&&box.x+box.width<=width-side+1&&box.y>=top-1&&box.y+box.height<=height-bottom+1,JSON.stringify({width,cover:box}));
    }
    await page.keyboard.press('Escape');await coverDialog.waitFor({state:'detached'});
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
  await button('关闭').click();
  const groupA='Public Group Name That Is Deliberately Long 0123456789';
  await page.getByRole('tab',{name:groupA,exact:true}).click();
  await button('更多选项').click();await button('书架管理').click();
  const groupFilter=page.getByLabel('分组筛选');
  assert.equal(await groupFilter.inputValue(),'public-group-a');assert.equal(await rows.count(),12);
  await groupFilter.selectOption('未读');assert.equal(await rows.count(),20);
  await groupFilter.selectOption('legado-group--2');assert.equal(await rows.count(),22);
  await groupFilter.selectOption('public-hidden-empty');assert.equal(await rows.count(),0);
  await groupFilter.selectOption('public-group-a');assert.equal(await rows.count(),12);
  await rows.nth(2).locator('.library-check').click();await search.fill('可见');
  assert.equal(await rows.count(),11);
  await rows.nth(0).locator('.library-check').click();await rows.nth(1).locator('.library-check').click();
  const target=page.getByLabel('书籍分组');
  assert.deepEqual(await target.locator('option').evaluateAll(options=>options.map(option=>option.value)),['','public-group-a','public-group-b','public-hidden-empty']);
  await button('删除').click();assert.match(await page.getByRole('dialog',{name:'删除所选书籍'}).innerText(),/2 本书/);
  await button('取消').click();
  await groupFilter.selectOption('legado-group--2');
  assert.equal(await rows.count(),21);assert.deepEqual(await checked(),[]);
  await groupFilter.selectOption('public-group-a');assert.deepEqual(await checked(),[0,1]);
  await target.selectOption('public-group-b');
  const titleSwitch=page.getByRole('switch',{name:'点击书名打开详情'});
  const manage=button('分组管理'),manager=page.getByRole('dialog',{name:'分组管理',exact:true});
  const editGroup=name=>manager.getByRole('button',{name:'编辑分组 '+name,exact:true});
  const groupName=manager.getByLabel('分组名称',{exact:true});
  const details=page.getByRole('dialog',{name:'书籍详情'});
  const copy=rows.filter({hasText:'可见09'}),title=copy.locator('.library-title');
  assert.equal(await titleSwitch.getAttribute('aria-checked'),'true');
  for(const [width,height,top,side,bottom] of layouts){
    await page.setViewportSize({width,height});
    const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
    for(const field of [groupFilter,manage,target,titleSwitch,copy.locator('.library-check'),copy.locator('.library-summary'),title]){
      await field.scrollIntoViewIfNeeded();
      const rect=await field.boundingBox();
      assert.ok(rect&&rect.width>=44&&rect.height>=44&&rect.x>=side&&rect.x+rect.width<=width-side+1&&rect.y>=top-1&&rect.y+rect.height<=height-bottom+1,JSON.stringify({width,rect}));
    }
    const metrics=await page.locator('.activity-page>.modal-body').evaluate(el=>({
      visible:el.clientWidth,content:el.scrollWidth,
      overflow:[...el.querySelectorAll('*')].filter(node=>node.scrollWidth>node.clientWidth+1&&node.clientWidth).map(node=>[node.tagName,node.className,node.clientWidth,node.scrollWidth]).slice(0,8)
    }));
    assert.ok(metrics.content<=metrics.visible+1,'group overflow '+width+' '+JSON.stringify(metrics));
    await manage.focus();await page.keyboard.press('Enter');await manager.waitFor();
    await editGroup(groupA).click();assert.equal(await groupName.inputValue(),groupA);
    assert.ok(await manager.locator('.modal-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'editor overflow '+width);
    for(const field of [groupName,manager.getByLabel('分组书籍排序'),manager.getByRole('button',{name:'保存',exact:true}),editGroup(groupA)]){
      await field.scrollIntoViewIfNeeded();
      const rect=await field.boundingBox();
      assert.ok(rect&&rect.width>=44&&rect.height>=44&&rect.x>=side&&rect.x+rect.width<=width-side+1&&rect.y>=top-1&&rect.y+rect.height<=height-bottom+1,JSON.stringify({width,editor:rect}));
    }
    await groupName.fill('取消改名');await page.keyboard.press('Escape');await manager.waitFor({state:'detached'});
    assert.ok(await manage.evaluate(el=>el===document.activeElement));
    assert.equal(await groupFilter.locator('option:checked').textContent(),groupA);
    assert.equal(await search.inputValue(),'可见');assert.equal(await target.inputValue(),'public-group-b');
    assert.deepEqual(await checked(),[0,1]);
    await title.click();
    await details.waitFor();
    assert.equal(await details.locator('.detail-metadata p').first().textContent(),'可见09');
    await details.getByRole('button',{name:'关闭',exact:true}).click();
    await details.waitFor({state:'detached'});
    assert.equal(await groupFilter.inputValue(),'public-group-a');
    assert.equal(await search.inputValue(),'可见');
    assert.equal(await target.inputValue(),'public-group-b');
    assert.deepEqual(await checked(),[0,1]);
    await style.evaluate(el=>el.remove());
  }
  await title.focus();await page.keyboard.press('Enter');await details.waitFor();
  await page.keyboard.press('Escape');await details.waitFor({state:'detached'});
  assert.ok(await title.evaluate(el=>el===document.activeElement));
  assert.deepEqual(await checked(),[0,1]);
  await button('添加到分组').click();
  const memberships=async()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const rows=await new Promise(resolve=>{const q=db.transaction('books').objectStore('books').getAll();q.onsuccess=()=>resolve(q.result);});db.close();return Object.fromEntries(rows.map(book=>[book.id,book.groups]));});
  const waitFor=async(predicate)=>{const deadline=Date.now()+5000;while(Date.now()<deadline){if(await predicate())return;await page.waitForTimeout(25);}assert.ok(await predicate(),'timed out waiting for book persistence');};
  await waitFor(async()=>{const rows=await memberships();return ['00','01'].every(id=>rows[id].includes('public-group-b'));});
  await target.selectOption('public-group-a');await button('移除分组').click();
  await waitFor(async()=>{const rows=await memberships();return ['00','01'].every(id=>!rows[id].includes('public-group-a'));});
  await button('关闭').click();
  await page.getByRole('tab',{name:'Management Group Beta',exact:true}).click();
  await button('更多选项').click();await button('书架管理').click();
  assert.equal(await groupFilter.inputValue(),'public-group-b');
  assert.equal(await rows.count(),14);assert.deepEqual(await checked(),[]);
  await search.fill('可见');
  await rows.filter({hasText:'可见00'}).locator('.library-check').click();await rows.filter({hasText:'可见01'}).locator('.library-check').click();
  await target.selectOption('public-group-b');await button('移除分组').click();
  await waitFor(async()=>{const rows=await memberships();return ['00','01'].every(id=>!rows[id].includes('public-group-b'));});
  await open();
  const finalGroups=await memberships();
  for(let i=0;i<24;i++)assert.deepEqual(finalGroups[String(i).padStart(2,'0')],i<2?[]:[i<12?'public-group-a':'public-group-b']);
  const changeTitleMode=async enabled=>{
    await titleSwitch.click();
    assert.equal(await titleSwitch.getAttribute('aria-checked'),String(enabled));
    await waitFor(async()=>await page.evaluate(async()=>{
      const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
      try{
        const prefs=await new Promise((resolve,reject)=>{const q=db.transaction('settings').objectStore('settings').get('reader');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
        return prefs.shelfTitleOpensDetails;
      }finally{db.close();}
    })===enabled);
    await open();
    assert.equal(await titleSwitch.getAttribute('aria-checked'),String(enabled));
  };
  await changeTitleMode(false);
  await title.click();assert.deepEqual(await checked(),[9]);assert.equal(await details.count(),0);
  await copy.locator('.library-summary').click();assert.deepEqual(await checked(),[]);
  await changeTitleMode(true);
  await title.click();await details.waitFor();assert.equal(await details.locator('.detail-metadata p').first().textContent(),'可见09');
  assert.deepEqual(await checked(),[]);
  await details.getByRole('button',{name:'关闭',exact:true}).click();
  await groupFilter.selectOption('public-group-a');await search.fill('可见09');
  await copy.locator('.library-check').click();await target.selectOption('public-group-b');
  await manage.click();await editGroup(groupA).click();await groupName.fill('改名后的分组');
  await manager.getByRole('button',{name:'保存',exact:true}).click();await editGroup('改名后的分组').waitFor();
  await groupName.fill('新建目标组');await manager.getByRole('button',{name:'新建',exact:true}).click();await editGroup('新建目标组').waitFor();
  await manager.getByRole('button',{name:'关闭',exact:true}).click();
  assert.equal(await groupFilter.locator('option:checked').textContent(),'改名后的分组');
  assert.equal(await search.inputValue(),'可见09');assert.deepEqual(await checked(),[0]);assert.equal(await target.inputValue(),'public-group-b');
  await target.selectOption({label:'新建目标组'});const created=await target.inputValue();
  await button('添加到分组').click();await waitFor(async()=>(await memberships())['09'].includes(created));
  await manage.click();
  const removed=editGroup('改名后的分组');
  await manager.locator('.book-group-row').filter({hasText:'改名后的分组'}).getByRole('button',{name:'删除',exact:true}).click();
  await removed.waitFor({state:'detached'});await page.keyboard.press('Escape');await manager.waitFor({state:'detached'});
  assert.equal(await groupFilter.locator('option:checked').textContent(),'分组已移除');assert.equal(await rows.count(),0);
  assert.equal(await page.locator('.library-batch').count(),0);
  await open();await groupFilter.selectOption(created);assert.equal(await rows.count(),1);
  assert.equal(await copy.count(),1);assert.deepEqual(await checked(),[]);
  const afterGroups=await memberships();
  for(const [id,ids] of Object.entries(finalGroups))assert.deepEqual(afterGroups[id],id==='09'?[created]:ids.filter(g=>g!=='public-group-a'));
  await groupFilter.selectOption('全部');await search.fill('可见00');await button('全选').click();
  await search.fill('可见01');await button('全选').click();await change.click();
  assert.equal(await delay.inputValue(),'3');assert.match(await picker.innerText(),/已选 1 本/);
  await choice.click();await button('返回书架管理').waitFor({timeout:15000});
  assert.match(await picker.innerText(),/成功 1 本，跳过 0 本，失败 0 本/);
  await button('返回书架管理').click();await search.fill('');assert.equal((await checked()).length,2);
  await open();
  const persisted=await page.evaluate(async()=>{
    const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
    const books=await new Promise(resolve=>{const q=db.transaction('books').objectStore('books').getAll();q.onsuccess=()=>resolve(q.result);});
    db.close();return books.slice(0,2).map(b=>[b.id,b.url,b.chapter,b.offset,b.chapters[b.chapter].content||null]);
  });
  assert.deepEqual(persisted,[['00','https://old.test/00',0,.4,'00'],['01','https://source.test/new',1,.4,null]]);
  coverHits=0;await page.evaluate(async()=>{
    const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
    const tx=db.transaction('books','readwrite'),store=tx.objectStore('books'),q=store.get('00');
    q.onsuccess=()=>store.put({...q.result,cover:location.origin+'/fixture-cover.png'},'00');
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
  });
  await open();await search.fill('可见00');await button('全选').click();
  await saveCover.focus();await page.keyboard.press('Enter');await coverDialog.locator('.library-cover-summary').waitFor();
  assert.match(await coverDialog.innerText(),/保存 1 本，跳过 0 本，失败 0 本/);
  await button('完成').click();await coverDialog.waitFor({state:'detached'});
  assert.ok(await saveCover.evaluate(el=>el===document.activeElement));
  const hits=coverHits;assert.ok(hits>0);coverOffline=true;
  await open();
  await rows.filter({hasText:'可见00'}).locator('.library-title').click();await details.waitFor();
  for(const image of [page.locator('[data-book-id="00"] .cover img'),details.locator('.detail-hero .cover img')]){
    assert.equal(await image.getAttribute('src'),'data:image/png;base64,'+png.toString('base64'));
    await image.evaluate(img=>img.decode());
  }
  assert.equal(coverHits,hits);
  await details.getByRole('button',{name:'关闭',exact:true}).click();
  await search.fill('可见00');await button('全选').click();
  async function checkBatchLayouts(triggerButton,dialog,expected,confirm='确认恢复'){
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await triggerButton.scrollIntoViewIfNeeded();
      const trigger=await triggerButton.boundingBox();
      assert.ok(trigger&&trigger.width>=44&&trigger.height>=44&&trigger.x>=side&&trigger.x+trigger.width<=width-side+1&&trigger.y>=top-1&&trigger.y+trigger.height<=height-bottom+1,JSON.stringify({width,trigger}));
      await triggerButton.focus();await page.keyboard.press('Enter');await dialog.waitFor();
      assert.match(await dialog.innerText(),expected);
      assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'batch dialog overflow '+width);
      for(const name of ['关闭','取消',confirm]){
        const box=await dialog.getByRole('button',{name,exact:true}).boundingBox();
        assert.ok(box&&box.width>=44&&box.height>=44&&box.x>=side&&box.x+box.width<=width-side+1&&box.y>=top-1&&box.y+box.height<=height-bottom+1,JSON.stringify({width,name,box}));
      }
      await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
      assert.ok(await triggerButton.evaluate(el=>el===document.activeElement));
      assert.deepEqual(await checked(),[0]);await style.evaluate(el=>el.remove());
    }
  }
  await checkBatchLayouts(restoreCover,restoreDialog,/所选 1 本书中，有 1 本保存了本地副本/);
  assert.equal(coverHits,hits);coverOffline=false;
  await restoreCover.click();await button('确认恢复').click();
  await restoreDialog.locator('.library-cover-summary').waitFor();
  assert.match(await restoreDialog.innerText(),/恢复 1 本，跳过 0 本，失败 0 本/);
  await button('完成').click();
  const shelfImage=page.locator('[data-book-id="00"] .cover img');
  await shelfImage.evaluate(img=>img.decode());assert.ok(coverHits>hits);
  assert.equal(await shelfImage.getAttribute('src'),origin+'/fixture-cover.png');
  await open();await rows.filter({hasText:'可见00'}).locator('.library-title').click();await details.waitFor();
  for(const image of [shelfImage,details.locator('.detail-hero .cover img')]){
    await image.evaluate(img=>img.decode());assert.equal(await image.getAttribute('src'),origin+'/fixture-cover.png');
  }
  const custom=origin+'/fixture-cover.png?custom';
  await details.getByRole('button',{name:'编辑书籍信息',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'编辑书籍信息',exact:true});
  await editor.getByLabel('封面地址').fill(custom);
  await editor.getByRole('button',{name:'确定',exact:true}).click();
  await editor.waitFor({state:'detached'});
  assert.equal(await details.locator('.detail-hero .cover img').getAttribute('src'),custom);
  await details.getByRole('button',{name:'关闭',exact:true}).click();
  await search.fill('可见00');await button('全选').click();
  await saveCover.click();await coverDialog.locator('.library-cover-summary').waitFor();
  assert.match(await coverDialog.innerText(),/保存 1 本，跳过 0 本，失败 0 本/);
  await button('完成').click();
  const sourceButton=button('恢复书源封面'),sourceDialog=page.getByRole('dialog',{name:'恢复书源封面',exact:true});
  const beforeRestore=coverHits;coverOffline=true;
  await open();await search.fill('可见00');await button('全选').click();
  await checkBatchLayouts(sourceButton,sourceDialog,/所选 1 本书中，有 1 本使用了自定义封面或本地副本/);
  assert.equal(coverHits,beforeRestore);assert.match(await shelfImage.getAttribute('src'),/^data:image/);
  coverOffline=false;
  await sourceButton.click();await sourceDialog.getByRole('button',{name:'确认恢复'}).click();
  await sourceDialog.locator('.library-cover-summary').waitFor();
  assert.match(await sourceDialog.innerText(),/恢复 1 本，跳过 0 本，失败 0 本/);
  await button('完成').click();
  assert.equal(await shelfImage.getAttribute('src'),origin+'/fixture-cover.png');
  await sourceButton.click();
  assert.match(await sourceDialog.innerText(),/都没有自定义封面或本地副本/);
  await button('完成').click();
  await open();await rows.filter({hasText:'可见00'}).locator('.library-title').click();await details.waitFor();
  for(const image of [shelfImage,details.locator('.detail-hero .cover img')]){
    await image.evaluate(img=>img.decode());assert.equal(await image.getAttribute('src'),origin+'/fixture-cover.png');
  }
  await page.evaluate(async()=>{
    const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
    const tx=db.transaction(['books','sources'],'readwrite'),books=tx.objectStore('books'),sourceUrl=location.origin+'/catalog';
    tx.objectStore('sources').put({bookSourceUrl:sourceUrl,bookSourceName:'公开目录',enabled:true,
      ruleBookInfo:{name:'h1@text',author:'p@text',intro:'section@text',tocUrl:'a@href'},
      ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'},ruleContent:{content:'p@text'}},sourceUrl);
    for(const id of ['00','01']){
      const q=books.get(id);
      q.onsuccess=()=>books.put({...q.result,sourceUrl,url:sourceUrl+'/info/'+id,chapter:0,offset:.4,
        chapters:[{title:'甲',url:sourceUrl+'/chapter/a',content:'缓存正文'},{title:'乙',url:sourceUrl+'/chapter/b'}],
        bookmarks:[{title:'书签',chapter:1,offset:.6,created:1}]},id);
    }
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
  });
  const catalog=button('更新详情和目录'),dialog=page.getByRole('dialog',{name:'更新详情和目录',exact:true});
  const startUpdate=async()=>{await catalog.click();await button('确认更新').click();};
  const catalogBooks=()=>page.evaluate(async()=>{
    const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
    const books=await new Promise(resolve=>{const q=db.transaction('books').objectStore('books').getAll();q.onsuccess=()=>resolve(q.result);});
    db.close();return books.slice(0,2);
  });
  await open();const before=await catalogBooks();
  await search.fill('可见01');await button('全选').click();await search.fill('可见00');await button('全选').click();
  await checkBatchLayouts(catalog,dialog,/已选 1 本，将更新其中 1 本/,'确认更新');
  assert.deepEqual(requests,[]);
  await search.fill('');await startUpdate();
  await waitFor(()=>requests.includes('/catalog/toc/00'));
  await button('停止').click();await button('完成').waitFor();
  assert.match(await dialog.innerText(),/已停止。更新 0 本，跳过 0 本，失败 0 本，未处理 2 本/);
  await waitFor(()=>aborted.includes('/catalog/toc/00'));
  assert.deepEqual(requests,['/catalog/info/00','/catalog/toc/00']);
  assert.deepEqual(await catalogBooks(),before);await button('完成').click();
  catalogMode='fail-first';requests.length=0;
  await startUpdate();await button('完成').waitFor({timeout:15000});
  assert.match(await dialog.innerText(),/更新 1 本，跳过 0 本，失败 1 本/);
  assert.match(await dialog.innerText(),/可见00/);
  assert.deepEqual(requests,['/catalog/info/00','/catalog/toc/00','/catalog/info/01','/catalog/toc/01']);
  assert.deepEqual((await catalogBooks())[0],before[0]);await button('完成').click();
  catalogMode='normal';requests.length=0;
  await search.fill('可见00');await startUpdate();await button('完成').waitFor({timeout:15000});
  assert.match(await dialog.innerText(),/更新 1 本，跳过 0 本，失败 0 本/);
  await button('完成').click();assert.equal(await search.inputValue(),'可见00');
  await search.fill('');assert.deepEqual(await checked(),[0,1]);
  await open();assert.deepEqual(requests,['/catalog/info/00','/catalog/toc/00']);
  for(const book of await catalogBooks()){
    assert.deepEqual([book.name,book.author,book.intro,book.chapter,book.offset,book.bookmarks[0].chapter],['同名','可见'+book.id,'新简介',1,.4,0]);
    assert.deepEqual(book.chapters.map(ch=>ch.content||null),[null,'缓存正文',null]);
  }
  assert.deepEqual(errors,[]);console.log(JSON.stringify({engine,shelfRecent:true,shelfTagColors:true,shelfTagContent:true,catalogUpdate:true,catalogStop:true,catalogRetry:true,noChapterRequests:true,sourceCoverRestore:true,layouts:layouts.length,keyboard:true,filtered:true,reload:true,groupFilter:true,groupBatch:true,titleDetails:true,titlePreference:true,groupManager:true,sourceChange:true,coverPersistence:true,offlineCover:true,networkCoverRestore:true}));
 }finally{await browser.close();}
}
server.listen(0,'127.0.0.1',()=>check().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();}));
