const assert=require('node:assert/strict');

module.exports=async function checkDiscoveryFastScroll(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const button=name=>page.getByRole('button',{name,exact:true});
  const main=page.locator('main.main-content'),heading=main.locator('.explore-heading');
  const rail=page.getByRole('scrollbar',{name:'发现快速滚动条'}),thumb=rail.locator('span');
  const settings=page.getByRole('dialog',{name:'主界面设置'}),toggle=settings.getByRole('switch',{name:'发现页显示快速滚动条'});
  const group=async name=>{await button('发现分组').click();await page.locator('.source-popup').getByRole('button',{name,exact:true}).click();};
  const open=async()=>{await button('我的').click();await page.getByRole('button',{name:/主界面设置/}).click();await settings.waitFor();};
  const close=async()=>{await settings.getByRole('button',{name:'关闭'}).click();await settings.waitFor({state:'detached'});};
  const percent=async n=>page.waitForFunction(n=>document.querySelector('[aria-label="发现快速滚动条"]')?.getAttribute('aria-valuenow')===String(n),n);
  const search=page.getByLabel('搜索发现');
  const seed=async()=>page.evaluate(async()=>{
    const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
    const tx=db.transaction(['sources','settings','books'],'readwrite');
    tx.objectStore('settings').put({startPage:'discover',showDiscovery:true,shelfFastScroller:true,welcomeShowTime:0},'reader');
    const categories=JSON.stringify(Array.from({length:36},(_,i)=>({title:'样例分类 '+i,url:'/books/'+i,style:{layout_flexBasisPercent:1}})));
    for(let i=0;i<48;i++){
      const key='https://discovery.test/'+i;
      tx.objectStore('sources').put({bookSourceUrl:key,bookSourceName:i===0?'示例'+('LongSource'.repeat(7)):'示例 '+i,
        bookSourceGroup:i===47?'单项':'常用',exploreOrder:i,enabled:true,enabledExplore:true,
        exploreUrl:i===47?categories:'分类::/books'},key);
      const id='fixture-'+i;
      tx.objectStore('books').put({id,name:'书 '+i,kind:'txt',author:'示例',chapters:[{title:'第一章'}],
        order:i,added:i+1,lastRead:0,chapter:0,offset:0,bookmarks:[],groups:[],note:'',finished:false},id);
    }
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
  });
  try{
    await page.goto(origin);await button('搜索书籍').waitFor();page.setDefaultTimeout(9000);
    await seed();await page.reload();await heading.first().waitFor();
    assert.equal(await heading.count(),48);assert.equal(await page.getByRole('scrollbar').count(),0);
    await open();assert.equal(await toggle.isChecked(),false);
    const label=toggle.locator('..');
    assert.ok((await label.boundingBox()).height>=44);await label.tap();assert.ok(await toggle.isChecked());
    await close();await button('发现').click();await rail.waitFor();
    await page.reload();await rail.waitFor();await percent(0);
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await rail.focus();await page.keyboard.press('Home');await percent(0);
      const box=await rail.boundingBox(),view=await main.boundingBox(),handle=await thumb.boundingBox();
      const first=await heading.first().boundingBox();
      assert.ok(box&&view&&handle&&box.width>=44&&box.height>=44&&box.x+box.width<=width-side+1&&
        Math.abs(box.y-view.y-8)<1&&Math.abs(box.height-view.height+16)<1&&box.y>=top&&
        box.y+box.height<=height-bottom&&first.x>=side&&first.height>=44&&first.x+first.width<=box.x+1,
        JSON.stringify({width,box,view,first}));
      assert.deepEqual([handle.width,handle.height],[8,40]);
      assert.ok(await main.evaluate(n=>n.scrollWidth<=n.clientWidth+1),'discovery overflow '+width);
      await page.keyboard.press('ArrowDown');assert.equal(await main.evaluate(n=>n.scrollTop),44);
      await page.keyboard.press('PageDown');assert.ok(await main.evaluate(n=>n.scrollTop>n.clientHeight));
      await page.keyboard.press('End');await percent(100);
      const last=await thumb.boundingBox(),x=box.x+box.width-12;
      assert.ok(Math.abs(last.y+last.height-box.y-box.height)<1);
      await page.mouse.move(x,last.y+20);await page.mouse.down();
      try{
        await page.mouse.move(x-60,box.y+box.height/2,{steps:4});
        await page.waitForFunction(()=>Math.abs(Number(document.querySelector('[role=scrollbar]').getAttribute('aria-valuenow'))-50)<=1);
        await page.mouse.move(x,box.y+1);
      }finally{await page.mouse.up();}
      await percent(0);
      await page.touchscreen.tap(x,box.y+box.height-2);await percent(100);
      assert.equal(await main.locator('.explore-categories').count(),0);
      assert.ok(await main.evaluate(n=>Math.abs(n.scrollTop+n.clientHeight-n.scrollHeight)<2));
      await style.evaluate(el=>el.remove());
    }
    await search.fill('示例 47');await rail.waitFor({state:'detached'});
    assert.equal(await heading.count(),1);assert.equal(await main.evaluate(n=>n.scrollTop),0);
    await search.fill('无结果');await main.locator('.legado-empty').waitFor();assert.equal(await rail.count(),0);
    await search.fill('');await percent(0);
    await group('单项');await rail.waitFor({state:'detached'});
    await heading.first().tap();await button('样例分类 35').waitFor();await percent(0);
    assert.equal(await main.locator('.explore-kinds button').count(),36);
    await rail.focus();await page.keyboard.press('End');await percent(100);
    const lastKind=await button('样例分类 35').boundingBox(),track=await rail.boundingBox();
    assert.ok(lastKind.height>=44&&lastKind.x+lastKind.width<=track.x+1&&lastKind.y+lastKind.height<=track.y+track.height+8);
    await page.keyboard.press('Home');await percent(0);
    await heading.first().click();await rail.waitFor({state:'detached'});
    await group('全部');await percent(0);
    await search.focus();
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('[role=scrollbar]')).pointerEvents==='none');
    await main.evaluate(n=>{n.scrollTop=350;});
    await page.waitForFunction(()=>document.querySelector('[role=scrollbar]').dataset.active==='true');
    await button('书架').click();await page.getByRole('scrollbar',{name:'书架快速滚动条'}).waitFor();
    assert.equal(await rail.count(),0);
    await button('发现').click();await percent(0);
    await button('订阅').click();assert.equal(await page.getByRole('scrollbar').count(),0);
    await open();assert.ok(await toggle.isChecked());await toggle.uncheck();await close();
    await page.reload();await heading.first().waitFor();assert.equal(await page.getByRole('scrollbar').count(),0);
    assert.equal(await main.evaluate(n=>getComputedStyle(n).scrollbarWidth!=='none'),true);
    const intact=await page.evaluate(async()=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['sources','settings']);
      const get=q=>new Promise(resolve=>{q.onsuccess=()=>resolve(q.result);});
      const [sources,prefs]=await Promise.all([get(tx.objectStore('sources').getAll()),get(tx.objectStore('settings').get('reader'))]);
      db.close();
      return sources.length===48&&sources.every(s=>s.bookSourceUrl==='https://discovery.test/'+s.exploreOrder&&s.enabledExplore&&s.enabled)&&
        prefs.shelfFastScroller===true&&prefs.showDiscoveryFastScroller===false&&prefs.startPage==='discover';
    });
    assert.ok(intact);assert.deepEqual(errors,[]);
    console.log('Discovery fast scroll:',layouts.length,'layouts, touch, drag, keyboard, filtering, categories, tabs and reload passed');
  }finally{await page.close();}
};
