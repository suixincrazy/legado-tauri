const assert=require('node:assert/strict');

module.exports=async function checkShelfCompactDetails(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const panel=page.locator('.bookshelf-config'),toggle=panel.getByLabel('精简详情',{exact:true}),row=toggle.locator('..');
  const button=name=>page.getByRole('button',{name,exact:true});
  const radio=name=>panel.getByRole('radio',{name,exact:true});
  const open=async()=>{await button('更多选项').tap();await button('书架布局').tap();await panel.waitFor();};
  const close=async()=>{await panel.locator('footer button').tap();await panel.waitFor({state:'detached'});};
  const shelf=page.locator('.bookshelf'),card=shelf.locator('[data-book-id=A] .book-open');
  const cover=card.locator('.shelf-cover>.cover'),folder=page.locator('.shelf-folders .group-cover').first();
  const widths=async(bookWidth,folderWidth)=>{
    assert.equal((await cover.boundingBox()).width,bookWidth);
    assert.equal((await folder.boundingBox()).width,folderWidth);
  };
  const full=async()=>{
    await card.locator(':scope>.shelf-intro').waitFor();
    assert.equal(await card.locator('.shelf-intro').textContent(),'公开简介');
    assert.match(await card.locator('.shelf-tags').textContent(),/科幻/);
    assert.equal(await card.locator('.shelf-latest').textContent(),'最新章');
    assert.equal(await card.locator('h2 .shelf-unread').textContent(),'2');
    assert.match(await card.locator('.book-meta').textContent(),/当前章/);
  };
  const compact=async(width,side)=>{
    await card.locator('.shelf-author').filter({hasText:/2\s*章未读/}).waitFor();
    const cards=await shelf.locator('.book-open').evaluateAll(nodes=>nodes.map(el=>{
      const row=el.querySelector('.shelf-author'),r=row.getBoundingClientRect(),b=el.getBoundingClientRect();
      const ids=(el.getAttribute('aria-describedby')||'').split(' ').filter(Boolean);
      return {author:row.textContent.replace(/\s/g,''),x:b.x,right:b.right,w:b.width,h:b.height,
        oneLine:r.height<=parseFloat(getComputedStyle(row).lineHeight)+1&&row.scrollWidth<=row.clientWidth+1,
        inside:r.x>=b.x&&r.right<=b.right+1&&el.scrollWidth<=el.clientWidth+1,
        details:!!el.querySelector('.shelf-tags,.shelf-intro,.shelf-latest')||el.textContent.includes('当前章'),
        progress:!!el.querySelector('.shelf-progress'),described:ids.every(id=>el.contains(document.getElementById(id)))};
    }));
    assert.equal(cards.length,2);assert.match(cards[0].author,/作者甲[•·]2章未读/);
    for(const c of cards)assert.ok(c.author.includes('2章未读')&&c.oneLine&&c.inside&&c.x>=side-1&&
      c.right<=width-side+1&&c.w>=44&&c.h>=44&&!c.details&&c.progress&&c.described,JSON.stringify({width,c}));
  };
  try{
    await page.goto(origin);await button('搜索书籍').waitFor();page.setDefaultTimeout(8500);
    await page.evaluate(async()=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['books','settings'],'readwrite'),settings=tx.objectStore('settings');
      settings.put({startPage:'books',welcomeShowTime:0,layout:'list',shelfGroupStyle:'folder',shelfSort:'name',
        shelfListColumns:4,shelfShowTags:true,shelfShowIntro:true,shelfIntroBelow:true,shelfProgress:2},'reader');
      settings.put([{id:'g0',name:'公开组',order:0,show:true,enableRefresh:true}],'bookGroups');
      for(const [id,author] of [['A','作者甲'],['B','很长的作者名称'.repeat(10)]]){
        tx.objectStore('books').put({id,name:id+'示例书',author,kind:'txt',groups:['g0'],chapter:0,offset:.25,
          finished:false,lastRead:0,added:1,bookmarks:[],note:'',userTags:'科幻',intro:'公开简介',
          chapters:[{title:'当前章',content:'正文'},{title:'中间章'},{title:'最新章'}]},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    });
    await page.reload();await full();await open();assert.ok(!await toggle.isChecked());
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
      await widths(66,60);await row.tap();assert.ok(await toggle.isChecked());
      await compact(width,side);await widths(66,60);
      await toggle.press('Space');await full();await widths(66,60);
      await style.evaluate(el=>el.remove());
    }
    const follow=panel.getByLabel('列表封面宽度跟随布局'),slider=panel.getByLabel('列表封面宽度',{exact:true});
    await toggle.press('Space');await radio('紧凑列表').check();
    assert.equal(await toggle.count(),0);await widths(48,48);
    assert.match(await card.locator('.shelf-author').textContent(),/当前章/);
    assert.equal(await card.locator('.shelf-latest').textContent(),'最新章');
    await radio('三列').check();assert.equal(await toggle.count(),0);
    assert.equal(await card.locator('.shelf-author').count(),0);
    assert.equal(await card.locator('.shelf-cover .shelf-unread').textContent(),'2');
    await radio('列表').check();assert.ok(await toggle.isChecked());await widths(66,60);
    await follow.uncheck();await widths(84,84);await slider.press('End');await widths(120,120);
    await close();await page.reload();await card.waitFor();
    await compact(layouts.at(-1)[0],0);await widths(120,120);
    await open();assert.ok(await toggle.isChecked());await toggle.press('Space');await full();await widths(120,120);
    await close();await page.reload();await full();await widths(120,120);
    assert.deepEqual(errors,[]);
    console.log('Shelf compact details:',layouts.length,'layouts, safe areas, touch, keyboard, cover widths, grid, compact list and reload passed');
  }finally{await page.close();}
};
