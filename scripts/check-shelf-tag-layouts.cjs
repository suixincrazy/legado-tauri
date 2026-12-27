const assert=require('node:assert/strict');

module.exports=async function checkShelfTagLayouts(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const button=name=>page.getByRole('button',{name,exact:true});
  const layout=async()=>{await button('更多选项').click();await button('书架布局').click();};
  const entry=button('标签显示内容'),parent=page.locator('.bookshelf-config'),picker=page.locator('.shelf-tag-picker');
  const edit=page.getByRole('dialog',{name:'编辑书籍信息',exact:true}),field=edit.getByLabel('用户标签');
  const shelf=page.locator('[data-book-id="tags-0"]'),row=shelf.locator('.shelf-tags');
  const labels=()=>row.locator('span').allTextContents();
  const long='横向滚动'.repeat(50),updated='收藏,科幻\n新标签';
  try{
    await page.goto(origin);await button('搜索书籍').waitFor();
    page.setDefaultTimeout(7000);
    await page.evaluate(async long=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['settings','books'],'readwrite'),settings=tx.objectStore('settings');
      settings.put({welcomeShowTime:0,startPage:'books',layout:'list',showShelfStatus:true,shelfShowIntro:true,shelfGroupStyle:'folder',shelfFolderLayout:'horizontal'},'reader');
      settings.put([{id:'tags',name:'公开书架',show:true,enableRefresh:true,order:0}],'bookGroups');
      for(let i=0;i<15;i++){
        const id='tags-'+i;
        tx.objectStore('books').put({id,name:'示例'+i,author:'公开作者',kind:'txt',groups:['tags'],added:20-i,lastRead:0,chapter:0,offset:0,
          finished:false,bookmarks:[],chapters:[{title:'正文',content:'公开样本'}],note:'独立备注',intro:'简介',
          ...(!i?{userTags:'收藏,科幻',category:'科幻,推理,'+long,wordCount:'12万字'}:{})},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    },long);
    await page.reload();await shelf.waitFor();assert.equal(await row.count(),0);
    await layout();await parent.getByLabel('显示标签',{exact:true}).check();
    assert.match(await entry.innerText(),/用户标签 · 书源分类 · 字数/);
    await parent.locator('footer button').click();
    await page.reload();await row.waitFor();assert.deepEqual(await labels(),['收藏','科幻','推理',long,'12万字']);
    assert.equal(await page.locator('.shelf-folders .shelf-tags').count(),0);
    await page.locator('[data-shelf-group="tags"]').click();await button('返回书架文件夹').waitFor();
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      const inside=async(node,target=true)=>{
        const box=await node.boundingBox();
        assert.ok(box&&(!target||box.width>=44&&box.height>=44)&&box.x>=side-1&&box.x+box.width<=width-side+1&&box.y>=top-1&&box.y+box.height<=height-bottom+1,
          JSON.stringify({width,height,box,element:await node.evaluate(n=>n.className||n.tagName)}));
      };
      await row.scrollIntoViewIfNeeded();await inside(row,false);
      assert.ok(await row.evaluate(el=>{
        el.scrollLeft=el.scrollWidth;
        const fits=el.scrollLeft>0&&el.scrollWidth>el.clientWidth&&el.closest('.book').scrollWidth<=el.closest('.book').clientWidth+1;
        el.scrollLeft=0;return fits;
      }),'horizontal overflow '+width);
      assert.ok(await page.locator('.main-content').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'shelf width '+width);
      await layout();
      for(const node of [parent.locator('.shelf-tag-option'),entry]){
        await node.evaluate(el=>el.scrollIntoView({block:'center'}));await inside(node);
        assert.ok(await node.evaluate(el=>{const b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.x+10,b.y+b.height/2));}),'covered by footer');
      }
      await entry.focus();await page.keyboard.press('Enter');await picker.locator('.center-dialog').waitFor();
      await inside(picker.locator('.center-dialog'),false);
      for(const node of await picker.locator('label,footer button').all())await inside(node);
      const user=picker.getByLabel('用户标签');await user.uncheck();
      assert.deepEqual(await labels(),['收藏','科幻','推理',long,'12万字']);
      await page.keyboard.press('Escape');await picker.waitFor({state:'detached'});
      assert.ok(await entry.evaluate(el=>el===document.activeElement));
      await entry.click();assert.ok(await user.isChecked());await picker.getByLabel('字数').uncheck();
      await page.evaluate(()=>window.dispatchEvent(new Event('legado-back',{cancelable:true})));
      await picker.waitFor({state:'detached'});assert.ok(await entry.evaluate(el=>el===document.activeElement));
      await parent.locator('footer button').click();await button('返回书架文件夹').waitFor();
      await row.click({button:'right',position:{x:10,y:8}});
      await button('编辑书籍信息').click();await field.waitFor();
      assert.equal(await edit.getByLabel('书籍备注').inputValue(),'独立备注');
      assert.equal(await field.inputValue(),'收藏,科幻');
      await field.focus();await field.fill('临时值');
      await field.evaluate(el=>el.scrollIntoView({block:'center'}));await inside(field);
      await inside(edit,false);
      for(const action of await edit.locator('footer button').all()){await action.scrollIntoViewIfNeeded();await inside(action);}
      await edit.getByRole('button',{name:'取消'}).click();
      await button('关闭').click();await row.waitFor();
      await style.evaluate(node=>node.remove());
    }
    await layout();await entry.click();await picker.getByLabel('书源分类').uncheck();
    await picker.getByRole('button',{name:'确定'}).click();
    assert.match(await entry.innerText(),/用户标签 · 字数/);
    await parent.locator('footer button').click();
    await row.click({button:'right',position:{x:10,y:8}});await button('编辑书籍信息').click();
    await field.fill(updated);await edit.getByRole('button',{name:'确定'}).click();await edit.waitFor({state:'detached'});
    await button('关闭').click();await page.reload();await row.waitFor();
    assert.deepEqual(await labels(),['收藏','科幻','新标签','12万字']);
    const search=page.getByLabel('筛选书架');
    for(const term of ['推理','新标签','12万字','独立备注']){
      await search.fill(term);assert.equal(await page.locator('.bookshelf .book').count(),term==='独立备注'?0:1);
    }
    await search.fill('');
    await button('更多选项').click();await button('书架管理').click();
    await page.getByLabel('搜索书架').fill('推理');
    assert.equal(await page.locator('.library-manage-row').count(),1);
    assert.deepEqual(errors,[]);
  }finally{await page.close();}
};
