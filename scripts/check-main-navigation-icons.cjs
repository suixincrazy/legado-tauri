const assert=require('node:assert/strict');

module.exports=async function checkNavigationIcons(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const nav=page.getByRole('navigation',{name:'主导航'});
  const button=(name,container=page)=>container.getByRole('button',{name,exact:true});
  const tab=name=>button(name,nav);
  const panel=page.getByRole('dialog',{name:'主界面设置',exact:true});
  const sheet=page.getByRole('dialog',{name:'导航栏图标',exact:true});
  const open=()=>button('导航栏图标',panel).click();
  const close=async scope=>{await scope.locator(':scope > header button[aria-label="关闭"]').click();await scope.waitFor({state:'detached'});};
  const clickSettings=()=>page.getByRole('button',{name:/主界面设置/}).click();
  const source=async name=>{
    const icon=tab(name).locator('img');
    await icon.evaluate(img=>img.decode());
    return icon.getAttribute('src');
  };
  const pick=async(label,mimeType,buffer)=>{
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),button(label).click()]);
    assert.equal(chooser.isMultiple(),false);
    await chooser.setFiles({name:'icon.'+mimeType.split('/')[1],mimeType,buffer});
  };
  try{
    await page.goto(origin);
    await page.locator('.welcome-screen').waitFor({state:'detached'});
    page.setDefaultTimeout(9000);
    await tab('我的').click();await clickSettings();
    await panel.getByLabel('导航栏标签显示方式',{exact:true}).selectOption('labeled');
    await open();assert.equal(await sheet.locator('.nav-icon-row button').count(),8);
    const generate=async mimeType=>Buffer.from(await page.evaluate(type=>{
      const c=document.createElement('canvas');c.width=360;c.height=180;
      const ctx=c.getContext('2d');ctx.fillStyle=type==='image/png'?'#713939':'#b8582f';ctx.fillRect(0,0,360,180);
      return c.toDataURL(type).split(',')[1];
    },mimeType),'base64');
    await pick('添加我的未选中图标','image/png',await generate('image/png'));
    const normal=await source('我的');assert.match(normal,/^data:image\/png;base64,/);
    await pick('添加我的已选中图标','image/jpeg',await generate('image/jpeg'));
    await button('编辑我的已选中图标').waitFor();
    const selected=await source('我的');assert.notEqual(selected,normal);
    await button('编辑我的未选中图标').click();
    await pick('更换图片','image/png',Buffer.from([137,80,78,71,13,10,26,10,0]));
    await sheet.getByRole('alert').waitFor();
    assert.equal(await button('编辑我的未选中图标').locator('img').getAttribute('src'),normal);
    const webp=Buffer.from('UklGRiQAAABXRUJQVlA4TBcAAAAvP8AXAAdQxJ5Vq/8BICH8ny9F9D/1BwA=','base64');
    await button('编辑我的未选中图标').click();
    await pick('更换图片','image/webp',webp);
    await sheet.getByRole('alert').waitFor({state:'detached'});
    await page.waitForFunction(before=>document.querySelector('[aria-label="编辑我的未选中图标"] img')?.src!==before,normal);
    const replacement=await button('编辑我的未选中图标').locator('img').getAttribute('src');
    assert.match(replacement,/^data:image\/png;base64,/);
    await pick('添加发现已选中图标','image/png',await generate('image/png'));
    await button('编辑发现已选中图标').waitFor();
    await page.keyboard.press('Escape');await sheet.waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'导航栏图标');
    const discovery=panel.getByRole('switch',{name:'显示发现',exact:true});
    await discovery.click();
    assert.equal(await tab('发现').count(),0);
    await open();
    assert.match(await button('编辑发现已选中图标').locator('..').innerText(),/已隐藏/);
    await close(sheet);
    await discovery.click();
    await button('上移我的',panel).click();await close(panel);
    assert.equal(await source('我的'),selected);
    assert.deepEqual(await nav.locator('button').evaluateAll(nodes=>nodes.map(n=>n.title)),['书架','发现','我的','订阅']);
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      const bar=await nav.boundingBox();assert.equal(bar.height,50+bottom);
      const metrics=await nav.locator('img').evaluateAll(nodes=>nodes.map(img=>{
        const b=img.closest('button'),label=b.querySelector('.nav-label');
        return [img.naturalWidth,img.naturalHeight,img.getBoundingClientRect().toJSON(),b.getBoundingClientRect().toJSON(),label.getBoundingClientRect().toJSON(),getComputedStyle(img).objectFit];
      }));
      assert.equal(metrics.length,2);
      for(const [w,h,img,b,label,fit] of metrics){
        assert.equal(w,120);assert.equal(h,60);assert.equal(fit,'contain');
        assert.ok(img.width===30&&img.height===30&&b.width>=44&&b.height>=44&&img.top>=b.top&&img.bottom<=label.top+1&&label.bottom<=b.bottom+1&&
          b.left>=side-1&&b.right<=width-side+1&&b.bottom<=height-bottom+1,JSON.stringify({width,height,img,b,label}));
      }
      await clickSettings();await open();
      const body=sheet.locator('.modal-body');
      assert.ok(await body.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      for(const slot of await sheet.locator('.nav-icon-row button').all()){
        await slot.evaluate(el=>el.scrollIntoView({block:'center'}));
        const b=await slot.boundingBox();
        assert.ok(b.width>=44&&b.height>=44&&b.x>=side&&b.x+b.width<=width-side&&b.y>=top&&b.y+b.height<=height-bottom+1,
          JSON.stringify({width,height,b}));
      }
      await close(sheet);await close(panel);await style.evaluate(el=>el.remove());
    }
    await tab('订阅').tap();
    assert.equal(await source('我的'),replacement);
    assert.equal(await tab('发现').locator('img').evaluate(img=>getComputedStyle(img).opacity),'0.4');
    await tab('发现').tap();
    assert.equal(await tab('发现').locator('img').evaluate(img=>getComputedStyle(img).opacity),'1');
    await page.reload();await page.locator('.welcome-screen').waitFor({state:'detached'});
    assert.equal(await source('我的'),replacement);
    await tab('我的').tap();assert.equal(await source('我的'),selected);
    await clickSettings();await open();await button('编辑我的已选中图标').click();
    await button('删除图标').click();assert.equal(await source('我的'),replacement);
    await button('编辑我的未选中图标').click();await button('删除图标').click();
    await tab('我的').locator('.legado-icon').waitFor({state:'attached'});
    await close(sheet);await close(panel);
    assert.deepEqual(errors,[]);
    console.log('Main navigation icons:',layouts.length,'layouts, PNG/JPEG/WebP, fallback, replace, remove, focus and reload passed');
  }finally{await page.close();}
};
