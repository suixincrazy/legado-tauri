const assert=require('node:assert/strict');

module.exports=async function checkMainNavigationTransition(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'no-preference'}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const theme=page.getByRole('dialog',{name:'主题设置',exact:true});
  const open=page.locator('.my-page').getByRole('button',{name:/主题设置/});
  const select=theme.getByLabel('导航动画',{exact:true});
  const idle=()=>page.waitForFunction(()=>!document.documentElement.dataset.navigationTransition);
  const back=()=>page.evaluate(()=>window.dispatchEvent(new Event('legado-back',{cancelable:true})));
  const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
  const active=()=>page.evaluate(()=>document.documentElement.dataset.navigationTransition);
  try{
    await page.goto(origin);await page.locator('.welcome-screen').waitFor({state:'detached'});
    page.setDefaultTimeout(8500);
    await page.locator('.bottom-nav').getByRole('button',{name:'我的'}).tap();
    await open.waitFor();
    assert.equal(await active(),undefined);
    await open.tap();await select.waitFor();await idle();
    assert.equal(await select.inputValue(),'default');
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await select.evaluate(el=>el.scrollIntoView({block:'center'}));
      await frame();
      const box=await select.boundingBox();
      assert.ok(box.width>=44&&box.height>=44&&box.x>=side-1&&box.x+box.width<=width-side+1&&
        box.y>=top+55&&box.y+box.height<=height-bottom+1,JSON.stringify({width,height,box}));
      assert.ok(await select.locator('..').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await select.focus();await page.keyboard.press('Shift+Tab');
      const floating=theme.getByRole('switch',{name:'悬浮底栏',exact:true});
      assert.ok(await floating.evaluate(el=>document.activeElement===el));
      await page.keyboard.press('Shift+Tab');
      assert.ok(await theme.getByRole('switch',{name:'显示导航栏'}).evaluate(el=>document.activeElement===el));
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      assert.ok(await select.evaluate(el=>document.activeElement===el));
      await style.evaluate(el=>el.remove());
    }
    await select.selectOption('scale');
    await page.keyboard.press('Escape');await theme.waitFor({state:'detached'});await idle();
    assert.ok(await open.evaluate(el=>document.activeElement===el||document.activeElement===document.body));
    await page.reload();await page.locator('.welcome-screen').waitFor({state:'detached'});
    await page.locator('.bottom-nav').getByRole('button',{name:'我的'}).click();
    await open.focus();await page.keyboard.press('Enter');await select.waitFor();await idle();
    assert.equal(await select.inputValue(),'scale');
    await select.selectOption('miuix');
    const supported=await page.evaluate(()=>typeof document.startViewTransition==='function');
    if(supported){
      await page.evaluate(()=>{document.documentElement.dir='rtl';});
      await page.evaluate(()=>document.querySelector('.activity-page [aria-label="关闭"]').click());
      await page.waitForFunction(()=>getComputedStyle(document.documentElement,'::view-transition-old(root)').animationName.includes('nav-enter'));
      const slide=await page.evaluate(()=>{
        const style=getComputedStyle(document.documentElement,'::view-transition-old(root)');
        return [style.animationDuration,new DOMMatrix(style.transform).m41];
      });
      assert.ok(Math.abs(parseFloat(slide[0])-.46)<.001&&slide[1]<=0,JSON.stringify(slide));
      await idle();
      await page.evaluate(()=>{document.documentElement.removeAttribute('dir');});
      assert.ok(await open.evaluate(el=>el===document.activeElement));
      await open.evaluate(el=>{el.click();window.dispatchEvent(new Event('pagehide'));});
      await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
      await frame();await theme.waitFor();assert.equal(await active(),undefined);
      await theme.evaluate(el=>el.addEventListener('legado-page-back',e=>e.preventDefault(),{once:true}));
      await back();await frame();assert.ok(await select.isVisible());assert.equal(await active(),undefined);
      // Reload while the return transition can still be waiting for its first snapshot.
      await back();await page.reload();await page.locator('.welcome-screen').waitFor({state:'detached'});
      await page.locator('.bottom-nav').getByRole('button',{name:'我的'}).click();
      await open.waitFor();assert.equal(await active(),undefined);
    }else{await back();await theme.waitFor({state:'detached'});}
    await page.emulateMedia({reducedMotion:'reduce'});
    await open.click();await theme.waitFor();assert.equal(await active(),undefined);
    await back();await theme.waitFor({state:'detached'});assert.equal(await active(),undefined);
    await page.emulateMedia({reducedMotion:'no-preference'});
    for(const fail of [false,true]){
      await page.evaluate(fail=>{
        Object.defineProperty(document,'startViewTransition',{configurable:true,value:fail?()=>{throw Error('Unavailable');}:undefined});
      },fail);
      await open.click();await theme.waitFor();assert.equal(await active(),undefined);
      assert.equal(await select.inputValue(),'miuix');
      await back();await theme.waitFor({state:'detached'});assert.equal(await active(),undefined);
    }
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({mainNavigationTransitions:true,layouts:layouts.length,keyboard:true,rtl:supported,
      pagehide:supported,cancelBack:supported,reducedMotion:true,unsupported:true,reload:true}));
  }finally{await page.close();}
};
