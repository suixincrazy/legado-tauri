const assert=require('node:assert/strict');

module.exports=async function checkShelfOrientation(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const panel=page.locator('.bookshelf-config'),shelf=page.locator('.bookshelf'),folders=page.locator('.shelf-folders');
  const button=name=>page.getByRole('button',{name,exact:true});
  const radio=name=>panel.getByRole('radio',{name,exact:true});
  const toggle=panel.getByLabel('横屏使用独立布局'),legend=panel.locator('.shelf-config-columns legend').first();
  const folderToggle=panel.getByLabel('文件夹使用独立布局'),folderChoice=panel.locator('.shelf-folder-orientation-choice');
  const open=async()=>{await button('更多选项').click();await button('书架布局').click();await panel.waitFor();};
  const close=async()=>{await panel.locator('footer button').click();await panel.waitFor({state:'detached'});};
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
        tx.objectStore('books').put({id,name:'书籍'+i,author:'公开作者',kind:'txt',groups:['g'+(i%6)],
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
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({shelfOrientation:true,folderOrientation:true,layouts:layouts.length,touch:true,keyboard:true,folders:true,order:true,progress:true,reload:true}));
  }finally{await page.close();}
};
