const assert=require('node:assert/strict');

module.exports=async function checkShelfImmersive(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const panel=page.locator('.bookshelf-config'),books=page.locator('.bookshelf'),folders=page.locator('.shelf-folders');
  const button=name=>page.getByRole('button',{name,exact:true});
  const radio=name=>panel.getByRole('radio',{name,exact:true});
  const toggle=panel.getByLabel('沉浸网格',{exact:true}),row=toggle.locator('..');
  const count=panel.getByLabel('显示分组书籍数量'),countRow=count.locator('..');
  const first=folders.locator('[data-shelf-group=g0]'),empty=folders.locator('[data-shelf-group=g6]');
  const label='打开分组 分组0'+'长名称示例'.repeat(4);
  const checkCount=async value=>{
    const text=value===null?'':value+' 本书';
    assert.equal(await first.getAttribute('aria-label'),label+(text?'，'+text:''));
    if(text)assert.equal(await first.locator('.shelf-folder-count').innerText(),text);
    else assert.equal(await folders.locator('.shelf-folder-count').count(),0);
  };
  const fixed=panel.getByLabel('固定列数'),slider=panel.getByLabel('网格封面宽度');
  const open=async()=>{await button('更多选项').click();await button('书架布局').click();await panel.waitFor();};
  const close=async()=>{await panel.locator('footer button').click();await panel.waitFor({state:'detached'});};
  const resize=async(width,height)=>{
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
  };
  const widthOf=async loc=>(await loc.first().boundingBox()).width;
  const columns=section=>section.evaluate(n=>getComputedStyle(n).gridTemplateColumns.split(' ').length);
  try{
    await page.goto(origin);await button('搜索书籍').waitFor();page.setDefaultTimeout(8000);
    await page.evaluate(async()=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['books','settings'],'readwrite'),settings=tx.objectStore('settings');
      settings.put({startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',shelfMargin:36,shelfProgress:4,
        layout:'grid',shelfColumns:3,shelfGridCoverWidth:80,shelfSort:'name',shelfShowBookType:true,
        shelfFolderLayouts:{portrait:{layout:'grid',columns:2},landscape:{layout:'grid',columns:4}},
        shelfLandscapeLayout:{layout:'grid',columns:5}},'reader');
      settings.put(Array.from({length:8},(_,i)=>({id:'g'+i,name:'分组'+i+'长名称示例'.repeat(4),order:i,show:true,enableRefresh:true})),'bookGroups');
      for(let i=0;i<24;i++){
        const id='demo'+i;
        tx.objectStore('books').put({id,name:'示例书'+i+'长标题'.repeat(6),author:'示例作者',kind:'txt',groups:['g'+(i%6)],
          chapter:1,offset:0,lastRead:i,added:i+1,finished:false,bookmarks:[],note:'',
          chapters:[{title:'第一章',content:'初始正文'},{title:'第二章',content:'续读正文'}]},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    });
    await page.reload();await books.waitFor();
    const cover=books.locator('.shelf-cover'),group=folders.locator('.group-cover');
    assert.equal(await widthOf(cover),80);assert.equal(await widthOf(group),80);
    await open();assert.equal(await toggle.count(),0);
    const shadow=panel.getByLabel('封面阴影',{exact:true}),shadowRow=shadow.locator('..');
    const projection=loc=>loc.first().evaluate(n=>getComputedStyle(n).boxShadow);
    const picture=cover.locator('.cover');
    const layoutState=()=>page.evaluate(()=>['.bookshelf','.shelf-folders'].map(selector=>{
      const section=document.querySelector(selector);
      return {size:[section.scrollWidth,section.clientWidth,section.scrollHeight],
        items:[...section.querySelectorAll('.shelf-cover>.cover,.group-cover,.shelf-book-type,.shelf-unread,.shelf-folder-count')].map(n=>{
          const r=n.getBoundingClientRect();
          return [r.x,r.y,r.width,r.height];
        })};
    }));
    const checkShadow=async enabled=>{
      const projected=await page.evaluate(()=>[...document.querySelectorAll('.shelf-cover>.cover,.shelf-folders>button>.group-cover')]
        .map(n=>getComputedStyle(n).boxShadow!=='none'));
      assert.ok(projected.length>=32&&projected.every(v=>v===enabled));
      assert.equal(await projection(group.locator('.cover')),'none');
    };
    await checkShadow(false);assert.ok(!await shadow.isChecked());
    for(const [width,height,top,side,bottom] of layouts){
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await resize(width,height);
      await shadowRow.evaluate(n=>n.scrollIntoView({block:'center'}));
      const hit=await shadowRow.boundingBox(),before=await layoutState();
      assert.ok(hit.width>=44&&hit.height>=44&&hit.x>=side-1&&hit.x+hit.width<=width-side+1&&
        hit.y>=top-1&&hit.y+hit.height<=height-bottom+1,JSON.stringify({width,hit}));
      await shadowRow.tap();await checkShadow(true);
      assert.deepEqual(await layoutState(),before);
      assert.ok(before.every(r=>r.size[0]<=r.size[1]+1));
      await shadow.press('Space');await checkShadow(false);
      await countRow.evaluate(n=>n.scrollIntoView({block:'center'}));
      const box=await countRow.boundingBox();
      assert.ok(box.width>=44&&box.height>=44&&box.x>=side-1&&box.x+box.width<=width-side+1&&
        box.y>=top-1&&box.y+box.height<=height-bottom+1,JSON.stringify({width,box}));
      assert.ok(await count.isChecked());await checkCount(4);
      await countRow.tap();await checkCount(null);
      assert.equal(await first.locator('.group-cover-composite>.cover').count(),4);
      assert.equal(await empty.locator('.shelf-folder-empty').innerText(),'空分组');
      await count.press('Space');await checkCount(4);
      await style.evaluate(n=>n.remove());
    }
    await resize(390,844);
    await radio('列表').check();await shadow.check();await checkShadow(true);
    assert.ok(await picture.first().evaluate(n=>getComputedStyle(n.closest('.book-open')).overflow==='visible'));
    await radio('紧凑列表').check();await checkShadow(true);
    await shadow.uncheck();await checkShadow(false);
    await radio('三列').check();await shadow.check();
    await radio('覆盖').check();assert.ok(!await toggle.isChecked());
    await row.evaluate(n=>n.scrollIntoView({block:'center'}));await row.tap();
    assert.ok(await toggle.isChecked());assert.equal(await slider.count(),0);
    await close();await page.reload();await books.waitFor();

    for(const [width,height,top,side,bottom] of layouts){
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await resize(width,height);await open();
      await row.evaluate(n=>n.scrollIntoView({block:'center'}));
      const box=await row.boundingBox();
      assert.ok(await toggle.isChecked()&&box.width>=44&&box.height>=44&&box.x>=side-1&&box.x+box.width<=width-side+1&&
        box.y>=top-1&&box.y+box.height<=height-bottom+1&&await row.evaluate(n=>{
          const b=n.getBoundingClientRect();return n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
        }),JSON.stringify({width,box}));
      assert.ok(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+1));await close();
      assert.notEqual(await projection(books.locator('.book-open')),'none');
      assert.notEqual(await projection(folders.locator(':scope>button')),'none');
      assert.equal(await projection(picture),'none');assert.equal(await projection(group),'none');
      const sizes=await page.evaluate(()=>['.shelf-folders','.bookshelf'].map(selector=>{
        const n=document.querySelector(selector),cols=getComputedStyle(n).gridTemplateColumns.split(' ').length;
        const rect=el=>el.getBoundingClientRect();
        const buttons=[...n.querySelectorAll('.book-open,:scope>button')];
        const covers=buttons.map(b=>b.querySelector('.shelf-cover>.cover,.group-cover'));
        const rects=covers.map(rect);
        return {cols,available:n.parentElement.clientWidth,overflow:n.scrollWidth-n.clientWidth,left:rects[0].left,right:rects[cols-1].right,
          hGap:rects[1].left-rects[0].right,vGap:rects[cols].top-rects[0].bottom,
          first:rects[0].top,last:rects.at(-1).bottom,
          fit:buttons.every((b,i)=>{
            const t=rect(b),c=rects[i],info=rect(b.querySelector('h2,.shelf-folder-info'));
            return t.width>=44&&t.height>=44&&Math.abs(t.width-c.width)<1&&Math.abs(t.height-c.height)<1&&
              getComputedStyle(covers[i]).borderRadius==='0px'&&info.top>=c.top-1&&info.bottom<=c.bottom+1;
          })};
      }));
      assert.deepEqual(sizes.map(s=>s.cols),width>height?[4,5]:[2,3]);
      assert.ok(sizes.every(s=>s.fit&&s.overflow<=1&&Math.abs(s.left-side)<1&&Math.abs(s.right-s.available+side)<1&&
        Math.abs(s.hGap-1)<.1&&Math.abs(s.vGap-1)<.1)&&Math.abs(sizes[1].first-sizes[0].last-1)<.1,JSON.stringify({width,sizes}));
      assert.equal(await books.locator('.shelf-progress>span').first().evaluate(n=>n.style.width),'50%');
      await style.evaluate(el=>el.remove());
    }

    await resize(390,844);await folders.locator('[data-shelf-group=g0]').tap();
    await button('返回书架文件夹').waitFor();
    const filled=async(node,cols)=>((await node.evaluate(n=>n.parentElement.clientWidth))+1)/cols-1;
    assert.notEqual(await projection(books.locator('.book-open')),'none');
    assert.equal(await cover.count(),4);assert.ok(Math.abs(await widthOf(cover)-await filled(books,3))<1);
    await button('返回书架文件夹').tap();await open();
    await shadow.uncheck();
    assert.equal(await projection(books.locator('.book-open')),'none');
    assert.equal(await projection(folders.locator(':scope>button')),'none');
    await shadow.check();
    await radio('显示').check();assert.equal(await toggle.count(),0);assert.equal(await widthOf(cover),80);
    assert.equal(await books.evaluate(n=>getComputedStyle(n).paddingLeft),'36px');
    await radio('隐藏').check();assert.ok(await toggle.isChecked());
    assert.equal(await books.locator('h2').first().isVisible(),false);
    assert.equal(await folders.locator('.shelf-folder-name').first().isVisible(),false);
    assert.ok(await folders.locator('.shelf-folder-count').first().isVisible());
    const frame=await first.boundingBox();
    await count.uncheck();await checkCount(null);
    assert.equal(await first.locator('.shelf-folder-info').count(),0);
    assert.deepEqual(await first.boundingBox(),frame);
    assert.equal(await empty.locator('.shelf-folder-empty').innerText(),'空分组');
    await count.check();
    await fixed.press('Space');assert.equal(await slider.inputValue(),'80');
    assert.equal(await columns(books),4);assert.equal(await columns(folders),4);
    assert.ok(Math.abs(await widthOf(cover)-await filled(books,4))<1);
    await radio('列表').check();assert.equal(await books.getAttribute('data-immersive'),null);
    assert.ok(await toggle.isChecked());assert.ok(Math.abs(await widthOf(group)-await filled(folders,4))<1);
    await panel.getByLabel('文件夹布局',{exact:true}).selectOption('horizontal');
    assert.equal(await toggle.count(),0);assert.equal(await folders.getAttribute('data-immersive'),null);
    const preview=folders.locator('.shelf-folder-cover>.cover'),base=await projection(preview);
    assert.notEqual(await projection(picture),'none');
    await shadow.uncheck();assert.equal(await projection(picture),'none');
    assert.equal(await projection(preview),base);
    await shadow.check();
    await radio('网格').check();assert.ok(await toggle.isChecked());
    await resize(320,568);await slider.press('Home');
    const maxColumns=Math.floor((await books.evaluate(n=>n.parentElement.clientWidth)+1)/45);
    assert.equal(await columns(books),maxColumns);assert.ok(await widthOf(cover)>=44);
    await fixed.press('Space');await radio('六列').check();await radio('手动排序').check();
    await panel.getByLabel('显示快速滚动条').check();await close();
    assert.equal(await columns(books),6);
    const read=books.locator('.book-open').first(),grip=books.locator('.shelf-reorder').first();
    await read.evaluate(el=>el.scrollIntoView({block:'center'}));
    const r=await read.boundingBox(),g=await grip.boundingBox();
    assert.ok(r.width>=44&&r.height>=44&&g.width>=44&&g.height>=44&&g.y+g.height<=r.y+1);
    assert.ok(await books.locator('.shelf-reorder').evaluateAll(nodes=>nodes.every(n=>n.getBoundingClientRect().right<=innerWidth-44+.1)));
    await open();await toggle.press('Space');assert.ok(!await toggle.isChecked());
    assert.equal(await slider.inputValue(),'40');assert.equal(await panel.getByLabel('书架边距').inputValue(),'36');
    await close();await page.reload();await books.waitFor();assert.equal(await widthOf(cover),40);
    await open();await panel.getByLabel('书架统计').check();
    await panel.getByLabel('横排封面数量').selectOption('1');await close();
    const query=page.getByLabel('筛选书架'),stats=page.locator('.shelf-tools span');
    const previews=folders.locator('[data-folder-id=g0]');
    await checkCount(4);assert.equal(await previews.count(),1);
    await query.fill('书12');await checkCount(1);
    assert.equal(await previews.getAttribute('data-folder-book'),'demo12');
    await query.fill('无此书');await checkCount(0);
    assert.equal(await folders.locator('.shelf-folder-empty').first().innerText(),'无匹配书籍');
    await open();await count.uncheck();
    const style=panel.getByLabel('分组样式');
    await style.selectOption('tabs');assert.equal(await count.count(),0);
    await style.selectOption('folder');assert.ok(!await count.isChecked());
    await panel.getByLabel('隐藏空分组').check();await close();
    assert.equal(await empty.count(),0);await checkCount(null);
    assert.equal(await folders.locator('.shelf-folder-empty').first().innerText(),'无匹配书籍');
    await query.fill('');await page.reload();await first.waitFor();
    await checkCount(null);assert.equal(await previews.count(),1);
    assert.match(await stats.textContent(),/共 24 本/);
    await first.tap();await button('返回书架文件夹').waitFor();
    assert.equal(await books.locator('.book').count(),4);
    await button('返回书架文件夹').tap();await checkCount(null);
    assert.deepEqual(errors,[]);
    console.log('Folder book counts:',layouts.length,'layouts, insets, touch, keyboard, labels, filter, empty groups, horizontal preview, navigation and reload passed');
    console.log('Shelf cover shadows:',layouts.length,'layouts, list, compact, grid, folders, immersive seams, horizontal previews, touch, keyboard and reload passed');
    console.log('Immersive grid:',layouts.length,'layouts, 1px seams, overlay, hidden titles, safe areas, folders, manual sorting targets, adaptive columns, keyboard and reload passed');
  }finally{await page.close();}
};
