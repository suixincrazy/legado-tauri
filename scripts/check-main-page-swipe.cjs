const assert=require('node:assert/strict');

module.exports=async function checkMainPageSwipe(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const main=page.locator('main.main-content');
  const current=()=>page.locator('.bottom-nav [aria-current]').getAttribute('aria-label');
  const selected=()=>page.locator('.shelf-tabs [aria-selected="true"]').textContent();
  const next=async(name)=>page.locator('.bottom-nav [aria-label="'+name+'"][aria-current]').waitFor();
  const group=async name=>page.waitForFunction(s=>document.querySelector('.shelf-tabs .selected')?.textContent===s,name);
  const swipe=async(dx,locator=main,start,dy=0)=>locator.first().evaluate((target,[dx,start,dy])=>{
    let handled=false;
    for(const [type,k] of [['touchstart',0],['touchmove',.5],['touchend',1]]){
      const point={clientX:(start??innerWidth/2)+dx*k,clientY:155+dy*k,identifier:5};
      const e=Object.assign(new Event(type,{bubbles:true,cancelable:true}),{touches:k===1?[]:[point],changedTouches:[point]});
      target.dispatchEvent(e);if(type==='touchmove')handled=e.defaultPrevented;
    }
    return handled;
  },[dx,start,dy]);
  try{
    await page.goto(origin);await page.locator('.welcome-screen').waitFor({state:'detached'});page.setDefaultTimeout(8500);
    await page.evaluate(async()=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['settings','books'],'readwrite'),prefs=tx.objectStore('settings');
      prefs.put({welcomeShowTime:0,showRss:false,shelfSort:'manual',shelfShowTags:true,showShelfStatus:true,
        navigationOrder:['profile','books','subscriptions','discover'],navigationLabels:'selected',showDiscoveryFastScroller:true},'reader');
      const groups=Array.from({length:9},(_,i)=>({id:'g'+i,name:'测试分组'+i,order:i,show:i!==3,enableRefresh:true}));
      prefs.put(groups,'bookGroups');
      for(let i=0;i<26;i++){
        const id='swipe-'+i;
        tx.objectStore('books').put({id,name:'样书 '+i,kind:'txt',author:'作者',chapters:[{title:'第一章',content:'公开样本'}],
          order:i,added:i+1,lastRead:0,chapter:0,offset:.2,bookmarks:[],groups:groups.map(g=>g.id),note:'',finished:false,
          userTags:Array.from({length:18},(_,k)=>'长标签'+k).join(',')},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    });
    await page.reload();await main.locator('.book').first().waitFor();
    assert.equal(await page.locator('.shelf-tabs button').count(),9);
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await page.locator('.shelf-tabs button').first().click();await group('全部');
      const toolbar=await page.locator('.toolbar .toolbar-actions').boundingBox();
      const first=await page.locator('.shelf-tabs button').first().boundingBox();
      assert.ok(first.x>=side-1&&toolbar.x+toolbar.width<=width-side+1&&toolbar.y>=top-1,JSON.stringify({first,toolbar,width}));
      assert.equal(await swipe(105,main,Math.max(side-3,10)),false);
      assert.equal(await swipe(-105,main,width-Math.max(side-3,10)),false);
      assert.equal(await swipe(-95,main.locator('.shelf-tags span')),false);
      assert.equal(await swipe(-95,main.locator('.shelf-reorder')),false);
      assert.equal(await swipe(-31,main,undefined,-114),false);
      assert.equal(await selected(),'全部');assert.equal(await current(),'书架');
      await main.evaluate(el=>{el.scrollTop=165;});
      for(const i of [0,1,2,4,5,6,7,8]){
        assert.equal(await swipe(-105,main.locator('.book-open h2')),true);
        await group('测试分组'+i);
        const b=await page.locator('.shelf-tabs .selected').boundingBox(),bar=await page.locator('.shelf-tabs').boundingBox();
        assert.ok(b.width>=44&&b.height>=44&&b.y>=top-1&&b.x>=side-1&&b.x>=bar.x-1&&b.x+b.width<=bar.x+bar.width+1,
          JSON.stringify({width,i,b,bar}));
        assert.equal(await main.evaluate(el=>el.scrollTop),0);
      }
      await swipe(-110);await next('发现');
      assert.equal(await page.locator('.bottom-nav .nav-label').textContent(),'发现');
      await swipe(-110);assert.equal(await current(),'发现');
      const search=page.getByLabel('搜索发现');
      await search.fill('保留');await page.keyboard.press('ArrowLeft');
      assert.equal(await search.inputValue(),'保留');assert.equal(await current(),'发现');
      await swipe(110);await next('书架');assert.equal(await selected(),'测试分组8');
      await page.locator('.shelf-tabs button').first().click();await group('全部');
      await swipe(110);await next('我的');await swipe(110);assert.equal(await current(),'我的');
      const nav=await page.locator('.bottom-nav [aria-current]').boundingBox();
      assert.ok(nav.height>=44&&nav.width>=44&&nav.y+nav.height<=height-bottom+1);
      await swipe(-110,main.locator('button'));await next('书架');
      assert.equal(await page.locator('.reader,[role=dialog]').count(),0);
      await style.evaluate(el=>el.remove());
    }
    await page.setViewportSize({width:390,height:844});
    if(browser.browserType().name()==='chromium'){
      const input=await page.context().newCDPSession(page);
      const drag=async(target,dx,dy)=>{
        const rect=await target.boundingBox();
        const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
        const dispatch=(type,points)=>input.send('Input.dispatchTouchEvent',{type,touchPoints:points});
        await dispatch('touchStart',[{x,y}]);
        for(let i=1;i<=6;i++)await dispatch('touchMove',[{x:x+dx*i/6,y:y+dy*i/6}]);
        await dispatch('touchEnd',[]);
      };
      try{
        await main.evaluate(el=>{el.scrollTop=0;});
        const book=main.locator('.book-open h2').first();
        await drag(book,-122,5);await group('测试分组0');
        await page.waitForFunction(()=>!document.querySelector('.main-content').getAnimations().length);
        await drag(main,0,-155);
        await page.waitForFunction(()=>document.querySelector('.main-content').scrollTop>0);
        assert.equal(await selected(),'测试分组0');assert.equal(await page.locator('.reader,[role=dialog]').count(),0);
        await page.evaluate(()=>new Promise(resolve=>{
          const main=document.querySelector('.main-content');
          let previous=main.scrollTop,settled=0;
          const frame=()=>{const current=main.scrollTop;settled=current===previous?settled+1:0;previous=current;
            if(settled>=6)resolve();else requestAnimationFrame(frame);};
          requestAnimationFrame(frame);
        }));
        await page.locator('.shelf-tabs button').first().tap();await group('全部');
        console.log('Main page touch: Chromium horizontal drag on a book, vertical scroll and tap passed');
      }finally{await input.detach();}
    }
    await page.emulateMedia({reducedMotion:'reduce'});
    await swipe(-100);await group('测试分组0');assert.equal(await main.evaluate(e=>e.getAnimations().length),0);
    await page.reload();await group('全部');
    assert.equal(await page.locator('.book').count(),26);assert.equal(await current(),'书架');
    assert.deepEqual(errors,[]);
    console.log('Main page swipe:',layouts.length,'layouts, grouped shelf, edges, selection, safe areas and reload passed');
  }finally{await page.close();}
};
