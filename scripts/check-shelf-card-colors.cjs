const assert=require('node:assert/strict');

module.exports=async function checkShelfCardColors(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,colorScheme:'light'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const panel=page.locator('.bookshelf-config'),sheet=page.locator('.shelf-card-picker');
  const button=name=>page.getByRole('button',{name,exact:true});
  const open=async()=>{await button('更多选项').tap();await button('书架布局').tap();await panel.waitFor();};
  const close=async()=>{await panel.locator('footer button').click();await panel.waitFor({state:'detached'});};
  const day=panel.locator('[aria-label="日间卡片背景颜色"]'),night=panel.locator('[aria-label="夜间卡片背景颜色"]');
  const input=sheet.getByLabel('卡片颜色值'),confirm=sheet.getByRole('button',{name:'确定'});
  const center=target=>target.evaluate(el=>el.scrollIntoView({block:'center'}));
  const edit=async target=>{await center(target);await target.tap();await input.waitFor();};
  const save=async()=>{await confirm.tap();await sheet.waitFor({state:'detached'});};
  const style=(selector,key='backgroundColor')=>page.locator(selector).first().evaluate((node,key)=>getComputedStyle(node)[key],key);
  const theme=async mode=>{
    await page.locator('.bottom-nav [aria-label="我的"]').click();
    await page.getByLabel('主题模式').selectOption(mode);
    await page.locator('.bottom-nav [aria-label="书架"]').click();
    await page.locator('.bookshelf').waitFor();
  };
  const dark='rgb(24, 24, 24)',light='rgb(247, 238, 220)',empty='rgba(0, 0, 0, 0)';
  const book='.bookshelf>.book',folder='[data-shelf-group=card]';
  try{
    await page.goto(origin);await button('搜索书籍').waitFor();page.setDefaultTimeout(8000);
    await page.evaluate(async()=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['books','settings'],'readwrite'),settings=tx.objectStore('settings');
      settings.put({startPage:'books',welcomeShowTime:0,themeMode:'day',shelfGroupStyle:'folder',shelfSort:'manual',
        shelfShowTags:true,shelfShowIntro:true,shelfIntroBelow:true,layout:'list',shelfShowBookType:true},'reader');
      settings.put([{id:'card',name:'公开组',order:0,show:true,enableRefresh:true}],'bookGroups');
      tx.objectStore('books').put({id:'card-book',name:'示例书名',author:'示例作者',intro:'用于检查对比度的简介。',
        kind:'txt',groups:['card'],userTags:'示例标签',chapter:0,offset:.4,lastRead:0,added:1,finished:false,
        bookmarks:[],note:'',chapters:[{title:'第一章',content:'正文'}]},'card-book');
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    });
    await page.reload();await page.locator(book).waitFor();
    const tag=await style('.shelf-tags span','color');
    assert.equal(await style(book),empty);await open();
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const insets=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      const inside=async node=>{
        const box=await node.boundingBox();
        assert.ok(box&&box.width>=44&&box.height>=44&&box.x>=side-1&&box.x+box.width<=width-side+1&&
          box.y>=top-1&&box.y+box.height<=height-bottom+1,JSON.stringify({width,height,box,element:await node.getAttribute('aria-label')}));
        assert.ok(await node.evaluate(el=>{
          const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }),'covered control at '+width);
      };
      for(const target of [day,night]){await center(target);await inside(target);}
      await day.focus();await page.keyboard.press('Enter');await input.waitFor();
      const controls=sheet.locator('button:not([hidden]),input');
      for(let i=0;i<await controls.count();i++){
        const target=controls.nth(i);await center(target);await inside(target);
      }
      await input.fill('not-a-color');assert.ok(await confirm.isDisabled());
      await sheet.getByRole('alert').waitFor();
      await input.fill(' 80000000 ');
      assert.equal(await style('.card-color-preview'),'rgb(122, 122, 122)');
      assert.equal(await style(book),empty);
      await page.keyboard.press('Escape');await sheet.waitFor({state:'detached'});
      assert.ok(await day.evaluate(el=>el===document.activeElement));
      assert.equal(await style(book),empty);
      await insets.evaluate(el=>el.remove());
    }
    await page.setViewportSize({width:390,height:844});
    await edit(day);await input.fill('#181818');await page.mouse.click(8,10);
    await sheet.waitFor({state:'detached'});assert.equal(await style(book),empty);
    await edit(day);await input.fill('181818');await save();
    for(const target of [book,folder])assert.equal(await style(target),dark);
    for(const target of ['.book-meta h2','.shelf-folder-name'])assert.equal(await style(target,'color'),'rgb(255, 255, 255)');
    for(const target of ['.shelf-author','.shelf-intro','.shelf-reorder','.shelf-folder-count'])
      assert.equal(await style(target,'color'),'rgb(189, 189, 189)');
    assert.equal(await style('.shelf-tags span','color'),tag);
    await edit(night);await input.fill('#f7eedc');await save();assert.equal(await style(book),dark);
    await close();await page.locator(folder).tap();await button('返回书架文件夹').waitFor();
    assert.equal(await style(book),dark);await button('返回书架文件夹').tap();
    await theme('night');await page.reload();assert.equal(await style(book),light);
    assert.equal(await style('.book-meta h2','color'),'rgb(33, 33, 33)');
    assert.equal(await style('.shelf-intro','color'),'rgb(85, 85, 85)');
    await theme('system');assert.equal(await style(book),dark);
    await page.emulateMedia({colorScheme:'dark'});
    await page.locator('html[data-theme=dark]').waitFor();assert.equal(await style(book),light);
    await open();await panel.getByLabel('文件夹使用独立布局').check();
    await panel.getByRole('radio',{name:'三列',exact:true}).check();
    assert.equal(await style(book),empty);assert.equal(await style(folder),light);
    await panel.locator('.shelf-folder-orientation-choice').selectOption('3');
    assert.equal(await day.count(),0);assert.equal(await night.count(),0);
    await panel.getByLabel('文件夹布局',{exact:true}).selectOption('horizontal');
    assert.equal(await style('.shelf-folder-row'),light);assert.equal(await style(book),empty);
    assert.equal(await style('.shelf-folder-book>span','color'),'rgb(33, 33, 33)');
    assert.equal(await style('.shelf-folder-heading small','color'),'rgb(85, 85, 85)');
    await edit(night);await sheet.getByRole('button',{name:'选择 #181818'}).tap();
    assert.equal(await style('.card-color-preview'),dark);
    await sheet.getByRole('button',{name:'取消'}).tap();assert.equal(await style('.shelf-folder-row'),light);
    await edit(night);await sheet.getByRole('button',{name:'跟随主题'}).tap();await save();
    await panel.getByRole('radio',{name:'紧凑列表',exact:true}).check();await close();
    await page.reload();assert.equal(await style(book),empty);
    assert.equal(await style('.shelf-folder-row'),'rgb(33, 33, 33)');
    await theme('day');assert.equal(await style(book),dark);assert.equal(await style('.shelf-folder-row'),dark);
    assert.deepEqual(errors,[]);
    console.log('Shelf card colors:',layouts.length,'layouts, insets, touch, keyboard, contrast, cancellation, day, night, system, grid, folders, reload and reset passed');
  }finally{await page.close();}
};
