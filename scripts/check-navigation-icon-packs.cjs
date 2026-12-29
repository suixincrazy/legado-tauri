const assert=require('node:assert/strict');
const {zipSync,unzipSync}=require('fflate');
module.exports=async function checkIconPacks(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,acceptDownloads:true}),errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  const dialog=name=>page.getByRole('dialog',{name,exact:true});
  const button=(name,container=page)=>container.getByRole('button',{name,exact:true});
  const tab=name=>button(name,page.getByRole('navigation',{name:'主导航'}));
  const close=async name=>{
    const scope=dialog(name);await scope.locator(':scope > header button[aria-label="关闭"]').click();
    await scope.waitFor({state:'detached'});
  };
  const open=async()=>{
    await page.locator('.my-page').getByRole('button',{name:/主题设置/}).click();
    await button('底栏图集').click();await dialog('底栏图集').waitFor();
  };
  const pick=async(label,name,mimeType,buffer)=>{
    const [file]=await Promise.all([page.waitForEvent('filechooser'),button(label).click()]);
    assert.equal(file.isMultiple(),false);
    await file.setFiles({name,mimeType,buffer});
  };
  const png=async(color,mime='image/png')=>Buffer.from(await page.evaluate(([color,type])=>{
    const canvas=document.createElement('canvas');canvas.width=300;canvas.height=150;
    const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,300,150);
    return canvas.toDataURL(type).split(',')[1];
  },[color,mime]),'base64');
  const active=name=>page.locator('.pack-select[aria-pressed="true"][aria-label="使用'+name+'"]').waitFor();
  const main=tab('我的').locator('img');
  const image=async locator=>{await locator.evaluate(img=>img.decode());return locator.getAttribute('src');};
  const manage=async(name,action)=>{await button('管理'+name).click();await button(action,dialog('管理图集')).click();};
  try{
    await page.goto(origin);await page.locator('.welcome-screen').waitFor({state:'detached'});
    page.setDefaultTimeout(10000);
    await tab('我的').click();
    const personal=await png('#3e434e'),first=await png('#e16c46'),normal=await png('#eeac4e','image/jpeg');
    await page.getByRole('button',{name:/主界面设置/}).click();await button('导航栏图标').click();
    await pick('添加我的已选中图标','个人.png','image/png',personal);
    await button('编辑我的已选中图标').waitFor();const before=await image(main);
    await close('导航栏图标');await close('主界面设置');await open();
    await active('个人图标');await button('使用内置图标').click();await active('内置图标');
    assert.equal(await main.count(),0);
    await button('使用个人图标').click();await active('个人图标');assert.equal(await image(main),before);
    const upload=(name,buffer)=>pick('导入图集',name,'application/zip',Buffer.from(buffer));
    await upload('错误.zip',zipSync({'bad.png':Uint8Array.of(1,2,3)}));
    await dialog('底栏图集').getByRole('alert').waitFor();await active('个人图标');
    const zip=zipSync({'图标/Settings_SELECTED.PNG':first,'settings_normal.jpg':normal,'山.png':first,
      '备选/settings_selected.png':personal,'其他.txt':Buffer.from('omitted')});
    await upload('松林.zip',zip);
    const editor=dialog('分配图标'),title=editor.getByLabel('图集名称');
    await editor.waitFor();assert.equal(await title.inputValue(),'松林');
    assert.equal(await editor.locator('.nav-icon-row button img').count(),2);
    await button('分配我的已选中图标').click();
    assert.equal(await button('选择 图标/Settings_SELECTED.PNG').getAttribute('aria-pressed'),'true');
    assert.equal(await button('选择 备选/settings_selected.png').getAttribute('aria-pressed'),'false');
    await button('清除分配').click();
    await button('分配我的未选中图标').click();await button('清除分配').click();
    assert.ok(await button('保存图集').isDisabled());
    await button('分配我的已选中图标').click();await button('选择 山.png').click();
    await button('分配发现未选中图标').click();await button('选择 settings_normal.jpg').click();
    await button('分配订阅已选中图标').click();
    await pick('本地图片','海.png','image/png',await png('#124ca8'));
    await button('分配订阅已选中图标').locator('img').waitFor();
    assert.equal(await image(main),before);
    await button('保存图集').click();await active('松林');
    const after=await image(main);
    assert.notEqual(after,before);assert.equal(await tab('书架').locator('img').count(),0);
    assert.equal(await tab('订阅').locator('img').evaluate(el=>getComputedStyle(el).opacity),'0.4');
    await button('管理松林').click();
    const [download]=await Promise.all([page.waitForEvent('download'),button('导出 ZIP').click()]);
    assert.equal(download.suggestedFilename(),'松林.zip');
    const chunks=[];
    for await(const chunk of await download.createReadStream())chunks.push(chunk);
    await download.delete();
    const file=Buffer.concat(chunks);
    const entries=unzipSync(new Uint8Array(file));
    assert.deepEqual(Object.keys(entries).sort(),['home_normal.png','notes_selected.png','settings_selected.png']);
    assert.equal(Buffer.from(entries['settings_selected.png']).toString('base64'),after.split(',')[1]);
    await page.evaluate(()=>{
      window.packShares=[];
      Object.defineProperty(navigator,'canShare',{value:()=>true,configurable:true});
      Object.defineProperty(navigator,'share',{value:async value=>{
        const [file]=value.files;
        const data=new Uint8Array(await file.arrayBuffer());
        window.packShares.push([file.name,file.type,value.title,[...data]]);
        if(window.packShares.length===1)throw new DOMException('Cancel','AbortError');
      },configurable:true});
    });
    for(const attempt of [1,2]){
      await manage('松林','分享图集');
      await page.waitForFunction(n=>window.packShares.length===n,attempt);
      const [name,type,title,bytes]=await page.evaluate(()=>window.packShares.at(-1));
      assert.deepEqual([name,type,title],['松林.zip','application/zip','分享底栏图集']);
      assert.deepEqual(unzipSync(Uint8Array.from(bytes)),entries);
      await active('松林');
    }
    await upload('松林.zip',file);await editor.waitFor();
    assert.equal(await editor.locator('.nav-icon-row button img').count(),3);
    await button('保存图集').click();await active('松林 (2)');
    await button('使用松林').click();await active('松林');
    await manage('松林 (2)','编辑图集');
    const edit=dialog('编辑图集'),input=edit.getByLabel('图集名称');
    await input.fill('未保存');await page.keyboard.press('Escape');await edit.waitFor({state:'detached'});
    await button('管理松林 (2)').waitFor();await active('松林');
    const measure=async(scope,locator,{width,height,top,side,bottom})=>{
      const body=scope.locator(':scope > .modal-body');
      const size=await body.evaluate(el=>[el.clientWidth,el.scrollWidth]);
      assert.ok(size[0]+1>=size[1],JSON.stringify({width,height,size}));
      const metrics=await locator.evaluateAll(nodes=>nodes.map(node=>{
        node.scrollIntoView({block:'center',behavior:'instant'});
        const {x,y,width,height}=node.getBoundingClientRect();return {x,y,width,height,label:node.getAttribute('aria-label')};
      }));
      assert.ok(metrics.length);
      for(const b of metrics)assert.ok(b.width>=44&&b.height>=44&&b.x>=side-1&&b.x+b.width<=width-side+1&&
        b.y>=top-1&&b.y+b.height<=height-bottom+1,JSON.stringify({width,height,b}));
    };
    for(const [width,height,top,side,bottom] of layouts){
      const layout={width,height,top,side,bottom};
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      const list=dialog('底栏图集');
      await measure(list,list.locator('button'),layout);
      await manage('松林 (2)','编辑图集');
      await input.fill('海岸');await input.focus();
      if(width===390){
        await page.setViewportSize({width,height:410});
        await input.evaluate(el=>el.scrollIntoView({block:'center'}));
        const rect=await input.boundingBox();
        assert.ok(rect.y>=top+56&&rect.y+rect.height<=410-bottom);
        await input.press('Tab');
        await page.setViewportSize({width,height});
      }
      await measure(edit,edit.locator('button,input'),layout);
      await button('分配发现未选中图标').click();
      const palette=dialog('发现未选中图标');
      await measure(palette,palette.locator('button'),layout);
      await page.keyboard.press('Escape');await palette.waitFor({state:'detached'});
      assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'分配发现未选中图标');
      if(width===507)await button('保存图集').click();else await close('编辑图集');
      await edit.waitFor({state:'detached'});await active('松林');await style.evaluate(el=>el.remove());
    }
    await button('使用海岸').click();await active('海岸');
    await manage('海岸','删除图集');await button('取消',dialog('删除图集')).click();await active('海岸');
    await manage('松林','删除图集');await button('确认删除').click();await button('管理松林').waitFor({state:'detached'});
    await active('海岸');
    await page.reload();await page.locator('.welcome-screen').waitFor({state:'detached'});
    await tab('我的').tap();assert.equal(await image(main),after);
    await open();await active('海岸');
    await manage('海岸','删除图集');await button('确认删除').click();await active('个人图标');
    assert.equal(await image(main),before);
    await page.keyboard.press('Escape');await dialog('底栏图集').waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'底栏图集');
    await close('主题设置');
    assert.deepEqual(errors,[]);
    console.log('Bottom navigation icon packs:',layouts.length,'layouts, ZIP worker, assign, switch, export, share bridge, rename, delete, focus and reload passed');
  }finally{await page.close();}
};
