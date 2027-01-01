const assert=require('node:assert/strict');

module.exports=async function checkShelfUpdateBadge(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const panel=page.locator('.bookshelf-config'),toggle=panel.getByLabel('显示新章节更新标志');
  const master=panel.getByLabel('显示未读角标'),radio=name=>panel.getByRole('radio',{name,exact:true});
  const button=name=>page.getByRole('button',{name,exact:true});
  const open=async()=>{await button('更多选项').tap();await button('书架布局').tap();};
  const close=async()=>{await panel.locator('footer button').tap();await panel.waitFor({state:'detached'});};
  const card=page.locator('.bookshelf [data-book-id="updated"]'),badge=card.locator('.shelf-unread');
  const mark=badge.locator('svg'),icons=page.locator('.bookshelf .shelf-unread svg');
  try{
    await page.goto(origin);await button('搜索书籍').waitFor();page.setDefaultTimeout(8500);
    await page.evaluate(async()=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['books','settings'],'readwrite');
      tx.objectStore('settings').put({startPage:'books',welcomeShowTime:0,shelfSort:'name',layout:'list',shelfShowBookType:true,
        shelfShowTags:true,shelfShowIntro:true,shelfListColumns:3,shelfColumns:6},'reader');
      for(const [id,name,chapter,finished] of [['updated','A长书名'.repeat(10),0,false],['unread','B',0,false],
        ['last','C',128,false],['done','D',0,true]]){
        tx.objectStore('books').put({id,name,kind:'online',author:'示例作者',userTags:'科幻',intro:'公开简介',sourceUrl:'https://absent.example',
          chapter,finished,hasNewChapters:id!=='unread',offset:0,lastRead:0,added:1,bookmarks:[],note:'',
          chapters:Array.from({length:129},(_,i)=>({title:'示例章'+i}))},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    });
    await page.reload();await mark.waitFor();
    assert.equal(await icons.count(),1);
    assert.deepEqual(await page.locator('.shelf-unread').allTextContents(),['128','128']);
    assert.equal(await badge.getAttribute('aria-label'),'有新章节，未读 128 章');
    assert.deepEqual(await card.locator('.book-open').evaluate(el=>el.getAttribute('aria-describedby').split(' ')
      .map(id=>document.getElementById(id).className)),['shelf-tags','shelf-intro','shelf-unread']);
    await card.locator('.book-open').tap();await page.locator('.reader [role=alert]').waitFor();
    await page.evaluate(()=>window.dispatchEvent(new Event('legado-back',{cancelable:true})));
    await page.locator('.reader').waitFor({state:'detached'});
    await mark.waitFor();await open();assert.ok(await toggle.isChecked());
    await toggle.uncheck();await close();await page.reload();await badge.waitFor();
    assert.equal(await icons.count(),0);assert.equal(await badge.textContent(),'128');
    await open();assert.ok(!await toggle.isChecked());await toggle.check();
    await master.uncheck();assert.ok(await toggle.isChecked());assert.equal(await page.locator('.shelf-unread').count(),0);
    await master.check();
    const fit=async(grid,width,height)=>assert.ok(await card.evaluate((el,grid)=>{
      const box=selector=>el.querySelector(selector).getBoundingClientRect();
      const bounds=box('.book-open'),host=box(grid?'.shelf-cover':'.book-meta h2');
      const type=box('.shelf-book-type'),badge=box('.shelf-unread'),icon=box('.shelf-unread svg');
      const range=document.createRange();range.selectNodeContents(el.querySelector('.shelf-unread').lastChild);
      const number=range.getBoundingClientRect();
      const inside=(a,b)=>a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1;
      return bounds.width>=44&&bounds.height>=44&&inside(badge,host)&&inside(icon,badge)&&inside(number,badge)&&
        icon.width===12&&icon.right<=number.left+1&&badge.right<=bounds.right+1&&
        (grid?type.right<=badge.left+1||type.top>=badge.bottom-1:box('.shelf-book-name').right<=badge.left+1);
    },grid),'Badge bounds at '+width+'×'+height+' grid='+grid);
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      const row=toggle.locator('..');
      await row.evaluate(el=>el.scrollIntoView({block:'center'}));
      const r=await row.boundingBox();
      assert.ok(r.width>=44&&r.height>=44&&r.x>=side-1&&r.x+r.width<=width-side+1&&
        r.y>=top-1&&r.y+r.height<=height-bottom+1,JSON.stringify({width,height,r}));
      await row.tap();assert.ok(!await toggle.isChecked());assert.equal(await icons.count(),0);
      await toggle.press('Space');await mark.waitFor();
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await radio('列表').check();await fit(false,width,height);
      await radio('紧凑列表').check();await fit(false,width,height);
      await radio('六列').check();await radio('显示').check();await fit(true,width,height);
      await radio('覆盖').check();
      const immersive=panel.getByLabel('沉浸网格',{exact:true});
      await immersive.uncheck();await fit(true,width,height);
      await immersive.check();await fit(true,width,height);
      await radio('隐藏').check();await fit(true,width,height);
      await style.evaluate(el=>el.remove());
    }
    await close();await page.reload();await mark.waitFor();
    assert.equal(await icons.count(),1);assert.deepEqual(errors,[]);
    console.log('Shelf new chapters:',layouts.length,'layouts, touch, keyboard, type, counts, switches, failed opening and reload passed');
  }finally{await page.close();}
};
