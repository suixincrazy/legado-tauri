const assert=require('node:assert/strict');

module.exports=async function checkShelfOrientation(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const panel=page.locator('.bookshelf-config'),shelf=page.locator('.bookshelf'),folders=page.locator('.shelf-folders');
  const button=name=>page.getByRole('button',{name,exact:true});
  const radio=name=>panel.getByRole('radio',{name,exact:true});
  const toggle=panel.getByLabel('横屏使用独立布局'),legend=panel.locator('.shelf-config-columns legend').first();
  const folderToggle=panel.getByLabel('文件夹使用独立布局'),folderChoice=panel.locator('.shelf-folder-orientation-choice');
  const listCount=panel.getByLabel('书架列表列数'),folderCount=panel.getByLabel('文件夹列表列数');
  const open=async()=>{await button('更多选项').click();await button('书架布局').click();await panel.waitFor();};
  const close=async()=>{await panel.locator('footer button').click();await panel.waitFor({state:'detached'});};
  const divider=panel.getByLabel('显示分隔线',{exact:true}),dividerRow=divider.locator('..');
  const checkDividers=async(books,groups)=>{
    const rows=await page.evaluate(()=>Array.from(document.querySelectorAll('.bookshelf>.book,.shelf-folders>*'),row=>{
      const line=getComputedStyle(row,'::after'),box=row.getBoundingClientRect();
      const controls=Array.from(row.querySelectorAll('.book-open,.shelf-reorder,.shelf-intro,.shelf-folder-info,.shelf-folder-books'),el=>{
        const r=el.getBoundingClientRect();
        return [r.x-box.x,r.y-box.y,r.width,r.height];
      });
      return {book:row.matches('.book'),visible:!['none','normal'].includes(line.content),
        inset:line.left==='16px'&&line.right==='16px'&&Math.abs(parseFloat(line.width)-box.width+32)<1,
        bottom:line.bottom==='0px'&&controls.every(([,y,,height])=>y+height<=box.height-1),
        hairline:line.height==='1px'&&line.opacity==='0.5'&&line.pointerEvents==='none'&&line.backgroundColor!=='rgba(0, 0, 0, 0)',
        frame:[box.x,box.width,box.height,...controls]};
    }));
    assert.ok(rows.some(row=>row.book));
    if(groups!==undefined)assert.ok(rows.some(row=>!row.book));
    for(const row of rows){
      assert.equal(row.visible,row.book?books:groups);
      if(row.visible)assert.ok(row.inset&&row.bottom&&row.hairline,JSON.stringify(row));
    }
    return rows.map(r=>r.frame);
  };
  const resize=async(width,height)=>{
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
  };
  const order=()=>shelf.locator('.book').evaluateAll(nodes=>nodes.map(n=>n.dataset.bookId));
  const columns=section=>section.evaluate(n=>getComputedStyle(n).gridTemplateColumns.split(' ').length);
  const choose=async name=>{
    const control=radio(name);
    await control.locator('..').evaluate(el=>el.scrollIntoView({block:'center'}));
    await control.locator('..').tap();assert.ok(await control.isChecked(),name);
  };
  try{
    await page.goto(origin);await button('搜索书籍').waitFor();page.setDefaultTimeout(8000);
    await page.evaluate(async()=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['books','settings'],'readwrite'),settings=tx.objectStore('settings');
      settings.put({startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',shelfMargin:60,shelfProgress:2,layout:'list',shelfSort:'name'},'reader');
      settings.put(Array.from({length:6},(_,i)=>({id:'g'+i,name:'公开组'+i,order:i,show:true,enableRefresh:true})),'bookGroups');
      for(let i=0;i<8;i++){
        const id='book'+i;
        tx.objectStore('books').put({id,name:'书籍'+i+'长标题测试文本'.repeat(3),intro:'测试简介位置和宽度',author:'公开作者',kind:'txt',groups:['g'+(i%6)],
          chapter:1,offset:0,lastRead:i,added:i+1,finished:false,bookmarks:[],note:'',
          chapters:[{title:'第一章',content:'首章正文'},{title:'第二章',content:'续读正文'}]},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    });
    await page.reload();await shelf.waitFor();await open();
    assert.equal(await legend.textContent(),'横竖屏共用布局');assert.ok(!await toggle.isChecked());
    assert.ok(!await folderToggle.isChecked());assert.equal(await folderChoice.count(),0);
    await resize(844,390);await choose('紧凑列表');
    await folders.and(page.locator('.compact')).waitFor();
    await toggle.focus();await page.keyboard.press('Space');
    assert.equal(await legend.textContent(),'横屏布局');assert.ok(await radio('紧凑列表').isChecked());
    await choose('五列');
    await panel.getByLabel('排序方向').selectOption('desc');
    await resize(390,844);assert.equal(await legend.textContent(),'竖屏布局');assert.ok(await radio('紧凑列表').isChecked());
    await choose('六列');
    assert.equal(await columns(folders),6);
    await folderToggle.focus();await page.keyboard.press('Space');
    assert.equal(await panel.getByLabel('竖屏文件夹布局').inputValue(),'6');
    await resize(844,390);
    assert.equal(await panel.getByLabel('横屏文件夹布局').inputValue(),'5');assert.equal(await columns(folders),5);
    await folderChoice.selectOption('6');
    await resize(390,844);await folderChoice.selectOption('5');
    const sorted=Array.from({length:8},(_,i)=>'book'+(7-i));
    for(const [width,height,top,side,bottom] of layouts){
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await resize(width,height);
      const landscape=width>height,cols=landscape?5:6,folderCols=landscape?6:5;
      assert.equal(await legend.textContent(),landscape?'横屏布局':'竖屏布局');
      assert.ok(await radio(landscape?'五列':'六列').isChecked());
      assert.equal(await panel.getByLabel(landscape?'横屏文件夹布局':'竖屏文件夹布局').inputValue(),String(folderCols));
      assert.equal(await panel.getByLabel('排序方向').inputValue(),'desc');
      for(const row of [toggle.locator('..'),radio('六列').locator('..'),folderToggle.locator('..'),folderChoice]){
        await row.evaluate(el=>el.scrollIntoView({block:'center'}));
        const r=await row.boundingBox();
        assert.ok(r.width>=44&&r.height>=44&&r.y>=top-1&&r.y+r.height<=height-bottom+1&&
          r.x>=side-1&&r.x+r.width<=width-side+1&&await row.evaluate(el=>{
            const box=el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
          }),JSON.stringify({width,r}));
      }
      assert.ok(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+1),'dialog '+width);
      await close();
      for(const section of [shelf,folders]){
        const grid=await section.evaluate(n=>({
          count:getComputedStyle(n).gridTemplateColumns.split(' ').length,
          overflow:n.scrollWidth-n.clientWidth,kind:n.className,
          targets:Array.from(n.querySelectorAll('.book-open,:scope>button'),t=>{
            const {left,right,width,height}=t.getBoundingClientRect();return {left,right,width,height};
          }),
        }));
        assert.ok(grid.count===(section===shelf?cols:folderCols)&&grid.overflow<=1&&grid.targets.length>=6&&grid.targets.every(r=>
          r.width>=43.95&&r.height>=43.95&&r.left>=side-1&&r.right<=width-side+1),JSON.stringify({width,grid}));
      }
      assert.deepEqual(await order(),sorted);
      assert.equal(await shelf.locator('.shelf-progress>span').first().evaluate(n=>n.style.width),'50%');
      await open();await style.evaluate(el=>el.remove());
    }
    await close();await resize(844,390);await page.reload();await shelf.waitFor();
    assert.equal(await columns(shelf),5);assert.equal(await columns(folders),6);
    await folders.locator('[data-shelf-group=g0]').tap();
    await button('返回书架文件夹').waitFor();assert.deepEqual(await order(),['book6','book0']);
    await resize(507,768);assert.deepEqual(await order(),['book6','book0']);
    assert.equal(await columns(shelf),6);
    await button('返回书架文件夹').tap();await open();
    await panel.getByLabel('文件夹布局',{exact:true}).selectOption('horizontal');
    assert.equal(await folderToggle.count(),0);
    await panel.getByLabel('横排封面数量').selectOption('1');await close();
    for(const [w,h] of [[390,844],[844,390]]){
      await resize(w,h);assert.equal(await folders.locator('.shelf-folder-row').first().locator('.shelf-folder-book').count(),1);
    }
    await open();await panel.getByLabel('文件夹布局',{exact:true}).selectOption('standard');
    assert.ok(await folderToggle.isChecked());assert.equal(await folderChoice.inputValue(),'6');assert.equal(await columns(folders),6);
    await folderToggle.uncheck();assert.equal(await folderChoice.count(),0);assert.equal(await columns(folders),5);
    await toggle.uncheck();assert.ok(await radio('六列').isChecked());
    assert.equal(await legend.textContent(),'横竖屏共用布局');await choose('列表');await close();
    await resize(320,568);await page.reload();await page.locator('.bookshelf.list').waitFor();await open();
    assert.ok(!await toggle.isChecked()&&await radio('列表').isChecked());
    assert.ok(!await folderToggle.isChecked()&&await folders.and(page.locator('.list')).isVisible());
    assert.equal(await listCount.inputValue(),'1');assert.equal(await folderCount.count(),0);
    await listCount.selectOption('2');await folderToggle.check();
    assert.equal(await folderCount.inputValue(),'2');
    await folderCount.selectOption('3');
    await toggle.check();await resize(1194,834);
    assert.equal(await listCount.inputValue(),'2');assert.equal(await folderCount.inputValue(),'2');
    await choose('紧凑列表');await listCount.selectOption('5');
    await folderChoice.selectOption('1');await folderCount.selectOption('4');
    await choose('三列');assert.equal(await listCount.count(),0);await choose('紧凑列表');
    await folderChoice.selectOption('5');assert.equal(await folderCount.count(),0);await folderChoice.selectOption('1');
    await close();await page.reload();await shelf.waitFor();
    for(const [width,height,top,side,bottom] of layouts){
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await resize(width,height);await open();
      const landscape=width>height;
      assert.equal(await listCount.inputValue(),landscape?'5':'2');
      assert.equal(await folderCount.inputValue(),landscape?'4':'3');
      for(const control of [listCount,folderCount]){
        await control.focus();
        await control.evaluate(el=>el.scrollIntoView({block:'center'}));
        const box=await control.boundingBox();
        assert.ok(box.width>=44&&box.height>=44&&box.x>=side-1&&box.x+box.width<=width-side+1&&
          box.y>=top-1&&box.y+box.height<=height-bottom+1&&await control.evaluate(el=>{
            const rect=el.getBoundingClientRect();
            return document.activeElement===el&&document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)===el;
          }),JSON.stringify({width,box}));
      }
      assert.ok(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
      await close();
      for(const [section,max] of [[shelf,landscape?5:2],[folders,landscape?4:3]]){
        const metrics=await section.evaluate(node=>{
          const bounds=Array.from(node.children,el=>el.getBoundingClientRect());
          const cols=bounds.filter(box=>Math.abs(box.y-bounds[0].y)<1).length;
          const targets=Array.from(node.querySelectorAll('.book-open,:scope>button'),el=>{
            const {left,right,width,height}=el.getBoundingClientRect();return {left,right,width,height};
          });
          return {cols,targets,overflow:node.scrollWidth-node.clientWidth,compact:node.classList.contains('compact')};
        });
        assert.ok(metrics.compact===landscape&&metrics.cols<=max&&metrics.cols>=1&&metrics.overflow<=1&&
          metrics.targets.length>=6&&metrics.targets.every(t=>t.width>=44&&t.height>=44&&t.left>=side-1&&t.right<=width-side+1),
          JSON.stringify({width,metrics}));
        if(width===320)assert.equal(metrics.cols,1);
        if(width===1194||width===834)assert.equal(metrics.cols,max);
        if(width===507)assert.equal(metrics.cols,2);
      }
      assert.deepEqual(await order(),sorted);
      assert.equal(await shelf.locator('.shelf-progress>span').first().evaluate(n=>n.style.width),'50%');
      await style.evaluate(el=>el.remove());
    }
    await resize(1194,834);
    await folders.locator('[data-shelf-group=g0]').tap();await button('返回书架文件夹').waitFor();
    assert.deepEqual(await order(),['book6','book0']);assert.equal(await columns(shelf),5);
    await button('返回书架文件夹').tap();await open();
    await panel.getByLabel('文件夹布局',{exact:true}).selectOption('horizontal');
    assert.equal(await folderCount.count(),0);assert.equal(await panel.getByLabel('横排封面数量').inputValue(),'1');
    await panel.getByLabel('文件夹布局',{exact:true}).selectOption('standard');
    assert.equal(await folderCount.inputValue(),'4');
    await folderToggle.uncheck();assert.equal(await columns(folders),5);
    await toggle.uncheck();assert.equal(await listCount.inputValue(),'2');await close();
    assert.equal(await columns(shelf),2);assert.equal(await columns(folders),2);
    await open();
    const fixedColumns=panel.getByLabel('固定列数',{exact:true}),fixedWidth=panel.getByLabel('固定封面宽度');
    const slider=panel.getByRole('slider',{name:'网格封面宽度'}),cover=shelf.locator('.shelf-cover').first();
    const folderCover=folders.locator('.group-cover').first(),widthOf=async loc=>(await loc.boundingBox()).width;
    assert.equal(await fixedColumns.count(),0);
    await choose('两列');await folderToggle.check();await folderChoice.selectOption('3');
    assert.ok(await fixedColumns.isChecked()&&await fixedWidth.isChecked());
    assert.equal(await slider.inputValue(),'120');
    assert.equal(await widthOf(cover),120);assert.equal(await widthOf(folderCover),120);
    await fixedWidth.locator('..').evaluate(el=>el.scrollIntoView({block:'center'}));
    await fixedWidth.locator('..').tap();assert.equal(await slider.count(),0);
    assert.ok(await widthOf(cover)>150&&await widthOf(folderCover)>150);
    await fixedColumns.press('Space');
    assert.ok(!await fixedColumns.isChecked()&&await fixedWidth.isChecked()&&await radio('网格').isChecked());
    assert.equal(await radio('两列').count(),0);assert.equal(await folderChoice.locator('option').count(),3);
    await slider.press('Home');assert.equal(await slider.inputValue(),'40');
    assert.equal(await widthOf(cover),40);assert.equal(await widthOf(folderCover),40);
    const smallCount=await columns(shelf);
    await slider.press('End');assert.equal(await slider.inputValue(),'150');
    assert.ok(await columns(shelf)<smallCount);
    await slider.press('ArrowLeft');assert.equal(await slider.inputValue(),'149');
    await radio('覆盖').check();await close();await page.reload();await shelf.waitFor();
    const adaptiveCounts=[];
    for(const [width,height,top,side,bottom] of layouts){
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await resize(width,height);await open();
      assert.ok(!await fixedColumns.isChecked()&&await fixedWidth.isChecked());
      assert.equal(await slider.inputValue(),'149');
      for(const control of [fixedColumns.locator('..'),fixedWidth.locator('..'),slider]){
        await control.evaluate(n=>n.scrollIntoView({block:'center'}));
        const box=await control.boundingBox();
        assert.ok(box.width>=44&&box.height>=44&&box.x>=side-1&&box.x+box.width<=width-side+1&&
          box.y>=top-1&&box.y+box.height<=height-bottom+1&&await control.evaluate(n=>{
            const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
          }),JSON.stringify({width,box}));
      }
      assert.ok(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
      await close();
      const counts=[];
      for(const [section,selector] of [[shelf,'.shelf-cover'],[folders,'.group-cover']]){
        const check=await section.evaluate((node,selector)=>{
          const targets=Array.from(node.querySelectorAll('.book-open,:scope>button'),el=>{
            const t=el.getBoundingClientRect(),image=el.querySelector(selector).getBoundingClientRect();
            const caption=el.querySelector('.book-meta h2,.shelf-folder-info').getBoundingClientRect();
            return {x:t.x,w:t.width,h:t.height,cover:image.width,center:(image.x+image.width/2)-(t.x+t.width/2),title:caption.width};
          });
          return {targets,overflow:node.scrollWidth-node.clientWidth,columns:getComputedStyle(node).gridTemplateColumns.split(' ').length};
        },selector);
        assert.ok(check.overflow<=1&&check.targets.length>=6&&check.targets.every(t=>t.w>=44&&t.h>=44&&t.x>=side-1&&t.x+t.w<=width-side+1&&
          Math.abs(t.cover-149)<1&&Math.abs(t.center)<1&&Math.abs(t.title-t.cover)<1),JSON.stringify({width,selector,check}));
        counts.push(check.columns);
      }
      adaptiveCounts.push([width,...counts]);
      if(width===320)assert.deepEqual(counts,[1,1]);
      if(width===1194)assert.ok(counts.every(n=>n>=6));
      assert.deepEqual(await order(),sorted);
      assert.equal(await shelf.locator('.shelf-progress>span').first().evaluate(n=>n.style.width),'50%');
      await style.evaluate(el=>el.remove());
    }
    await resize(1194,834);
    await folders.locator('[data-shelf-group=g0]').tap();await button('返回书架文件夹').waitFor();
    assert.deepEqual(await order(),['book6','book0']);assert.equal(await widthOf(cover),149);
    await button('返回书架文件夹').tap();await open();
    await choose('列表');assert.equal(await slider.inputValue(),'149');assert.equal(await widthOf(folderCover),149);
    await panel.getByLabel('文件夹布局',{exact:true}).selectOption('horizontal');
    assert.equal(await slider.count(),0);assert.equal(await panel.getByLabel('横排封面数量').inputValue(),'1');
    await panel.getByLabel('文件夹布局',{exact:true}).selectOption('standard');
    await choose('网格');await fixedWidth.press('Space');
    assert.ok(await fixedColumns.isChecked()&&!await fixedWidth.isChecked());
    assert.ok(await radio('两列').isChecked());assert.equal(await folderChoice.inputValue(),'3');
    await fixedWidth.press('Space');assert.equal(await slider.inputValue(),'149');
    await choose('六列');await resize(320,568);
    assert.equal(await columns(shelf),6);assert.ok(await widthOf(cover)<=54&&await widthOf(cover)>=44);
    await close();assert.deepEqual(await order(),sorted);
    await open();await radio('手动排序').check();await radio('隐藏').check();
    await slider.press('Home');await fixedColumns.press('Space');await close();
    assert.equal(await widthOf(cover),40);
    const manual=shelf.locator('.book').first();
    const read=manual.locator('.book-open'),handle=manual.locator('.shelf-reorder');
    await read.evaluate(el=>el.scrollIntoView({block:'center'}));
    const view=await read.boundingBox(),grip=await handle.boundingBox();
    assert.ok(view.width>=44&&view.height>=44&&grip.width>=44&&grip.height>=44&&
      grip.y+grip.height<=view.y+1,JSON.stringify({view,grip}));
    for(const target of [read,handle])assert.ok(await target.evaluate(el=>{
      const box=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
    }));
    await open();await fixedColumns.press('Space');await panel.getByLabel('显示快速滚动条').check();await close();
    assert.equal(await columns(shelf),6);
    assert.ok(await widthOf(read)>=43.95,JSON.stringify(await read.boundingBox()));
    assert.ok(await shelf.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    console.log(JSON.stringify({gridSizing:true,adaptiveCounts,manualTargets:true,range:[40,150],fill:true,overlay:true,independentFolders:true,groupBooks:true}));
    await open();
    const follow=panel.getByRole('checkbox',{name:'列表封面宽度跟随布局'});
    const listWidth=panel.getByRole('slider',{name:'列表封面宽度',exact:true});
    const image=cover.locator('.cover');
    assert.equal(await follow.count(),0);
    assert.equal(await divider.count(),0);await checkDividers(false,false);
    await folderChoice.selectOption('0');assert.ok(await follow.isChecked());
    assert.ok(await divider.isChecked());await checkDividers(false,true);
    await divider.uncheck();await checkDividers(false,false);
    await folderChoice.selectOption('3');assert.equal(await divider.count(),0);
    await folderChoice.selectOption('0');assert.ok(!await divider.isChecked());
    await divider.check();
    assert.equal(await widthOf(folderCover),60);
    await choose('列表');assert.equal(await widthOf(image),66);
    await choose('紧凑列表');await folderChoice.selectOption('1');
    assert.equal(await widthOf(image),48);assert.equal(await widthOf(folderCover),48);
    await follow.press('Space');assert.equal(await listWidth.inputValue(),'84');
    await listWidth.press('Home');assert.equal(await widthOf(image),40);assert.equal(await widthOf(folderCover),40);
    await listWidth.press('ArrowRight');assert.equal(await widthOf(image),41);
    await listWidth.press('End');assert.equal(await widthOf(image),120);assert.equal(await widthOf(folderCover),120);
    await listCount.selectOption('5');await folderCount.selectOption('5');
    await choose('列表');await folderChoice.selectOption('0');
    await panel.getByLabel('显示书籍简介').check();await panel.getByLabel('简介显示在书卡下方').check();
    await toggle.check();await resize(844,390);
    await choose('紧凑列表');await folderChoice.selectOption('1');
    await folderCount.selectOption('5');
    await close();await page.reload();await shelf.waitFor();
    const listSizes=[];
    for(const [width,height,top,side,bottom] of layouts){
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await resize(width,height);await open();
      assert.ok(!await follow.isChecked());assert.equal(await listWidth.inputValue(),'120');
      assert.equal(await listCount.inputValue(),'5');assert.equal(await folderCount.inputValue(),'5');
      for(const target of [follow.locator('..'),listWidth,dividerRow]){
        await target.evaluate(el=>el.scrollIntoView({block:'center'}));
        const rect=await target.boundingBox();
        assert.ok(rect.width>=44&&rect.height>=44&&rect.y>=top-1&&rect.y+rect.height<=height-bottom+1&&
          rect.x>=side-1&&rect.x+rect.width<=width-side+1&&await target.evaluate(n=>{
            const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
          }),JSON.stringify({width,rect}));
      }
      const frames=await checkDividers(true,true);
      await dividerRow.tap();assert.ok(!await divider.isChecked());
      assert.deepEqual(await checkDividers(false,false),frames);
      await divider.press('Space');assert.ok(await divider.isChecked());
      assert.deepEqual(await checkDividers(true,true),frames);
      await close();
      const stats=await page.evaluate(()=>{
        const shelf=document.querySelector('.bookshelf'),folders=document.querySelector('.shelf-folders');
        const rail=document.querySelector('.fast-scroller')?.getBoundingClientRect();
        const bounds=el=>el.getBoundingClientRect();
        const measures=[shelf,folders].map(node=>{
          const rows=Array.from(node.querySelectorAll('.book-open,:scope>button'),button=>{
            const box=bounds(button),pic=bounds(button.querySelector('.shelf-cover>.cover,.group-cover'));
            const name=bounds(button.querySelector('h2,.shelf-folder-info'));
            const grip=button.parentElement.querySelector('.shelf-reorder')?.getBoundingClientRect();
            const below=button.querySelector(':scope>.shelf-intro')?.getBoundingClientRect();
            return {w:pic.width,h:pic.height,text:name.width,gap:name.left-pic.right,x:box.left,right:box.right,
              target:box.width>=44&&box.height>=44,
              grip:!grip||grip.width>=44&&grip.height>=44&&grip.left>=box.right&&(!rail||grip.right<=rail.left+1),
              intro:!below||below.top>=pic.bottom-1&&Math.abs(below.width-box.width)<1};
          });
          return {overflow:node.scrollWidth-node.clientWidth,cols:getComputedStyle(node).gridTemplateColumns.split(' ').length,
            compact:node.classList.contains('compact'),rows};
        });
        return measures;
      });
      for(const {cols,compact,overflow,rows} of stats){
        assert.ok(cols>=1&&cols<=5&&compact===(width>height)&&overflow<=1&&rows.length>=6&&rows.every(r=>
          r.w===120&&r.h===160&&r.text>=60&&r.gap>=10&&r.x>=side-1&&r.right<=width-side+1&&r.grip&&r.target&&r.intro),
          JSON.stringify({width,cols,compact,overflow,first:rows[0]}));
      }
      if(width===320)assert.ok(stats.every(s=>s.cols===1));
      if(width===1194)assert.deepEqual(stats.map(s=>s.cols),[3,5]);
      listSizes.push([width,...stats.map(s=>s.cols)]);
      await style.evaluate(el=>el.remove());
    }
    await resize(390,844);
    await folders.locator('[data-shelf-group=g0]').tap();await button('返回书架文件夹').waitFor();
    assert.equal(await widthOf(image),120);
    assert.ok(await shelf.locator('.book-open>.shelf-intro').first().isVisible());
    await checkDividers(true);
    await button('返回书架文件夹').tap();await open();
    await panel.getByLabel('文件夹布局',{exact:true}).selectOption('horizontal');
    const strip=folders.locator('.shelf-folder-cover>.cover').first();
    const stripWidth=await widthOf(strip);
    await choose('三列');assert.equal(await follow.count(),0);
    const horizontal=await checkDividers(false,true);
    assert.ok(await folders.locator('.shelf-folder-book').evaluateAll(nodes=>nodes.length>0&&
      nodes.every(n=>['none','normal'].includes(getComputedStyle(n,'::after').content))));
    await divider.uncheck();assert.deepEqual(await checkDividers(false,false),horizontal);
    await choose('列表');
    await follow.locator('..').evaluate(el=>el.scrollIntoView({block:'center'}));
    await follow.locator('..').tap();
    assert.ok(await follow.isChecked());assert.equal(await widthOf(image),66);
    assert.equal(await widthOf(strip),stripWidth);assert.equal(await listWidth.count(),0);
    await panel.getByLabel('文件夹布局',{exact:true}).selectOption('standard');
    assert.equal(await widthOf(folderCover),60);
    await close();await page.reload();await shelf.waitFor();
    assert.equal(await widthOf(image),66);assert.equal(await widthOf(folderCover),60);
    await checkDividers(false,false);
    await open();assert.ok(!await divider.isChecked());await divider.press('Space');await close();
    await checkDividers(true,true);
    console.log('Shelf list dividers:',layouts.length,'layouts, insets, manual controls, below intro, compact, group, folder, grid, horizontal, touch, keyboard and reload passed');
    console.log(JSON.stringify({listCoverWidths:true,listSizes,range:[40,120],manual:true,groupBooks:true,wideIntro:true,reset:true,horizontal:true}));
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({shelfOrientation:true,folderOrientation:true,listColumns:true,layouts:layouts.length,touch:true,keyboard:true,folders:true,order:true,progress:true,reload:true}));
  }finally{await page.close();}
};
