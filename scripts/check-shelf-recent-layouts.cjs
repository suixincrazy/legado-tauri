const assert=require('node:assert/strict');

module.exports=async function checkShelfRecent(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const button=name=>page.getByRole('button',{name,exact:true});
  const panel=page.locator('.bookshelf-config'),header=page.locator('.shelf-header'),recent=page.locator('.shelf-recent');
  const toggle=name=>panel.getByRole('checkbox',{name,exact:true});
  const configure=async()=>{await button('更多选项').click();await button('书架布局').click();await panel.waitFor();};
  const confirm=async()=>{await panel.locator('footer button').click();await panel.waitFor({state:'detached'});};
  const search=page.getByLabel('筛选书架'),main=page.locator('main.main-content');
  const stats=header.locator('.shelf-tools span'),label='同名示例'.repeat(24),chapter='续读的第二章'.repeat(20);
  const back=async()=>page.evaluate(()=>window.dispatchEvent(new Event('legado-back',{cancelable:true})));
  try{
    await page.goto(origin);await button('搜索书籍').waitFor();page.setDefaultTimeout(8000);
    await page.evaluate(async({label,chapter})=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['settings','books'],'readwrite'),settings=tx.objectStore('settings');
      settings.put({welcomeShowTime:0,startPage:'books',layout:'list',readingRecordEnabled:false,pageMode:'scroll'},'reader');
      settings.put([{id:'group',name:'分组',show:true,enableRefresh:true,order:0}],'bookGroups');
      for(let i=0;i<18;i++){
        const id='recent-'+i;
        tx.objectStore('books').put({id,name:i<2?label:'样本'+i,author:'公开作者',kind:'txt',groups:i===1?[]:['group'],
          added:i+1,lastRead:i===0?100:50-i,pinned:i===0,chapter:i===1?1:0,offset:0,finished:false,bookmarks:[],note:'',
          chapters:[{title:'第一章',content:'首章正文'},{title:i===1?chapter:'另一章',content:i===1?'续读副本的正文':'另一个副本'},{title:'结尾'}]},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    },{label,chapter});
    await page.reload();await page.locator('[data-book-id="recent-0"]').waitFor();
    assert.equal(await header.count(),0);
    await configure();assert.equal(await toggle('书架统计').isChecked(),false);
    await toggle('最近阅读').check();await confirm();await recent.waitFor();assert.equal(await search.count(),0);
    await page.reload();await recent.waitFor();
    assert.equal(await recent.getAttribute('aria-label'),'继续阅读 '+label+'，'+chapter+'，50%');
    await page.getByRole('tab',{name:'分组',exact:true}).click();assert.equal(await page.locator('.book').count(),17);
    await configure();await toggle('书架统计').check();await confirm();
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      const inside=async target=>{
        const box=await target.boundingBox();
        assert.ok(box&&box.width>=44&&box.height>=44&&box.x>=side-1&&box.x+box.width<=width-side+1&&box.y>=top-1&&box.y+box.height<=height-bottom+1,
          JSON.stringify({width,height,box,element:await target.evaluate(n=>n.className||n.tagName)}));
      };
      await inside(recent);await inside(search);
      assert.equal(await stats.textContent(),'共 18 本 · 在读 1 本');
      assert.ok(await header.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      for(const key of ['name','chapter']){
        const cell=recent.locator('.shelf-recent-'+key);
        assert.ok(await cell.evaluate(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth&&getComputedStyle(el).textOverflow==='ellipsis'),key+' '+width);
      }
      const y=(await recent.boundingBox()).y;
      assert.ok(await main.evaluate(el=>{el.scrollTop=300;return el.scrollTop>0;}));
      assert.equal((await recent.boundingBox()).y,y);
      await search.fill('不匹配');assert.equal(await page.locator('.book').count(),0);await inside(recent);await search.fill('');
      await configure();
      for(const name of ['最近阅读','书架统计']){
        const item=toggle(name).locator('..');
        await item.evaluate(el=>el.scrollIntoView({block:'center'}));await inside(item);
        assert.ok(await item.evaluate(el=>{
          const box=el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(box.x+12,box.y+box.height/2))
            &&box.bottom<=el.parentElement.querySelector('.shelf-config-columns').getBoundingClientRect().top+1;
        }),'overlap '+name+' '+width);
      }
      await confirm();await style.evaluate(el=>el.remove());
    }

    const body=page.locator('.reader .chapter-body'),detail=page.locator('.book-detail-page');
    const checkReader=async()=>{
      // The title and end marker can render before the asynchronous text processing finishes.
      const paragraph=body.locator('p');
      await paragraph.waitFor();
      assert.equal(await body.locator('h1').textContent(),chapter);
      assert.equal(await paragraph.textContent(),'续读副本的正文');
    };
    await search.fill('不匹配');await recent.focus();await page.keyboard.press('Enter');
    await checkReader();
    await back();await page.locator('.reader').waitFor({state:'detached'});
    assert.equal(await search.inputValue(),'不匹配');
    assert.equal(await page.locator('[role=tab][aria-selected=true]').textContent(),'分组');
    await configure();await toggle('书架统计').uncheck();
    await panel.getByLabel('分组样式').selectOption('folder');await confirm();
    await page.locator('[data-shelf-group="group"]').tap();
    assert.equal(await page.locator('.book').count(),17);assert.equal(await search.count(),0);
    await recent.tap();await checkReader();
    await back();await page.locator('.reader').waitFor({state:'detached'});
    const box=await recent.boundingBox();assert.ok(box);
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.down();
    try{await detail.waitFor();}finally{await page.mouse.up();}
    assert.equal(await page.locator('.reader').count(),0);
    assert.ok((await detail.locator('.detail-metadata').textContent()).includes(chapter));
    await button('移出书架').click();
    await page.getByRole('dialog',{name:'移出书架',exact:true}).getByRole('button',{name:'确定'}).click();
    await detail.waitFor({state:'detached'});
    assert.equal(await recent.getAttribute('aria-label'),'继续阅读 '+label+'，第一章，0%');
    await button('返回书架文件夹').click();await page.locator('[data-shelf-group="group"]').waitFor();
    await page.reload();await recent.waitFor();
    assert.equal(await search.count(),0);assert.equal(await recent.locator('.shelf-recent-chapter').textContent(),'第一章');
    assert.deepEqual(errors,[]);
  }finally{await page.close();}
};
