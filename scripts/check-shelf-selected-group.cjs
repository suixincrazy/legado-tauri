const assert=require('node:assert/strict');

module.exports=async function checkShelfSelectedGroup(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const button=name=>page.getByRole('button',{name,exact:true});
  const tabs=page.locator('.shelf-tabs'),tab=name=>tabs.getByRole('tab',{name,exact:true});
  const selected=tabs.locator('[aria-selected=true]'),trigger=button('更多分组');
  const menu=page.locator('.shelf-group-menu'),item=name=>menu.getByRole('menuitemradio',{name,exact:true});
  const query=page.locator('.shelf-filter-bar input'),nav=page.locator('.bottom-nav [aria-current]');
  const cards=()=>page.locator('.bookshelf [data-book-id]').evaluateAll(nodes=>nodes.map(n=>n.dataset.bookId).sort());
  const back=async()=>assert.equal(await page.evaluate(()=>window.dispatchEvent(new Event('legado-back',{cancelable:true}))),false);
  const all=['A','B','C','D'],far='地方志与文史资料',renamed='江南游记';
  const groups=[['legado-group--1','全部'],['poems','诗词'],['travel','游记'],['empty','空组'],['private','隐藏组'],
    ...Array.from({length:20},(_,i)=>['series'+i,'公开文库'+i]),['local',far]]
    .map(([id,name],order)=>({id,name,order,show:id!=='private',enableRefresh:true}));

  // Read in a fresh transaction so the last UI write must have committed before reloading.
  const settings=(patch,bookGroups)=>page.evaluate(async({patch,bookGroups})=>{
    const db=await new Promise((resolve,reject)=>{
      const request=indexedDB.open('legado-reader');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
    });
    try{
      const tx=db.transaction('settings',patch?'readwrite':'readonly'),store=tx.objectStore('settings'),request=store.get('reader');
      if(patch)request.onsuccess=()=>{
        store.put({...request.result,...patch},'reader');
        if(bookGroups)store.put(bookGroups,'bookGroups');
      };
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
      return request.result.shelfSelectedGroupId;
    }finally{db.close();}
  },{patch,bookGroups});
  const check=async(name,ids)=>{
    await tab(name).waitFor();
    assert.deepEqual(await selected.allTextContents(),[name]);
    assert.equal(await nav.getAttribute('aria-label'),'书架');
    assert.deepEqual(await cards(),ids,name);
    if(!ids.length)assert.equal(await page.locator('.legado-empty').textContent(),'此分组暂无书籍');
  };
  const reload=async(name,ids)=>{
    await page.reload();await trigger.waitFor();await page.locator('.welcome-screen').waitFor({state:'detached'});
    await check(name,ids);
  };
  const layout=async(name,value)=>{
    await button('更多选项').tap();await button('书架布局').tap();
    const panel=page.locator('.bookshelf-config'),field=panel.getByLabel(name,{exact:true});
    if(typeof value==='boolean')await field.setChecked(value);
    else await field.selectOption(value);
    await panel.locator('footer button').tap();await panel.waitFor({state:'detached'});
  };
  const manager=page.getByRole('dialog',{name:'分组管理',exact:true});
  const edit=name=>manager.getByRole('button',{name:'编辑分组 '+name,exact:true});
  const row=name=>manager.locator('.book-group-row').filter({hasText:name});
  const manage=async action=>{
    await button('更多选项').tap();await button('分组管理').tap();await manager.waitFor();
    await action();await manager.getByRole('button',{name:'关闭',exact:true}).tap();await manager.waitFor({state:'detached'});
  };
  try{
    await page.goto(origin);await button('搜索书籍').waitFor();await page.locator('.welcome-screen').waitFor({state:'detached'});
    page.setDefaultTimeout(8500);
    await page.evaluate(async groups=>{
      const db=await new Promise((resolve,reject)=>{
        const request=indexedDB.open('legado-reader');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
      });
      const tx=db.transaction(['books','settings'],'readwrite'),prefs=tx.objectStore('settings');
      prefs.put({welcomeShowTime:0,startPage:'books',themeMode:'day',readingRecordEnabled:false,pageMode:'scroll',
        shelfGroupStyle:'tabs',shelfShowGroupMenu:true,shelfHideEmptyGroups:true,shelfSmartGroups:false,layout:'list'},'reader');
      prefs.put(groups,'bookGroups');
      const series=groups.filter(g=>g.id.startsWith('series')).map(g=>g.id);
      for(const [id,name,ids] of [['A','明月集',['poems']],['B','山川游记',['travel',...series]],
        ['C','山志',['local']],['D','山间札记',['private']]]){
        tx.objectStore('books').put({id,name,groups:ids,author:'公开作者',kind:'txt',added:1,lastRead:id==='D'?20:0,
          chapter:id==='D'?1:0,offset:0,finished:id==='C',bookmarks:[],note:'',
          chapters:[{title:'首章',content:name},{title:'续读章',content:'续读正文'+id}]},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();
    },groups);

    await reload('全部',all);
    // Apply safe areas before first paint: injecting CSS after startup can move a restored tab out of view.
    let stylesheet;
    await page.route('**/*.css',route=>route.fulfill({contentType:'text/css',body:stylesheet}));
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      stylesheet=css({top,bottom,left:side,right:side});
      const inside=async target=>{
        const box=await target.boundingBox();
        assert.ok(box&&box.width>=44&&box.height>=44&&box.x>=side-1&&box.x+box.width<=width-side+1&&
          box.y>=top-1&&box.y+box.height<=height-bottom+1,JSON.stringify({width,height,target:String(target),box}));
        return box;
      };
      const visible=async()=>{
        const box=await inside(selected),strip=await inside(tabs);
        assert.ok(box.x>=strip.x-1&&box.x+box.width<=strip.x+strip.width+1,JSON.stringify({width,box,strip}));
        await inside(trigger);await inside(nav);
        assert.ok(await selected.evaluate(el=>{
          const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }));
      };
      await tab('诗词').tap();await check('诗词',['A']);assert.equal(await settings(),'poems');
      await reload('诗词',['A']);await visible();
      await trigger.press('Enter');await menu.waitFor();
      assert.equal(await menu.locator('[aria-checked=true]').textContent(),'诗词');
      await page.keyboard.press('End');await inside(item(far));
      assert.ok(await item(far).evaluate(el=>el===document.activeElement));
      await page.keyboard.press('Enter');await menu.waitFor({state:'detached'});
      assert.ok(await trigger.evaluate(el=>el===document.activeElement));
      await check(far,['C']);assert.equal(await settings(),'local');
      await reload(far,['C']);await visible();
      assert.ok(await tabs.evaluate(el=>el.scrollLeft>0));
    }
    await page.locator('.bottom-nav [aria-label="我的"]').tap();await page.locator('.my-page').waitFor();
    await back();await check(far,['C']);

    const hidden=async()=>{
      await page.locator('.shelf-search-button').press('Shift+Enter');await query.fill('山');
      await trigger.tap();await item('隐藏组').tap();await menu.waitFor({state:'detached'});
      assert.equal(await page.locator('#shelf-filter-group').textContent(),'隐藏组');
      await check(far,['D']);assert.equal(await settings(),'local');
    };
    await hidden();await back();await query.waitFor({state:'detached'});await check(far,['C']);
    await hidden();await reload(far,['C']);assert.equal(await query.count(),0);

    // An imported layout can reference a group absent from the current library.
    await settings({shelfSelectedGroupId:'missing'},groups);await reload('全部',all);
    const noAll=groups.map(g=>g.id==='legado-group--1'?{...g,show:false}:g);
    await settings({shelfSelectedGroupId:'missing'},noAll);await reload('诗词',['A']);
    assert.equal(await tab('全部').count(),0);
    await settings({shelfSelectedGroupId:'private'},groups.map(g=>({...g,show:false})));
    await reload('全部',all);assert.equal(await tabs.getByRole('tab').count(),1);

    await settings({shelfSelectedGroupId:'全部'},groups);await reload('全部',all);
    await tab(far).tap();await check(far,['C']);assert.equal(await settings(),'local');
    await settings({startRecentReading:true});
    await page.reload();
    const reader=page.locator('.reader');
    assert.equal(await reader.locator('.chapter-body p').first().textContent(),'续读正文D');
    await back();await reader.waitFor({state:'detached'});await check(far,['C']);
    await settings({startRecentReading:false});await reload(far,['C']);

    await layout('分组样式','folder');
    const folder=page.locator('[data-shelf-group=poems]');
    const folderRoot=async()=>{
      await page.reload();await folder.waitFor();
      assert.equal(await page.locator('.shelf-folder-title').textContent(),'书架');
      assert.equal(await tabs.count(),0);assert.deepEqual(await cards(),all);
      assert.equal(await settings(),'local');
    };
    await folderRoot();await folder.tap();await button('返回书架文件夹').waitFor();
    assert.deepEqual(await cards(),['A']);await back();await folder.waitFor();
    await folder.tap();await button('返回书架文件夹').waitFor();await folderRoot();
    await layout('分组样式','tabs');await reload(far,['C']);

    await tabs.locator('[role=tab]').evaluateAll(nodes=>{
      for(const name of ['游记','诗词','全部','游记'])nodes.find(node=>node.textContent===name).click();
    });
    await check('游记',['B']);assert.equal(await settings(),'travel');
    await reload('游记',['B']);
    await manage(async()=>{
      await edit('游记').tap();await manager.getByLabel('分组名称',{exact:true}).fill(renamed);
      await manager.getByRole('button',{name:'保存',exact:true}).tap();await edit(renamed).waitFor();
      await row(renamed).getByRole('button',{name:'上移'}).tap();
      await manager.locator('.book-group-row').nth(1).filter({hasText:renamed}).waitFor();
    });
    await reload(renamed,['B']);assert.equal(await settings(),'travel');
    assert.equal(await tabs.locator('[role=tab]').nth(1).textContent(),renamed);
    await manage(async()=>{
      await row(renamed).getByLabel('显示',{exact:true}).click();
      await tabs.locator('button').filter({hasText:renamed}).waitFor({state:'detached'});
    });
    await reload('全部',all);assert.equal(await tab(renamed).count(),0);
    await tab('诗词').press('Enter');await check('诗词',['A']);
    await manage(async()=>{
      await row('诗词').getByRole('button',{name:'删除'}).tap();await edit('诗词').waitFor({state:'detached'});
    });
    await reload('全部',all);assert.equal(await tab('诗词').count(),0);
    await layout('隐藏空分组',false);await tab('空组').tap();await check('空组',[]);
    assert.equal(await settings(),'empty');
    await reload('空组',[]);await layout('隐藏空分组',true);
    await check('全部',all);assert.equal(await settings(),'全部');
    await reload('全部',all);assert.equal(await tab('空组').count(),0);
    await layout('阅读状态分组',true);await tab('在读').press('Space');await check('在读',['D']);
    assert.equal(await settings(),'在读');
    await reload('在读',['D']);await layout('阅读状态分组',false);
    await check('全部',all);assert.equal(await settings(),'全部');
    await reload('全部',all);assert.equal(await tab('在读').count(),0);
    assert.deepEqual(errors,[]);
    console.log('Shelf selected group:',layouts.length,'layouts, touch, keyboard, safe areas, tab visibility, reload, menu, filter, rapid changes, rename, reorder, fallbacks, folders and resume passed');
  }finally{await page.close();}
};
