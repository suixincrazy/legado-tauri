const assert=require('node:assert/strict');

module.exports=async function checkShelfMoreInfo(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const panel=page.locator('.bookshelf-config'),toggle=panel.getByLabel('显示更多信息',{exact:true}),row=toggle.locator('..');
  const compact=panel.getByLabel('精简详情',{exact:true}),radio=name=>panel.getByRole('radio',{name,exact:true});
  const button=name=>page.getByRole('button',{name,exact:true});
  const open=async()=>{await button('更多选项').tap();await button('书架布局').tap();await panel.waitFor();};
  const close=async()=>{await panel.locator('footer button').tap();await panel.waitFor({state:'detached'});};
  const card=page.locator('.bookshelf [data-book-id=A] .book-open'),extras=card.locator('.shelf-latest,time,.shelf-tags,.shelf-intro');
  const checkOptions=async(more)=>{
    for(const name of ['显示最新章节','显示标签','显示书籍简介','简介显示在书卡下方','封面垂直居中']){
      const option=panel.getByLabel(name,{exact:true});
      if(more)assert.ok(await option.isChecked(),name);
      else assert.equal(await option.count(),0,name);
    }
    assert.ok(await panel.getByLabel('显示上次更新时间').isChecked());
  };
  const checkList=async(more,side=0)=>{
    await card.locator('time').waitFor({state:more?'visible':'detached'});
    assert.equal(await card.locator('.shelf-author .shelf-byline').textContent(),'作者甲');
    assert.ok(await card.getByText('当前章',{exact:true}).isVisible());
    const progressRow=card.locator('.book-meta p').filter({hasText:more?'最新章':'当前章'});
    assert.equal(await progressRow.locator('small').textContent(),'8%');
    assert.equal(await card.locator('h2 .shelf-unread').getAttribute('aria-label'),'有新章节，未读 2 章');
    assert.ok(await card.locator('.shelf-progress').isVisible());
    assert.equal((await card.locator('.shelf-cover>.cover').boundingBox()).width,96);
    const bounds=await card.evaluate(el=>{
      const r=el.getBoundingClientRect(),ids=(el.getAttribute('aria-describedby')||'').split(' ').filter(Boolean);
      return {left:r.left,right:innerWidth-r.right,width:r.width,height:r.height,fits:el.scrollWidth<=el.clientWidth+1,
        described:ids.every(id=>el.contains(document.getElementById(id)))&&
          [...el.querySelectorAll('.shelf-unread,time,.shelf-tags,.shelf-intro')].every(node=>ids.includes(node.id))};
    });
    assert.ok(bounds.left>=side-1&&bounds.right>=side-1&&bounds.width>=44&&bounds.height>=44&&bounds.fits&&bounds.described,
      JSON.stringify({side,bounds}));
    if(more){
      assert.equal(await card.locator('.shelf-latest').textContent(),'最新章');
      assert.match(await card.locator('.shelf-tags').textContent(),/科幻/);
      assert.equal(await card.locator(':scope>.shelf-intro').textContent(),'公开简介');
    }else assert.equal(await extras.count(),0);
  };
  try{
    await page.goto(origin);await button('搜索书籍').waitFor();page.setDefaultTimeout(8500);
    await page.evaluate(async()=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['books','settings'],'readwrite');
      tx.objectStore('settings').put({startPage:'books',welcomeShowTime:0,layout:'list',shelfListCoverWidth:96,
        shelfShowTags:true,shelfShowIntro:true,shelfIntroBelow:true,shelfProgress:2,shelfUpdateTime:true},'reader');
      tx.objectStore('books').put({id:'A',name:'示例书',author:'作者甲',kind:'online',chapter:0,offset:.25,
        latestChapterTime:Date.now()-60000,hasNewChapters:true,finished:false,lastRead:0,added:1,bookmarks:[],note:'',
        userTags:'科幻',intro:'公开简介',chapters:[{title:'当前章',content:'正文'},{title:'中间章'},{title:'最新章'}]},'A');
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    });
    await page.reload();await checkList(true);await open();assert.ok(await toggle.isChecked());
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await row.evaluate(el=>el.scrollIntoView({block:'center'}));
      const rect=await row.boundingBox();
      assert.ok(rect.width>=44&&rect.height>=44&&rect.x>=side-1&&rect.x+rect.width<=width-side+1&&
        rect.y>=top-1&&rect.y+rect.height<=height-bottom+1&&await row.evaluate(el=>{
          const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }),JSON.stringify({width,height,rect}));
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await row.tap();assert.ok(!await toggle.isChecked());await checkOptions(false);await checkList(false,side);
      await toggle.press('Space');assert.ok(await toggle.isChecked());await checkOptions(true);await checkList(true,side);
      await style.evaluate(el=>el.remove());
    }
    await toggle.uncheck();await compact.check();
    assert.match(await panel.locator('#shelf-more-info-hint').textContent(),/精简详情/);
    assert.ok(!await toggle.isChecked());
    assert.match(await card.locator('.shelf-byline').textContent(),/作者甲[•·]2章未读/);
    assert.doesNotMatch(await card.textContent(),/当前章/);assert.equal(await extras.count(),0);
    await compact.uncheck();assert.ok(!await toggle.isChecked());await checkList(false);
    await radio('紧凑列表').check();assert.equal(await toggle.count(),0);
    assert.match(await card.locator('.shelf-author').textContent(),/当前章/);
    assert.equal(await card.locator('.shelf-latest').textContent(),'最新章');
    assert.ok(await card.locator('time').isVisible());
    await radio('三列').check();assert.equal(await toggle.count(),0);
    assert.equal(await card.locator('.shelf-cover .shelf-unread').textContent(),'2');
    assert.equal(await extras.count(),0);
    await radio('列表').check();assert.ok(!await toggle.isChecked());await checkList(false);
    await close();await page.reload();await card.waitFor();await checkList(false);
    await open();assert.ok(!await toggle.isChecked());await toggle.check();await checkList(true);
    await close();await page.reload();await checkList(true);
    assert.deepEqual(errors,[]);
    console.log('Shelf more info:',layouts.length,'layouts, safe areas, touch, keyboard, metadata, compact details, compact list, grid and reload passed');
  }finally{await page.close();}
};
