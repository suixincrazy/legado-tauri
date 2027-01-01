const assert=require('node:assert/strict');

module.exports=async function checkShelfUpdateTime(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const panel=page.locator('.bookshelf-config'),toggle=panel.getByLabel('显示上次更新时间');
  const button=name=>page.getByRole('button',{name,exact:true});
  const radio=name=>panel.getByRole('radio',{name,exact:true});
  const open=async()=>{await button('更多选项').tap();await button('书架布局').tap();};
  const close=async()=>{await panel.locator('footer button').tap();await panel.waitFor({state:'detached'});};
  const shelf=page.locator('.bookshelf'),times=shelf.locator('time'),card=shelf.locator('[data-book-id=A]');
  const now=Date.UTC(2027,0,1);
  const fit=async(width,height,side)=>{
    assert.deepEqual(await times.allTextContents(),['59分钟前','2小时后']);
    for(const time of await times.all()){
      const bounds=await time.evaluate(el=>{
        const box=node=>node.getBoundingClientRect();
        const row=el.parentElement,book=el.closest('.book-open');
        const label=box(el),byline=box(row.querySelector('.shelf-byline')),area=box(row),button=box(book);
        return {width:button.width,height:button.height,left:button.left,right:button.right,
          aligned:Math.abs(label.right-area.right)<1&&label.left>=area.left-1&&label.bottom<=area.bottom+1,
          visible:el.scrollWidth<=el.clientWidth+1&&row.scrollWidth<=row.clientWidth+1&&
            (byline.right<=label.left+1||byline.bottom<=label.top+1),
          described:book.getAttribute('aria-describedby').split(' ').includes(el.id)&&
            el.getAttribute('aria-label')==='上次更新：'+el.textContent};
      });
      assert.ok(bounds.width>=44&&bounds.height>=44&&bounds.left>=side-1&&bounds.right<=width-side+1&&
        bounds.aligned&&bounds.visible&&bounds.described,JSON.stringify({width,height,bounds}));
    }
  };
  try{
    await page.clock.setFixedTime(now);
    await page.goto(origin);await button('搜索书籍').waitFor();page.setDefaultTimeout(8500);
    await page.evaluate(async now=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['books','settings'],'readwrite');
      tx.objectStore('settings').put({startPage:'books',welcomeShowTime:0,shelfSort:'name',layout:'list',shelfListColumns:4,
        shelfShowIntro:true,shelfShowTags:true,shelfProgress:2},'reader');
      for(const [id,kind,time] of [['A','online',now-3540000],['B','online',now+7200000],['C','txt',now],['D','epub',now],['E','online',0]]){
        tx.objectStore('books').put({id,name:id+'示例书',author:'很长的作者名称'.repeat(6),kind,chapter:0,offset:.25,
          latestChapterTime:time,hasNewChapters:id==='A',finished:false,lastRead:0,added:1,bookmarks:[],note:'',
          userTags:'科幻',intro:'简介',chapters:[{title:'示例章节'.repeat(12),content:'正文'},{title:'新章'}]},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    },now);
    await page.reload();await card.waitFor();assert.equal(await times.count(),0);
    await open();assert.equal(await toggle.isChecked(),false);await toggle.check();
    await panel.getByLabel('显示最新章节').uncheck();
    assert.equal(await shelf.locator('.shelf-latest').count(),0);
    assert.equal(await card.locator('time').getAttribute('datetime'),new Date(now-3540000).toISOString());
    assert.equal(await card.locator('.shelf-unread').getAttribute('aria-label'),'有新章节，未读 1 章');
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await radio('列表').check();await fit(width,height,side);
      const row=toggle.locator('..');
      await row.evaluate(el=>el.scrollIntoView({block:'center'}));
      const r=await row.boundingBox();
      assert.ok(r.width>=44&&r.height>=44&&r.x>=side-1&&r.x+r.width<=width-side+1&&
        r.y>=top-1&&r.y+r.height<=height-bottom+1,JSON.stringify({width,height,r}));
      await row.tap();assert.equal(await times.count(),0);
      await toggle.press('Space');await card.locator('time').waitFor();
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await radio('三列').check();assert.equal(await times.count(),0);
      await radio('紧凑列表').check();await fit(width,height,side);
      await style.evaluate(el=>el.remove());
    }
    await close();await page.reload();await shelf.locator('.shelf-author time').first().waitFor();
    assert.deepEqual(await times.allTextContents(),['59分钟前','2小时后']);
    await page.clock.setFixedTime(now+60000);
    await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
    await card.locator('time').filter({hasText:'1小时前'}).waitFor();
    await button('阅读 A示例书').tap();await page.locator('.reader .chapter-body p').filter({hasText:'正文'}).waitFor();
    await page.clock.setFixedTime(now+3660000);
    await page.evaluate(()=>window.dispatchEvent(new Event('legado-back',{cancelable:true})));
    await page.locator('.reader').waitFor({state:'detached'});
    await card.locator('time').filter({hasText:'2小时前'}).waitFor();
    assert.equal(await card.locator('.shelf-unread svg').count(),0);
    assert.deepEqual(errors,[]);
    console.log('Shelf update time:',layouts.length,'layouts, touch, keyboard, long text, accessible labels, grid, reload, resume and reading passed');
  }finally{await page.close();}
};
