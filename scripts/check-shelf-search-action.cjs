const assert=require('node:assert/strict');

module.exports=async function checkShelfSearchAction(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const button=name=>page.getByRole('button',{name,exact:true});
  const action=page.locator('.shelf-search-button'),bar=page.locator('.shelf-filter-bar');
  const input=bar.locator('input[aria-label="筛选书架"]'),clear=bar.getByLabel('清空书架筛选'),close=bar.getByLabel('收起书架筛选');
  const search=page.locator('#search-toolbar input[aria-label="书名或作者"]'),group=page.locator('.shelf-folder-back');
  const panel=page.locator('.bookshelf-config'),toggle=panel.getByLabel('搜索按钮优先打开搜索页面');
  const layout=async()=>{await button('更多选项').tap();await button('书架布局').tap();await panel.waitFor();};
  const confirm=async()=>{await panel.locator('footer button').tap();await panel.waitFor({state:'detached'});};
  const label='测试长分组名称'.repeat(12),enter=()=>page.locator('[data-shelf-group=sample]').tap();
  const cards=()=>page.locator('.bookshelf [data-book-id]').evaluateAll(nodes=>nodes.map(el=>el.dataset.bookId).sort());
  const hold=async target=>{
    await action.hover();await page.mouse.down();
    try{await target.waitFor();}finally{await page.mouse.up();}
  };
  const returnFromSearch=async query=>{
    await search.waitFor();assert.equal(await search.inputValue(),query);
    await page.getByRole('dialog',{name:'搜索',exact:true}).getByLabel('关闭',{exact:true}).tap();
    await search.waitFor({state:'detached'});await group.waitFor();
  };
  try{
    await page.goto(origin);await button('搜索书籍').waitFor();page.setDefaultTimeout(8500);
    await page.evaluate(async label=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['settings','books'],'readwrite'),prefs=tx.objectStore('settings');
      prefs.put({startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',layout:'list',showShelfStatus:false},'reader');
      prefs.put([{id:'sample',name:label,order:0,show:true,enableRefresh:true}],'bookGroups');
      for(const [id,name] of [['A','青山'],['B','流水'],['C','组外青山']]){
        tx.objectStore('books').put({id,name,author:'作者',kind:'txt',groups:id==='C'?[]:['sample'],chapter:0,offset:0,
          lastRead:0,added:1,finished:false,bookmarks:[],note:'',chapters:[{title:'示例章',content:'正文'}]},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    },label);
    await page.reload();await enter();await group.waitFor();
    assert.equal(await group.locator('span').textContent(),label);
    assert.equal(await action.getAttribute('aria-label'),'搜索书籍');
    assert.equal(await action.getAttribute('aria-keyshortcuts'),'Shift+Enter');
    await action.tap();await returnFromSearch('');
    await hold(input);assert.equal(await search.count(),0);
    await input.fill('  青山  ');await input.press('Enter');await returnFromSearch('青山');
    assert.deepEqual(await cards(),['A']);
    await page.evaluate(()=>window.dispatchEvent(new Event('legado-back',{cancelable:true})));
    await bar.waitFor({state:'detached'});assert.deepEqual(await cards(),['A','B']);
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      const inside=async target=>{
        const box=await target.boundingBox();
        assert.ok(box&&box.width>=44&&box.height>=44&&box.x>=side-1&&box.x+box.width<=width-side+1&&
          box.y>=top-1&&box.y+box.height<=height-bottom+1,JSON.stringify({width,height,box,target:String(target)}));
        return box;
      };
      const title=await inside(group),icon=await inside(action);
      assert.ok(title.x+title.width<=icon.x+1);
      await action.press('Shift+Enter');await input.waitFor();
      assert.ok(await input.evaluate(el=>el===document.activeElement));
      await input.fill('青山');assert.deepEqual(await cards(),['A']);
      await inside(input);await inside(clear);await inside(close);
      assert.ok(await bar.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await clear.tap();assert.equal(await input.inputValue(),'');assert.deepEqual(await cards(),['A','B']);
      await input.press('Escape');await bar.waitFor({state:'detached'});
      assert.ok(await action.evaluate(el=>el===document.activeElement));await group.waitFor();
      await layout();assert.ok(await toggle.isChecked());
      const row=toggle.locator('..');
      await row.evaluate(el=>el.scrollIntoView({block:'center'}));await inside(row);
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await confirm();await style.evaluate(el=>el.remove());
    }
    await layout();await toggle.locator('..').tap();assert.equal(await toggle.isChecked(),false);
    await panel.getByLabel('书架统计').check();await panel.getByRole('radio',{name:'紧凑列表',exact:true}).check();
    await confirm();await page.reload();await enter();await page.locator('.bookshelf.compact').waitFor();
    assert.equal(await action.getAttribute('aria-label'),'筛选书架');
    const stats=page.locator('.shelf-tools input[aria-label="筛选书架"]');
    await stats.fill('流水');await action.tap();await input.waitFor();
    assert.equal(await page.locator('input[aria-label="筛选书架"]').count(),1);
    assert.equal(await input.inputValue(),'流水');
    await hold(search);await returnFromSearch('流水');
    assert.equal(await input.inputValue(),'流水');assert.deepEqual(await cards(),['B']);
    await close.tap();await stats.waitFor();assert.equal(await stats.inputValue(),'');
    assert.deepEqual(await cards(),['A','B']);assert.deepEqual(errors,[]);
    console.log('Shelf search action:',layouts.length,'layouts, safe areas, long group, touch, hold, keyboard, filter, clear, back, prefill, swap and reload passed');
  }finally{await page.close();}
};
