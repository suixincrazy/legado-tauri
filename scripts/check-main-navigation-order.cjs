const assert=require('node:assert/strict');

module.exports=async function checkNavigationOrder(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const navigation=page.getByRole('navigation',{name:'主导航'});
  const panel=page.getByRole('dialog',{name:'主界面设置'});
  const settings=async()=>{await page.getByRole('button',{name:/主界面设置/}).click();await panel.waitFor();};
  const close=async()=>{await panel.getByRole('button',{name:'关闭'}).click();await panel.waitFor({state:'detached'});};
  const tab=name=>navigation.getByRole('button',{name,exact:true});
  const button=name=>panel.getByRole('button',{name,exact:true});
  const rows=panel.locator('.navigation-order li');
  const select=panel.getByLabel('启动页面',{exact:true});
  const order=()=>rows.evaluateAll(nodes=>nodes.map(n=>n.dataset.page).join(','));
  const tabs=()=>navigation.locator('button').evaluateAll(nodes=>nodes.map(n=>n.title).join(''));
  const current=()=>navigation.locator('[aria-current]').getAttribute('aria-label');
  const drag=async(from,to)=>{
    const grip=rows.nth(from).locator('.nav-grip');
    // Raw pointer coordinates bypass the locator's normal hit-target checks.
    await grip.click({trial:true});
    const a=await grip.boundingBox(),b=await rows.nth(to).boundingBox();
    const x=a.x+a.width/2;
    await page.mouse.move(x,a.y+a.height/2);await page.mouse.down();
    await page.mouse.move(x,b.y+b.height/2,{steps:5});
    assert.ok(await rows.nth(to).evaluate(el=>el.classList.contains('drop-target')));
    await page.mouse.up();
  };
  try{
    await page.goto(origin);await page.locator('.welcome-screen').waitFor({state:'detached'});
    await tab('我的').click();await settings();page.setDefaultTimeout(9000);
    assert.equal(await order(),'books,discover,subscriptions,profile');
    await select.selectOption('discover');
    const mode=panel.getByLabel('导航栏标签显示方式',{exact:true});
    const labels=()=>navigation.locator('.nav-label').allTextContents();
    assert.equal(await mode.inputValue(),'unlabeled');
    assert.deepEqual(await labels(),[]);
    await mode.selectOption('labeled');
    const reset=button('恢复默认顺序');
    const show=panel.getByRole('switch',{name:'显示发现',exact:true});
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await mode.evaluate(el=>el.scrollIntoView({block:'center'}));
      const selector=await mode.boundingBox();
      assert.ok(selector.width>=44&&selector.height>=44&&selector.y>=top+55&&selector.y+selector.height<=height-bottom+1);
      assert.ok(await mode.locator('..').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await close();
      assert.deepEqual(await labels(),['书架','发现','订阅','我的']);
      const bar=await navigation.boundingBox();
      assert.equal(bar.height,50+bottom);
      const buttons=await navigation.locator('button').evaluateAll(nodes=>nodes.map(node=>({
        name:node.getAttribute('aria-label'),rect:node.getBoundingClientRect().toJSON(),
        icon:node.querySelector('.legado-icon').getBoundingClientRect().toJSON(),
        caption:node.querySelector('.nav-label').getBoundingClientRect().toJSON(),
      })));
      for(const {name,rect,icon,caption} of buttons){
        assert.ok(rect.width>=44&&rect.height>=44&&rect.left>=side-1&&rect.right<=width-side+1&&rect.bottom<=height-bottom+1);
        assert.ok(icon.top>=rect.top&&icon.height>=24&&icon.bottom<=caption.top&&caption.height>=14&&
          caption.bottom<=rect.bottom&&caption.left>=rect.left&&caption.right<=rect.right,JSON.stringify({width,height,name,rect,icon,caption}));
        assert.equal(await tab(name).count(),1);
      }
      await settings();
      const list=panel.locator('.navigation-order ol');
      await list.evaluate(el=>el.scrollIntoView({block:'end'}));
      assert.ok(await panel.locator('.modal-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      const boxes=await list.locator('.nav-grip,button').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
      assert.equal(boxes.length,12);
      for(const b of boxes)assert.ok(b.width>=44&&b.height>=44&&b.left>=side-1&&b.right<=width-side+1&&
        b.top>=top+55&&b.bottom<=height-bottom+1,JSON.stringify({width,height,b}));
      await drag(3,0);
      assert.equal(await order(),'profile,books,discover,subscriptions');
      assert.equal(await tabs(),'我的书架发现订阅');
      assert.equal(await current(),'我的');
      assert.equal(await select.inputValue(),'discover');
      await button('上移发现').tap();
      assert.equal(await tabs(),'我的发现书架订阅');
      await button('上移发现').press('ArrowUp');
      assert.equal(await order(),'discover,profile,books,subscriptions');
      assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'下移发现');
      await page.keyboard.press('ArrowDown');
      assert.equal(await tabs(),'我的发现书架订阅');
      await reset.tap();
      assert.equal(await tabs(),'书架发现订阅我的');
      assert.ok(await reset.isDisabled());
      await style.evaluate(el=>el.remove());
    }
    await panel.locator('.navigation-order ol').evaluate(el=>el.scrollIntoView({block:'end'}));
    const handle=await rows.first().locator('.nav-grip').boundingBox();
    await page.mouse.move(handle.x+22,handle.y+22);await page.mouse.down();
    await page.mouse.move(handle.x+22,20);await page.mouse.up();
    assert.equal(await order(),'books,discover,subscriptions,profile');
    await drag(3,0);
    await show.press('Space');
    await button('上移发现').click();
    assert.equal(await order(),'profile,discover,books,subscriptions');
    assert.equal(await select.inputValue(),'discover');await close();
    assert.equal(await tabs(),'我的书架订阅');assert.equal(await current(),'我的');
    assert.deepEqual(await labels(),['我的','书架','订阅']);
    const theme=page.getByLabel('主题模式');
    await theme.selectOption('night');await page.locator('html[data-theme=dark]').waitFor();
    const color=()=>navigation.locator('.nav-label').first().evaluate(n=>getComputedStyle(n).color);
    assert.equal(await color(),'rgb(255, 255, 255)');
    await theme.selectOption('eink');await page.locator('html[data-eink=true]').waitFor();
    assert.equal(await color(),'rgb(33, 33, 33)');
    await settings();await mode.selectOption('auto');await close();
    assert.deepEqual(await labels(),['我的']);
    await page.reload();await page.locator('.welcome-screen').waitFor({state:'detached'});
    assert.equal(await tabs(),'我的书架订阅');assert.equal(await current(),'书架');
    assert.deepEqual(await labels(),['书架']);
    await tab('我的').tap();await settings();await show.press('Space');
    assert.equal(await mode.inputValue(),'auto');
    await mode.selectOption('selected');await close();
    assert.equal(await tabs(),'我的发现书架订阅');assert.equal(await current(),'我的');
    await page.reload();await page.locator('.welcome-screen').waitFor({state:'detached'});
    assert.equal(await current(),'发现');
    assert.deepEqual(await labels(),['发现']);
    await tab('订阅').tap();assert.equal(await current(),'订阅');
    assert.deepEqual(await labels(),['订阅']);
    await page.evaluate(()=>window.dispatchEvent(new Event('legado-back',{cancelable:true})));
    await page.locator('.bottom-nav [aria-label="书架"][aria-current="page"]').waitFor();
    assert.equal(await current(),'书架');
    assert.deepEqual(await labels(),['书架']);
    await tab('我的').press('Enter');
    assert.deepEqual(await labels(),['我的']);
    await settings();await mode.selectOption('unlabeled');await close();
    assert.deepEqual(await labels(),[]);
    assert.equal(await current(),'我的');
    assert.deepEqual(errors,[]);
    console.log('Main navigation labels:',layouts.length,'layouts, four modes, touch, keyboard, themes and reload passed');
    console.log('Main navigation order:',layouts.length,'layouts, drag, cancel, touch, keyboard, hidden route and reload passed');
  }finally{await page.close();}
};
