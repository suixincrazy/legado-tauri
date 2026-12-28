const assert=require('node:assert/strict');

module.exports=async function checkShelfFastScroll(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const button=name=>page.getByRole('button',{name,exact:true});
  const main=page.locator('main.main-content'),rail=page.getByRole('scrollbar',{name:'书架快速滚动条'});
  const panel=page.locator('.bookshelf-config'),toggle=panel.getByRole('checkbox',{name:'显示快速滚动条'});
  const open=async()=>{await button('更多选项').click();await button('书架布局').click();await panel.waitFor();};
  const confirm=async()=>{await panel.locator('footer button').click();await panel.waitFor({state:'detached'});};
  const waitPercent=async n=>page.waitForFunction(n=>document.querySelector('[role=scrollbar][aria-label="书架快速滚动条"]')?.getAttribute('aria-valuenow')===String(n),n);
  try{
    await page.goto(origin);await button('搜索书籍').waitFor();page.setDefaultTimeout(8000);
    await page.evaluate(async()=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['books','settings'],'readwrite'),settings=tx.objectStore('settings');
      settings.put({welcomeShowTime:0,startPage:'books',layout:'list',shelfSort:'manual',shelfSortDirection:'asc',
        shelfShowRecentReading:true,showShelfStatus:true,shelfFolderCoverCount:10},'reader');
      settings.put([{id:'g',name:'测试分组',show:true,enableRefresh:true,order:0}],'bookGroups');
      for(let i=0;i<48;i++){
        const id='scroll-'+i;
        tx.objectStore('books').put({id,name:'样书 '+i,author:'作者',kind:'txt',groups:i<40?['g']:[],order:i,added:i+1,
          lastRead:48-i,chapter:0,offset:.2,finished:false,bookmarks:[],note:'',chapters:[{title:'正文',content:'样本'}]},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    });
    await page.reload();await page.locator('[data-book-id="scroll-47"]').waitFor();
    assert.equal(await rail.count(),0);
    await open();assert.equal(await toggle.isChecked(),false);await toggle.check();await confirm();
    await rail.waitFor();await page.reload();await rail.waitFor();
    const first=page.locator('.book').first(),handle=rail.locator('span');
    const search=page.getByLabel('筛选书架');
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await rail.focus();await page.keyboard.press('Home');await waitPercent(0);
      const box=await rail.boundingBox(),view=await main.boundingBox(),thumb=await handle.boundingBox();
      const reorder=await first.locator('.shelf-reorder').boundingBox();
      assert.ok(box&&view&&thumb&&box.width>=44&&box.height>=44&&box.x+box.width<=width-side+1&&
        box.y>=top&&box.y+box.height<=height-bottom+1&&Math.abs(box.y-view.y-8)<1&&
        Math.abs(view.height-box.height-16)<1&&reorder.x+reorder.width<=box.x+1,JSON.stringify({width,box,view,reorder}));
      assert.deepEqual([thumb.width,thumb.height],[8,40]);
      assert.ok(Math.abs(thumb.y-box.y)<1);
      await page.keyboard.press('ArrowDown');assert.ok(await main.evaluate(x=>x.scrollTop===44));
      await page.keyboard.press('PageDown');assert.ok(await main.evaluate(x=>x.scrollTop> x.clientHeight));
      await page.keyboard.press('End');await waitPercent(100);
      assert.ok(await main.evaluate(x=>Math.abs(x.scrollTop+x.clientHeight-x.scrollHeight)<2));
      const end=await handle.boundingBox();
      assert.ok(Math.abs(end.y+end.height-box.y-box.height)<1);
      const x=box.x+box.width-12;
      await page.mouse.move(x,end.y+20);await page.mouse.down();
      try{
        await page.mouse.move(x-65,box.y+box.height/2,{steps:4});
        await page.waitForFunction(()=>Math.abs(Number(document.querySelector('[role=scrollbar]').getAttribute('aria-valuenow'))-50)<=1);
        await page.mouse.move(x,box.y+1);
      }finally{await page.mouse.up();}
      await waitPercent(0);
      await main.evaluate(n=>{n.scrollTop=250;});
      await page.waitForFunction(()=>document.querySelector('[role=scrollbar]')?.dataset.active==='true');
      await page.touchscreen.tap(x,box.y+box.height-3);await waitPercent(100);
      assert.equal(await page.locator('.book-detail-page,.reader').count(),0);
      assert.ok(await main.evaluate(n=>n.scrollWidth<=n.clientWidth+1),'horizontal overflow '+width);
      assert.equal(await first.getAttribute('data-book-id'),'scroll-0');
      await style.evaluate(el=>el.remove());
    }
    const rect=await rail.boundingBox();
    await rail.focus();await page.keyboard.press('Home');await waitPercent(0);
    await page.mouse.move(rect.x+32,rect.y+20);
    await rail.evaluate(n=>n.addEventListener('pointerdown',event=>{
      n.dataset.dragId=String(event.pointerId);
    },{once:true}));
    await page.mouse.down();
    try{
      await page.mouse.move(rect.x+32,rect.y+rect.height/2);
      const dropped=await rail.evaluate(n=>{
        const pointerId=Number(n.dataset.dragId);
        n.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId}));
        return document.querySelector('main').scrollTop;
      });
      assert.ok(dropped>0);
      await page.mouse.move(rect.x+32,rect.y+rect.height-1);
      assert.equal(await main.evaluate(n=>n.scrollTop),dropped);
    }finally{await page.mouse.up();}
    await search.fill('样书 47');await rail.waitFor({state:'detached'});
    assert.equal(await main.locator('.book').count(),1);
    assert.ok(await main.evaluate(n=>n.scrollHeight<=n.clientHeight&&n.scrollTop===0));
    await search.fill('');await waitPercent(0);
    assert.equal(await main.evaluate(n=>n.scrollTop),0);
    await rail.focus();await page.keyboard.press('End');await waitPercent(100);
    await search.fill('没有匹配项');await rail.waitFor({state:'detached'});
    await search.fill('');await waitPercent(0);
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('[role=scrollbar]')).pointerEvents==='none');
    await open();
    const label=toggle.locator('..');await label.evaluate(n=>n.scrollIntoView({block:'center'}));
    assert.ok(await label.evaluate(n=>n.offsetHeight>=44&&n.contains(document.elementFromPoint(n.getBoundingClientRect().x+10,n.getBoundingClientRect().y+22))));
    await panel.getByLabel('分组样式').selectOption('folder');
    await panel.getByLabel('文件夹布局').selectOption('horizontal');
    await panel.getByText('紧凑列表',{exact:true}).click();await confirm();
    const strip=page.locator('.shelf-folder-books').first();
    await strip.evaluate(n=>{n.scrollLeft=90;});
    assert.ok(await strip.evaluate(n=>n.scrollLeft>0));
    await rail.focus();await page.keyboard.press('End');await waitPercent(100);
    await page.keyboard.press('Home');await waitPercent(0);
    assert.ok(await strip.evaluate(n=>n.scrollLeft>0));
    await main.evaluate(n=>{n.scrollTop=68;});
    const group=page.locator('[data-shelf-group="g"]');
    await group.evaluate(n=>n.click());await button('返回书架文件夹').waitFor();await waitPercent(0);
    await open();await panel.getByText('三列',{exact:true}).click();await confirm();
    await main.locator('.bookshelf.grid').waitFor();
    await rail.focus();await page.keyboard.press('End');await waitPercent(100);
    await button('返回书架文件夹').click();await group.waitFor();
    await page.waitForFunction(()=>document.querySelector('main').scrollTop===68);
    assert.equal(await group.evaluate(n=>n===document.activeElement),true);
    await button('我的').click();assert.equal(await rail.count(),0);
    await button('书架').click();await rail.waitFor();
    await open();await toggle.uncheck();await confirm();
    await rail.waitFor({state:'detached'});await page.reload();await group.waitFor();
    assert.equal(await rail.count(),0);assert.equal(await page.locator('.book').count(),48);
    const unchanged=await page.evaluate(async()=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const request=db.transaction('books').objectStore('books').getAll();
      const books=await new Promise(resolve=>{request.onsuccess=()=>resolve(request.result);});
      db.close();
      return books.length===48&&books.every(b=>b.id==='scroll-'+b.order&&b.chapter===0&&b.offset===.2&&b.lastRead===48-b.order);
    });
    assert.ok(unchanged,'quick scroll must preserve book order and reading positions');
    assert.deepEqual(errors,[]);
    console.log('Shelf fast scroll:',layouts.length,'layouts, touch, drag, cancellation, keyboard, filtering, folders, reload and book positions passed');
  }finally{await page.close();}
};
