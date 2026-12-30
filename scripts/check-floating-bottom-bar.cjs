const assert=require('node:assert/strict');

module.exports=async function checkFloatingBottomBar(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const bar=page.locator('.bottom-nav'),main=page.locator('main.main-content');
  const tab=name=>bar.getByRole('button',{name,exact:true});
  const current=()=>bar.locator('[aria-current]').getAttribute('aria-label');
  const open=page.locator('.my-page').getByRole('button',{name:/主题设置/});
  const floating=page.getByRole('switch',{name:'悬浮底栏',exact:true});
  const visibility=page.getByRole('switch',{name:'显示导航栏',exact:true});
  const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))));
  const drag=async(destination,cancel=false)=>{
    const start=await bar.locator('[aria-current]').boundingBox(),end=await tab(destination).boundingBox();
    const from=await current(),y=start.y+start.height/2;
    await bar.evaluate(n=>n.addEventListener('pointerdown',e=>n.dataset.testId=String(e.pointerId),{once:true}));
    await page.mouse.move(start.x+start.width/2,y);await page.mouse.down();
    try{
      await page.mouse.move(end.x+end.width/2,y,{steps:5});await frame();
      assert.equal(await current(),from);
      const indicator=await bar.evaluate(n=>{
        const s=getComputedStyle(n,'::before');
        return n.getBoundingClientRect().x+parseFloat(s.left)+parseFloat(s.width)/2;
      });
      assert.ok(Math.abs(indicator-end.x-end.width/2)<2,JSON.stringify({indicator,end}));
      if(cancel)await bar.evaluate(n=>n.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId:Number(n.dataset.testId)})));
    }finally{await page.mouse.up();}
    await frame();
    assert.equal(await current(),cancel?from:destination);
  };
  try{
    await page.goto(origin);await page.locator('.welcome-screen').waitFor({state:'detached'});page.setDefaultTimeout(8500);
    await page.evaluate(async()=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['settings','books','sources','feeds'],'readwrite');
      tx.objectStore('settings').put({welcomeShowTime:0,shelfFastScroller:true,showDiscoveryFastScroller:true,
        navigationLabels:'labeled',startPage:'profile'},'reader');
      for(let i=0;i<32;i++){
        const id='float-'+i,url='https://example.test/'+id;
        tx.objectStore('books').put({id,name:'公开样书 '+i,kind:'txt',author:'示例',chapters:[{title:'第一章',content:'正文'}],
          order:i,added:i+1,lastRead:0,chapter:0,offset:0,bookmarks:[],groups:[],note:'',finished:false},id);
        tx.objectStore('sources').put({bookSourceName:'示例 '+i,bookSourceUrl:url,enabled:true,enabledExplore:true,exploreUrl:'示例::/books'},url);
        tx.objectStore('feeds').put({id,name:'公开订阅 '+i,url,enabled:true},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    });
    await page.reload();await open.click();
    assert.ok(!await floating.isChecked());
    await floating.press('Space');assert.ok(await floating.isChecked());
    await visibility.uncheck();assert.equal(await bar.count(),0);
    assert.ok(await floating.isChecked());assert.equal(await page.locator('#floating-bar-hint').textContent(),'重新显示导航栏后生效');
    await visibility.check();await page.locator('.main-nav-floating .bottom-nav').waitFor();
    await page.keyboard.press('Escape');await floating.waitFor({state:'detached'});
    // Queue a read behind the settings write before navigating away.
    const saved=await page.evaluate(async()=>{
      const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
      const q=db.transaction('settings').objectStore('settings').get('reader');
      db.close();
      return new Promise((resolve,reject)=>{q.onsuccess=()=>resolve([q.result.showBottomNavigation,q.result.floatingBottomBar]);q.onerror=()=>reject(q.error);});
    });
    assert.deepEqual(saved,[true,true]);
    await page.reload();await page.locator('.main-nav-floating .bottom-nav').waitFor();
    assert.deepEqual(await bar.locator('.nav-label').allTextContents(),['书架','发现','订阅','我的']);
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await frame();
      const box=await bar.boundingBox();
      assert.ok(box.height===64&&Math.abs(box.y+64+12+bottom-height)<1&&Math.abs(box.x*2+box.width-width)<1&&
        box.width===Math.min(312,width-2*side-32),JSON.stringify({width,height,box}));
      for(const b of await bar.locator('button').all()){
        const r=await b.boundingBox(),label=await b.locator('.nav-label').boundingBox();
        assert.ok(r.width>=44&&r.height>=44&&r.x>=box.x&&r.x+r.width<=box.x+box.width+1&&
          label.y+label.height<=r.y+r.height+1&&label.x>=r.x&&label.x+label.width<=r.x+r.width+1,JSON.stringify({width,r,label}));
      }
      for(const [name,selector] of [['书架','.book'],['发现','.explore-source'],['订阅','.source-row'],['我的','.setting-row']]){
        await tab(name).tap();await main.locator(selector).last().waitFor();
        if(name==='书架'||name==='发现'){
          const rail=page.getByRole('scrollbar',{name:name+'快速滚动条'});
          await rail.press('End');await frame();
          const r=await rail.boundingBox();
          assert.ok(r.width>=44&&r.height>=44&&r.y+r.height<=box.y-11&&r.x+r.width<=width-side+1,JSON.stringify({width,r,box}));
          assert.equal(await rail.getAttribute('aria-valuenow'),'100');
        }else await main.evaluate(n=>{n.scrollTop=n.scrollHeight;});
        const last=await main.locator(selector).last().boundingBox();
        assert.ok(last.y+last.height<=box.y-10&&last.y>=top+55,JSON.stringify({name,width,last,box}));
        assert.equal(await current(),name);
      }
      await open.click();
      const row=floating.locator('..');await row.evaluate(n=>n.scrollIntoView({block:'center'}));await frame();
      const r=await row.boundingBox(),s=await floating.boundingBox();
      assert.ok(r.width>=44&&r.height>=44&&r.y>=top+55&&r.y+r.height<=height-bottom+1&&
        s.x>=side-1&&s.x+s.width<=width-side+1&&await row.evaluate(n=>n.scrollWidth<=n.clientWidth+1),JSON.stringify({width,r,s}));
      await page.keyboard.press('Escape');await floating.waitFor({state:'detached'});
      await style.evaluate(el=>el.remove());
    }
    await drag('发现',true);await drag('书架');
    assert.equal(await bar.getAttribute('data-dragging'),'false');
    await tab('书架').tap();assert.equal(await current(),'书架');
    await tab('订阅').press('Enter');assert.equal(await current(),'订阅');
    if(browser.browserType().name()==='chromium'){
      const input=await page.context().newCDPSession(page);
      const from=await tab('订阅').boundingBox(),to=await tab('我的').boundingBox();
      const x=from.x+from.width/2,y=from.y+from.height/2,step=to.x+to.width/2-x;
      const dispatch=(type,touchPoints)=>input.send('Input.dispatchTouchEvent',{type,touchPoints});
      try{
        await dispatch('touchStart',[{x,y}]);
        for(let i=1;i<=4;i++)await dispatch('touchMove',[{x:x+step*i/4,y}]);
        await dispatch('touchEnd',[]);await frame();assert.equal(await current(),'我的');
      }finally{await input.detach();}
    }
    await page.evaluate(()=>{document.documentElement.dir='rtl';});
    await drag('书架');
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({floatingBottomBar:true,layouts:layouts.length,drag:true,cancel:true,tap:true,keyboard:true,rtl:true,lastRow:true,fastScroll:true}));
  }finally{await page.close();}
};
