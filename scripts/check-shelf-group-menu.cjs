const assert=require('node:assert/strict');

module.exports=async function checkShelfGroupMenu(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const button=name=>page.getByRole('button',{name,exact:true});
  const panel=page.locator('.bookshelf-config'),toggle=panel.getByLabel('显示更多分组按钮');
  const layout=async()=>{await button('更多选项').tap();await button('书架布局').tap();await panel.waitFor();};
  const confirm=async()=>{await panel.locator('footer button').tap();await panel.waitFor({state:'detached'});};
  const trigger=page.locator('.shelf-group-menu-button[aria-label="更多分组"]');
  const menu=page.locator('.shelf-group-menu[role=menu][aria-label="书架分组"]');
  const item=name=>menu.getByRole('menuitemradio',{name,exact:true});
  const tabs=page.locator('.shelf-tabs'),selected=tabs.locator('[aria-selected=true]');
  const search=page.locator('.shelf-search-button'),count=page.locator('.toolbar .shelf-update-count');
  const query=page.locator('.shelf-filter-bar input[aria-label="筛选书架"]');
  const longName='长分组名称'.repeat(12);
  const open=async current=>{
    await trigger.tap();await menu.waitFor();
    assert.equal(await trigger.getAttribute('aria-expanded'),'true');
    const active=menu.locator('[aria-checked=true]');
    assert.equal(await active.count(),1);
    assert.equal(await active.textContent(),current??await selected.textContent());
    assert.ok(await active.evaluate(el=>el===document.activeElement));
  };
  const closed=async()=>{
    await menu.waitFor({state:'hidden'});
    assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    assert.ok(await trigger.evaluate(el=>el===document.activeElement));
  };
  const eachLayout=async check=>{
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      const inside=async(target,min=44)=>{
        const box=await target.boundingBox();
        assert.ok(box&&box.width>=min&&box.height>=min&&box.x>=side-1&&box.x+box.width<=width-side+1&&
          box.y>=top-1&&box.y+box.height<=height-bottom+1,JSON.stringify({width,height,target:String(target),box}));
        return box;
      };
      await check(inside);await style.evaluate(el=>el.remove());
    }
  };
  try{
    await page.goto(origin);await button('搜索书籍').waitFor();page.setDefaultTimeout(8500);
    await page.evaluate(async longName=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['books','settings','sources'],'readwrite'),settings=tx.objectStore('settings');
      const groups=Array.from({length:26},(_,i)=>({id:'g'+i,name:'分组'+i,order:i,show:true,enableRefresh:true}));
      groups.at(-1).name=longName;
      settings.put([...groups,{id:'hidden',name:'隐藏组',order:26,show:false},{id:'empty',name:'空组',order:27,show:true}],'bookGroups');
      settings.put({startPage:'books',welcomeShowTime:0,shelfGroupStyle:'tabs',layout:'list',shelfHideEmptyGroups:true,
        shelfSmartGroups:false,showShelfStatus:true,shelfShowWaitUpCount:true,showBottomNavigation:false},'reader');
      const sourceUrl=location.origin+'/public-group';
      tx.objectStore('sources').put({bookSourceName:'示例目录',bookSourceUrl:sourceUrl,enabled:true,
        ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'}},sourceUrl);
      for(const [id,name,ids] of [['A','青山游记',['g0']],['B','流水',groups.slice(0,-1).map(g=>g.id)],
        ['C','青山诗选',['g25']],['D','青山札记',['hidden']]]){
        tx.objectStore('books').put({id,name,author:'作者',kind:id==='A'?'online':'txt',groups:ids,
          ...(id==='A'?{sourceUrl,url:sourceUrl+'/book',canUpdate:true}:{}),chapter:0,offset:0,lastRead:0,added:1,
          bookmarks:[],note:'',finished:false,chapters:[{title:'旧章',content:'正文'}]},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    },longName);
    await page.reload();await tabs.getByRole('tab',{name:longName}).waitFor();
    assert.equal(await trigger.count(),0);
    await layout();assert.equal(await toggle.isChecked(),false);
    const row=toggle.locator('..');
    await eachLayout(async inside=>{
      await row.evaluate(el=>el.scrollIntoView({block:'center'}));await inside(row);
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    });
    await row.tap();assert.ok(await toggle.isChecked());await confirm();
    await page.reload();await trigger.waitFor();
    await open();assert.equal(await item('隐藏组').count(),0);assert.equal(await item('空组').count(),0);
    assert.equal(await menu.getByRole('menuitemradio').count(),27);
    await page.keyboard.press('Escape');await closed();

    let finish;
    const response=new Promise(resolve=>{finish=resolve;});
    await page.route('**/public-group/book',async route=>{
      await response;
      await route.fulfill({contentType:'text/html; charset=utf-8',body:'<a href="/public-group/old">旧章</a>'});
    });
    await button('更多选项').tap();await button('更新目录').tap();await count.waitFor();
    assert.equal(await count.textContent(),'(1)');
    try{
      await eachLayout(async inside=>{
        const boxes=await Promise.all([inside(button('切换主页面')),inside(tabs),inside(trigger),inside(count,1),
          inside(search),inside(button('更多选项'))]);
        boxes.sort((a,b)=>a.x-b.x);
        assert.ok(boxes.every((box,i)=>!i||boxes[i-1].x+boxes[i-1].width<=box.x+1),JSON.stringify(boxes));
      });
    }finally{finish();}
    await count.waitFor({state:'detached'});await page.locator('.busy').waitFor({state:'detached'});

    await page.locator('.shelf-tools input').fill('青山');
    await search.press('Shift+Enter');await query.waitFor();assert.equal(await query.inputValue(),'青山');
    const cards=()=>page.locator('.bookshelf [data-book-id]').evaluateAll(nodes=>nodes.map(el=>el.dataset.bookId).sort());
    const back=()=>page.evaluate(()=>window.dispatchEvent(new Event('legado-back',{cancelable:true})));
    await eachLayout(async inside=>{
      await inside(trigger);await inside(search);await inside(query);
      await open();await inside(menu);assert.ok(await menu.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await item(longName).scrollIntoViewIfNeeded();await inside(item(longName));await item(longName).tap();
      await closed();assert.equal(await selected.textContent(),longName);assert.deepEqual(await cards(),['C']);
      const tab=await inside(selected),strip=await inside(tabs);
      assert.ok(tab.x>=strip.x-1&&tab.x+tab.width<=strip.x+strip.width+1);
      await trigger.press('Enter');await menu.waitFor();
      await inside(item(longName));assert.ok(await item(longName).evaluate(el=>el===document.activeElement));
      await page.keyboard.press('Escape');await closed();
      assert.equal(await query.inputValue(),'青山');
      await open();await page.keyboard.press('Home');await page.keyboard.press('ArrowDown');
      assert.ok(await item('分组0').evaluate(el=>el===document.activeElement));
      await page.keyboard.press('Enter');await closed();
      assert.equal(await selected.textContent(),'分组0');assert.deepEqual(await cards(),['A']);
    });
    await open();assert.equal(await item('空组').count(),0);
    await item('隐藏组').tap();await closed();assert.deepEqual(await cards(),['D']);
    assert.equal(await query.getAttribute('aria-describedby'),'shelf-filter-group');
    assert.equal(await page.locator('#shelf-filter-group').textContent(),'隐藏组');
    assert.equal(await selected.textContent(),'分组0');
    await open('隐藏组');await back();await closed();assert.equal(await query.inputValue(),'青山');
    assert.deepEqual(await cards(),['D']);
    await back();await query.waitFor({state:'detached'});assert.deepEqual(await cards(),['A','B']);
    await layout();await panel.getByLabel('分组样式').selectOption('folder');await confirm();
    await page.locator('.shelf-folder-title').waitFor();assert.equal(await trigger.count(),0);
    await layout();await panel.getByLabel('分组样式').selectOption('tabs');assert.ok(await toggle.isChecked());
    await toggle.press('Space');assert.equal(await toggle.isChecked(),false);await confirm();
    await page.reload();await tabs.waitFor();assert.equal(await trigger.count(),0);
    assert.deepEqual(errors,[]);
    console.log('Shelf group menu:',layouts.length,'layouts, safe areas, pending count, touch, keyboard, long names, selection, focus, back, filter, folder and reload passed');
  }finally{await page.close();}
};
