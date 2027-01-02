const assert=require('node:assert/strict');

module.exports=async function checkTxtVolumeRule(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const panel=page.getByRole('dialog',{name:'TXT目录规则',exact:true});
  const button=name=>panel.getByRole('button',{name,exact:true});
  const field=name=>panel.getByRole('textbox',{name,exact:true});
  const volume=field('分卷正则'),chapter=field('章节正则'),example=field('示例');
  const output=panel.locator('[aria-label="目录测试结果"]'),alert=panel.getByRole('alert');
  const name='卷章示例',chapterRule='^第[一二三]+[卷章].*$',volumeRule='^第[一二三]+卷';
  const text='第一卷 山行\n卷首正文\n第一章 清晨\n山路\n第二卷 归途';
  const preview=async expected=>{
    await button('测试').tap();await output.waitFor();
    assert.deepEqual((await output.textContent()).split('\n').map(s=>s.replace(/\s+/g,' ')),expected);
  };
  const saved=()=>page.evaluate(async()=>{
    const db=await new Promise((resolve,reject)=>{
      const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
    });
    try{return await new Promise((resolve,reject)=>{
      const q=db.transaction('settings').objectStore('settings').get('txtTocRules');
      q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
    });}finally{db.close();}
  });
  const open=async()=>{
    await page.locator('.welcome-screen').waitFor({state:'detached'});
    await page.locator('.bottom-nav [aria-label="我的"]').tap();
    await page.locator('.my-page .setting-row').filter({hasText:'TXT目录规则'}).tap();
    await panel.waitFor();await panel.locator('.txt-rule-row').first().waitFor();
  };
  try{
    await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
    page.setDefaultTimeout(8500);await open();
    const original=await saved();
    await button('目录规则菜单').tap();await button('帮助').tap();
    const help=panel.getByRole('dialog',{name:'目录规则帮助'});
    assert.match(await help.textContent(),/章节正则.*分卷正则.*第一卷/s);
    await help.getByRole('button',{name:'取消'}).tap();
    await button('添加目录规则').tap();await field('名称').fill(name);
    await button('填入分卷示例').tap();
    await preview(['分卷 第一卷 山行','章节 第一章 清晨','分卷 第二卷 归途']);
    await chapter.fill(chapterRule);await volume.fill(volumeRule);await example.fill(text);
    assert.equal(await output.count(),0);
    for(const [width,height,top,side,bottom] of layouts){
      await page.setViewportSize({width,height});
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      const inside=async(target,header=false)=>{
        const box=await target.boundingBox();
        assert.ok(box&&box.width>=44&&box.height>=44&&box.x>=side-1&&box.x+box.width<=width-side+1&&
          box.y>=top+(header?0:56)-1&&box.y+box.height<=page.viewportSize().height-bottom+1,
          JSON.stringify({width,height,box,target:String(target)}));
        assert.ok(await target.evaluate(el=>{
          const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }),String(target));
      };
      await inside(button('关闭'),true);await inside(button('保存'),true);
      for(const target of [field('名称'),chapter,volume,field('JS处理'),example,button('测试')]){
        await target.evaluate(el=>el.scrollIntoView({block:'center'}));await inside(target);
      }
      await chapter.tap();await page.keyboard.press('Tab');assert.ok(await volume.evaluate(el=>el===document.activeElement));
      await page.setViewportSize({width,height:Math.max(240,height-260)});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      await inside(volume);await inside(button('保存'),true);
      await volume.fill(volumeRule);await page.keyboard.press('Tab');
      assert.ok(await field('JS处理').evaluate(el=>el===document.activeElement));
      await page.setViewportSize({width,height});
      await preview(['分卷 第一卷 山行','章节 第一卷 山行','章节 第一章 清晨','分卷 第二卷 归途']);
      assert.ok(await panel.locator('.modal-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await style.evaluate(el=>el.remove());
    }
    assert.deepEqual(await saved(),original);
    await button('保存').tap();await button('编辑 '+name).waitFor();
    const after=await saved(),stored=after.find(rule=>rule.name===name);
    assert.equal(stored.rule,chapterRule);assert.equal(stored.volumeRule,volumeRule);
    await page.reload();await open();await button('编辑 '+name).tap();
    assert.equal(await volume.inputValue(),volumeRule);assert.equal(await example.inputValue(),text);
    await volume.fill('[');await button('测试').tap();assert.match(await alert.textContent(),/分卷正则/);
    await page.keyboard.press('Escape');
    await panel.getByRole('dialog',{name:'保存目录规则'}).getByRole('button',{name:'保存',exact:true}).tap();
    assert.match(await alert.textContent(),/分卷正则/);assert.equal(await volume.inputValue(),'[');
    assert.deepEqual(await saved(),after);
    await volume.fill('');await chapter.fill('(');await button('保存').tap();
    assert.match(await alert.textContent(),/章节正则/);assert.deepEqual(await saved(),after);
    await chapter.fill(chapterRule);
    await preview(['章节 第一卷 山行','章节 第一章 清晨','章节 第二卷 归途']);
    await button('保存').tap();await button('编辑 '+name).tap();
    assert.equal(await volume.inputValue(),'');assert.equal(await chapter.inputValue(),chapterRule);
    assert.equal((await saved()).find(rule=>rule.id===stored.id).volumeRule||'','');
    assert.deepEqual(errors,[]);
    console.log('TXT volume rule:',layouts.length,'layouts, safe areas, keyboard, touch, previews, invalid save, persistence and clear passed');
  }finally{await page.close();}
};
