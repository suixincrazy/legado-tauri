const assert=require('node:assert/strict');

module.exports=async function checkStartRecentReading(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const button=name=>page.getByRole('button',{name,exact:true});
  const panel=page.getByRole('dialog',{name:'主界面设置'});
  const toggle=panel.getByRole('switch',{name:'自动跳转最近阅读',exact:true});
  const label=toggle.locator('..'),reader=page.locator('.reader'),theme=page.getByLabel('主题模式');
  const settings=async()=>{await page.getByRole('button',{name:/主界面设置/}).click();await toggle.waitFor();};
  const close=async()=>{await panel.getByRole('button',{name:'关闭'}).click();await panel.waitFor({state:'detached'});};
  const replay=async()=>{
    await page.reload();
    await reader.locator('.chapter-body p').first().waitFor();
    assert.equal(await reader.locator('h1').textContent(),'续读章');
    assert.equal(await reader.locator('p').first().textContent(),'最近读过的副本');
    await page.waitForFunction(()=>{
      const view=document.querySelector('.reader-viewport');
      return !!view&&Math.abs(view.scrollTop/(view.scrollHeight-view.clientHeight)-.4)<.01;
    });
    await button('返回我的').click();
    await reader.waitFor({state:'detached'});
    assert.equal(await page.locator('.bottom-nav [aria-current]').getAttribute('aria-label'),'我的');
  };
  try{
    await page.goto(origin);await page.locator('.welcome-screen').waitFor({state:'detached'});
    await button('搜索书籍').waitFor();page.setDefaultTimeout(9000);
    await page.evaluate(async()=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['settings','books'],'readwrite');
      tx.objectStore('settings').put({welcomeShowTime:0,readingRecordEnabled:false,startPage:'profile',pageMode:'scroll'},'reader');
      const common={name:'同名示例',author:'示例',kind:'txt',added:1,chapter:1,offset:.4,finished:false,bookmarks:[],note:''};
      for(const id of ['older','recent']){
        const recent=id==='recent';
        tx.objectStore('books').put({...common,id,lastRead:recent?20:10,pinned:!recent,chapters:[
          {title:'首章',content:'开头'},
          {title:recent?'续读章':'其他副本',content:recent?'最近读过的副本\n'+'公开正文。\n'.repeat(180):'旧版'},
        ]},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    });
    await page.reload();await theme.waitFor();await settings();
    assert.equal(await toggle.isChecked(),false);
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await label.evaluate(n=>n.scrollIntoView({block:'center'}));
      const box=await label.boundingBox();
      assert.ok(box&&box.height>=44&&box.width>=44&&box.y>=top-1&&box.y+box.height<=height-bottom+1&&
        box.x>=side-1&&box.x+box.width<=width-side+1,JSON.stringify({width,height,box,top,side,bottom}));
      assert.ok(await label.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await label.tap();assert.equal(await toggle.isChecked(),true);
      await toggle.press('Space');assert.equal(await toggle.isChecked(),false);
      await style.evaluate(el=>el.remove());
    }
    await label.tap();await close();
    assert.equal(await reader.count(),0);await replay();
    await theme.selectOption('night');await page.locator('html[data-theme=dark]').waitFor();
    assert.equal(await reader.count(),0);
    await replay();await settings();assert.ok(await toggle.isChecked());
    await toggle.press('Space');await close();
    await page.reload();await theme.waitFor();assert.equal(await reader.count(),0);
    await settings();assert.equal(await toggle.isChecked(),false);
    assert.equal(await panel.getByLabel('启动页面',{exact:true}).inputValue(),'profile');
    assert.deepEqual(errors,[]);
    console.log('Start recent reading:',layouts.length,'layouts, touch, keyboard, reload, reading position, back and theme passed');
  }finally{await page.close();}
};
