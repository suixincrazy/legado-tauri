const assert=require('node:assert/strict');

module.exports=async function checkShelfWaitCount(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  const errors=[],requests=[],pending=[];
  page.on('pageerror',e=>errors.push(e.message));
  const panel=page.locator('.bookshelf-config'),toggle=panel.getByLabel('显示等待更新数量');
  const limit=panel.getByRole('slider',{name:'书架更新数量限制'});
  const checkLimit=async n=>{
    const label=n?n+' 本':'无限制';
    assert.equal(await limit.inputValue(),String(n));
    assert.equal(await limit.getAttribute('aria-valuetext'),label);
    assert.equal(await limit.locator('..').locator('span').last().textContent(),label);
  };
  const button=name=>page.getByRole('button',{name,exact:true});
  const menu=async name=>{await button('更多选项').tap();await button(name).tap();};
  const close=async()=>{await panel.locator('footer button').tap();await panel.waitFor({state:'detached'});};
  const filter=page.getByLabel('筛选书架'),count=page.locator('.toolbar .shelf-update-count');
  const folder=page.locator('[data-shelf-group=wait]'),root=page.locator('.shelf-folder-title');
  const label='用于检查小屏布局的长分组名称'.repeat(3);
  const unread=id=>page.locator('.bookshelf [data-book-id="'+id+'"] .shelf-unread');
  const newChapter=async id=>{
    assert.equal(await unread(id).getAttribute('aria-label'),'有新章节，未读 1 章');
    assert.equal(await unread(id).textContent(),'1');
    assert.equal(await unread(id).locator('svg').count(),1);
  };
  const pull=()=>page.locator('main.main-content').evaluate(main=>{
    main.scrollTop=0;
    for(const [type,dy] of [['touchstart',0],['touchmove',80],['touchend',154]]){
      const point={clientX:110,clientY:132+dy,identifier:7};
      main.dispatchEvent(Object.assign(new Event(type,{bubbles:true,cancelable:true}),{
        touches:type==='touchend'?[]:[point],changedTouches:[point]}));
    }
  });
  const finish=async(id,success)=>{
    const end=Date.now()+8000;
    while(!pending.length&&Date.now()<end)await new Promise(resolve=>setTimeout(resolve,20));
    const route=pending.shift();assert.ok(route,'Missing request for '+id);
    assert.equal(new URL(route.request().url()).pathname,'/public-shelf/'+id);
    await route.fulfill({contentType:'text/html; charset=utf-8',body:success?
      '<a href="/public-shelf/old">旧章</a><a href="/public-shelf/new">新章</a>':'<p>暂无目录</p>'});
  };
  const expectCount=async n=>{
    await page.locator('.toolbar [role=status][aria-label="目录更新还剩 '+n+' 本"]').waitFor();
    assert.equal(await count.textContent(),'('+n+')');
  };
  const settled=async total=>{
    await page.locator('.busy').waitFor({state:'detached'});
    await page.locator('.toast').filter({hasText:'已更新 '+total+' 本'}).waitFor();
    assert.equal(await count.count(),0);
  };
  try{
    await page.goto(origin);await button('搜索书籍').waitFor();page.setDefaultTimeout(8500);
    await page.evaluate(async label=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['books','settings','sources'],'readwrite'),prefs=tx.objectStore('settings');
      prefs.put({startPage:'books',welcomeShowTime:0,shelfSort:'name',shelfGroupStyle:'folder',showBottomNavigation:false,
        shelfShowGroupBookCount:true,showShelfStatus:true,layout:'list'},'reader');
      prefs.put([{id:'wait',name:label,order:0,show:true,enableRefresh:true}],'bookGroups');
      const sourceUrl=location.origin+'/public-shelf';
      tx.objectStore('sources').put({bookSourceName:'公开目录',bookSourceUrl:sourceUrl,enabled:true,
        ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'}},sourceUrl);
      for(const id of ['A','B','C','D']){
        tx.objectStore('books').put({id,name:'样书'+id,author:'作者',kind:'online',groups:['wait'],canUpdate:id!=='C',
          sourceUrl:id==='D'?sourceUrl+'-missing':sourceUrl,url:sourceUrl+'/'+id,chapter:0,offset:.25,lastRead:0,
          added:1,bookmarks:[],note:'',finished:false,chapters:[{title:'旧章',url:sourceUrl+'/old',content:'正文'}]},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    },label);
    await page.route('**/public-shelf/**',route=>{
      requests.push(new URL(route.request().url()).pathname);pending.push(route);
    });
    await page.reload();await folder.waitFor();
    await filter.fill('样书A');await menu('更新目录');await page.locator('.busy').waitFor();
    assert.equal(await count.count(),0);
    await finish('A',true);await settled(1);await newChapter('A');await filter.fill('');
    await menu('书架布局');assert.equal(await toggle.isChecked(),false);await checkLimit(0);
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      const row=toggle.locator('..');
      await row.evaluate(el=>el.scrollIntoView({block:'center'}));
      const r=await row.boundingBox();
      assert.ok(r.width>=44&&r.height>=44&&r.x>=side-1&&r.x+r.width<=width-side+1&&
        r.y>=top-1&&r.y+r.height<=height-bottom+1,JSON.stringify({width,height,r}));
      await row.tap();assert.ok(await toggle.isChecked());
      await toggle.press('Space');assert.equal(await toggle.isChecked(),false);
      await limit.evaluate(el=>el.scrollIntoView({block:'center'}));
      const box=await limit.boundingBox();
      assert.ok(box.width>=44&&box.height>=44&&box.x>=side-1&&box.x+box.width<=width-side+1&&
        box.y>=top-1&&box.y+box.height<=height-bottom+1,JSON.stringify({width,height,box}));
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await limit.tap();assert.ok(Number(await limit.inputValue())>0);
      await limit.press('End');await checkLimit(100);
      await limit.press('ArrowLeft');await checkLimit(99);
      await limit.press('Home');await checkLimit(0);
      await style.evaluate(el=>el.remove());
    }
    await toggle.check();await close();await page.reload();await folder.waitFor();
    assert.equal(await folder.locator('.shelf-folder-count').textContent(),'4 本书');
    await folder.tap();await button('返回书架文件夹').waitFor();
    await menu('更新目录');await expectCount(2);
    await button('更多选项').tap();assert.ok(await button('更新目录').isDisabled());
    await button('关闭菜单').click({position:{x:4,y:120}});
    const fit=async selector=>{
      for(const [width,height,top,side,bottom] of layouts){
        await page.setViewportSize({width,height});
        const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
        const [left,badge,actions]=await Promise.all([page.locator(selector),count,page.locator('.toolbar-actions')].map(el=>el.boundingBox()));
        assert.ok(left.width>=44&&left.height>=44&&left.x>=side-1&&left.x+left.width<=badge.x+1&&
          badge.y>=top-1&&badge.x+badge.width<=actions.x+1&&actions.x+actions.width<=width-side+1,
          JSON.stringify({width,height,selector,left,badge,actions}));
        await style.evaluate(el=>el.remove());
      }
    };
    await fit('.toolbar .shelf-folder-back');
    assert.equal(await page.locator('.shelf-folder-back span').textContent(),label);
    await finish('A',false);await expectCount(1);
    await finish('B',true);await settled(1);
    await newChapter('A');await newChapter('B');
    await button('返回书架文件夹').tap();await folder.waitFor();
    await filter.fill('样书B');await pull();await expectCount(1);
    assert.equal(await root.textContent(),'书架(1)');
    await finish('B',true);await settled(1);
    await menu('书架布局');await panel.getByLabel('分组样式').selectOption('tabs');await close();
    await page.locator('.shelf-tabs').waitFor();
    await filter.fill('样书A');await pull();await expectCount(1);await fit('.toolbar .shelf-tabs');
    await finish('A',false);await settled(0);
    await filter.fill('样书C');await menu('更新目录');
    await page.locator('.toast').filter({hasText:/^已更新 0 本$/}).waitFor();
    assert.equal(await count.count(),0);
    assert.deepEqual(requests,['A','A','B','B','A'].map(id=>'/public-shelf/'+id));
    requests.length=0;
    await menu('书架布局');
    await panel.getByLabel('排序方向').selectOption('desc');
    for(let i=0;i<3;i++)await limit.press('ArrowRight');
    await checkLimit(3);await close();await page.reload();await filter.waitFor();
    await menu('书架布局');await checkLimit(3);await close();
    const ids=()=>page.locator('.bookshelf .book').evaluateAll(books=>books.map(book=>book.dataset.bookId));
    assert.deepEqual(await ids(),['D','C','B','A']);
    await menu('更新目录');await expectCount(1);await finish('B',true);await settled(1);
    await pull();await expectCount(1);await finish('B',false);await settled(0);
    await filter.fill('样书A');await pull();await expectCount(1);await finish('A',true);await settled(1);
    await filter.fill('');await menu('书架布局');await limit.press('ArrowLeft');await checkLimit(2);await close();
    await menu('更新目录');await settled(0);
    await menu('书架布局');await limit.press('Home');await checkLimit(0);await close();
    await pull();await expectCount(2);await finish('B',true);await expectCount(1);await finish('A',true);await settled(2);
    assert.deepEqual(requests,['B','B','A','B','A'].map(id=>'/public-shelf/'+id));
    await newChapter('A');await newChapter('B');
    await button('阅读 样书A').tap();
    await page.locator('.reader .chapter-body p').filter({hasText:'正文'}).waitFor();
    await page.evaluate(()=>window.dispatchEvent(new Event('legado-back',{cancelable:true})));
    await page.locator('.reader').waitFor({state:'detached'});
    await page.reload();await newChapter('B');
    assert.equal(await unread('A').textContent(),'1');assert.equal(await unread('A').locator('svg').count(),0);
    assert.deepEqual(errors,[]);
    console.log('Shelf update limit:',layouts.length,'layouts, touch, keyboard, sort, filter, menu, pull, no backfill, reload and reset passed');
    console.log('Shelf pending updates:',layouts.length,'layouts, touch, keyboard, long group, menu, pull, filter, disabled, failures and reload passed');
  }finally{await page.close();}
};
