const assert=require('node:assert/strict');

module.exports=async function checkReaderUnderline(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const byName=(root,role,name)=>root.getByRole(role,{name,exact:true});
  const appearance=byName(page,'button','界面'),sheet=byName(page,'dialog','界面');
  const trigger=byName(sheet,'button','下划线'),panel=byName(page,'dialog','文字下划线');
  const button=name=>byName(panel,'button',name),mode=byName(panel,'combobox','下划线样式');
  const weight=byName(panel,'slider','下划线粗细'),distance=byName(panel,'slider','下划线距离');
  const body=byName(panel,'switch','正文下划线'),title=byName(panel,'switch','标题下划线');
  const color=panel.locator('input[type=color][aria-label="下划线颜色"]'),follow=button('跟随文字颜色');
  const article=page.locator('.reader .chapter-body'),marked=article.locator('[data-highlight]');
  const styles=[['off','关闭'],['solid','实线'],['dashed','虚线'],['dotted','点线'],['double','双实线'],['wavy','波浪线'],['double-dashed','双虚线']];
  const name='公开山行',heading='第一章 清晨',excerpt='山间小路';
  const paragraphs=['晨雾沿着山间小路散去，溪流绕过石桥。','鸟鸣穿过松林，石阶上留下细小的水珠。'.repeat(5),'远处，日光照亮了山顶。'];
  const read=async expected=>{
    if(expected){
      // Read behind the settings transaction before tearing down this page.
      const saved=await page.evaluate(async()=>{
        const db=await new Promise((resolve,reject)=>{
          const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
        });
        try{
          const prefs=await new Promise((resolve,reject)=>{
            const q=db.transaction('settings').objectStore('settings').get('reader');
            q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
          });
          return [prefs.underlineMode,prefs.underlineWidth,prefs.underlineDistance,prefs.underlineColor,
            prefs.underlineBodyEnabled,prefs.underlineTitleEnabled];
        }finally{db.close();}
      });
      assert.deepEqual(saved,expected);
    }
    await page.reload();await byName(page,'button','阅读 '+name).tap();
    await article.locator('p').first().waitFor();
    assert.equal(await article.locator('h1').textContent(),heading);
    assert.deepEqual(await article.locator('p').allTextContents(),paragraphs);
  };
  const open=async()=>{
    await appearance.tap();await trigger.tap();await mode.waitFor();
  };
  const close=async dialog=>{
    await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
  };
  const controls=async(style,width,gap,showBody=true,showTitle=true)=>{
    assert.deepEqual([await mode.inputValue(),await weight.inputValue(),await distance.inputValue(),
      await body.isChecked(),await title.isChecked()],[style,String(width),String(gap),showBody,showTitle]);
  };
  const rendered=async(style,width=1,gap=4,ink='currentColor',showBody=true,showTitle=true)=>{
    const lines=await article.locator('.reader-underline').evaluateAll(nodes=>nodes.map(node=>{
      const style=getComputedStyle(node),variable=name=>style.getPropertyValue('--underline-'+name).trim().toLowerCase();
      return [node.parentElement.tagName,node.textContent,node.dataset.underline,variable('width'),variable('distance'),
        variable('color'),style.display,style.backgroundImage!=='none'];
    }));
    const expected=[];
    if(style!=='off'&&width>0){
      const values=[style,width+'px',gap+'px',ink.toLowerCase(),'inline',true];
      if(showTitle)expected.push(['H1',heading,...values]);
      if(showBody)for(const text of paragraphs)expected.push(['P',text,...values]);
    }
    assert.deepEqual(lines,expected);
    assert.equal(await article.locator('.chapter-end').textContent(),'全书完');
    assert.deepEqual(await marked.evaluate(el=>{
      const css=getComputedStyle(el);return [el.textContent,css.textDecorationLine,css.textDecorationStyle,css.backgroundColor];
    }),[excerpt,'underline','wavy','rgb(255, 241, 118)']);
  };
  try{
    await page.goto(origin);await byName(page,'button','搜索书籍').waitFor();page.setDefaultTimeout(8500);
    await page.evaluate(async({name,heading,excerpt,paragraphs})=>{
      const db=await new Promise((resolve,reject)=>{
        const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
      });
      try{
        const tx=db.transaction(['settings','books'],'readwrite');
        tx.objectStore('settings').put({welcomeShowTime:0,readingRecordEnabled:false,startPage:'books',pageMode:'scroll'},'reader');
        const id='public-underline',author='示例作者',layoutTitleLength=heading.length+1;
        const chapterPos=layoutTitleLength+paragraphs[0].indexOf(excerpt);
        const style=JSON.stringify({fill:0xfffff176,underline:{kind:'WAVY',color:0xffe53935,width:1,distance:0}});
        tx.objectStore('books').put({id,name,author,kind:'txt',added:1,lastRead:0,chapter:0,offset:0,
          finished:false,bookmarks:[],note:'',chapters:[{title:heading,content:paragraphs.join('\n')}],
          highlights:[{time:1,bookUrl:id,chapterUrl:'',bookName:name,bookAuthor:author,chapterIndex:0,chapterPos,
            chapterPosEnd:chapterPos+excerpt.length,layoutTitleLength,chapterName:heading,bookText:excerpt,style,note:'保留备注'}]},id);
        await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
      }finally{db.close();}
    },{name,heading,excerpt,paragraphs});
    await read();await rendered('off');
    for(const [index,[width,height,top,side,bottom]] of layouts.entries()){
      await page.setViewportSize({width,height});
      const insets=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      const inside=async target=>{
        const box=await target.evaluate(el=>{
          const hit=el.matches('input[role=switch]')?el.closest('label')||el:el;
          hit.scrollIntoView({block:'center',inline:'center'});
          const {x,y,width,height}=hit.getBoundingClientRect();
          return {x,y,width,height,reachable:hit.contains(document.elementFromPoint(x+width/2,y+height/2))};
        });
        assert.ok(box.reachable&&box.width>=44&&box.height>=44&&box.x>=side-1&&box.x+box.width<=width-side+1&&
          box.y>=top-1&&box.y+box.height<=height-bottom+1,JSON.stringify({width,height,target:String(target),box}));
      };
      await inside(appearance);await appearance.tap();await inside(trigger);
      await trigger.press('Enter');await mode.waitFor();await controls('off',1,4);
      const active=styles[1+index%(styles.length-1)][0];
      await mode.selectOption(active);await rendered(active);
      const scroller=panel.locator('.modal-body');
      assert.ok(await scroller.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'underline overflow '+width);
      for(const target of [button('关闭'),mode,body,title,weight,distance,color,follow,
        button('减小下划线粗细'),button('增大下划线粗细'),button('减小下划线距离'),button('增大下划线距离')]){
        await inside(target);
      }
      assert.ok(await scroller.evaluate(el=>el.scrollHeight<=el.clientHeight+1||el.scrollTop>0),'underline scrolling '+width);
      await body.tap();assert.equal(await body.isChecked(),false);await rendered(active,1,4,'currentColor',false,true);
      await body.press('Space');assert.equal(await body.isChecked(),true);
      await weight.press('ArrowRight');assert.equal(await weight.inputValue(),'1.5');
      await weight.press('ArrowLeft');assert.equal(await weight.inputValue(),'1');
      await mode.selectOption('off');await rendered('off');
      await close(panel);assert.ok(await trigger.evaluate(el=>el===document.activeElement));
      await close(sheet);await insets.evaluate(el=>el.remove());
    }
    await page.setViewportSize({width:390,height:844});await open();
    assert.deepEqual(await mode.locator('option').evaluateAll(nodes=>nodes.map(n=>[n.value,n.textContent])),styles);
    await mode.selectOption('double-dashed');
    await distance.fill('0');await rendered('double-dashed',1,0);
    assert.ok(await button('减小下划线距离').isDisabled());
    await weight.fill('0');await rendered('double-dashed',0,0);
    assert.ok(await button('减小下划线粗细').isDisabled());
    await weight.fill('10');await distance.fill('30');
    assert.ok(await button('增大下划线粗细').isDisabled());assert.ok(await button('增大下划线距离').isDisabled());
    await rendered('double-dashed',10,30);
    await weight.fill('2');await distance.fill('6');
    await button('增大下划线粗细').tap();await button('减小下划线距离').tap();
    const custom='#267ac4';
    await color.fill(custom);await title.tap();await controls('double-dashed',2.5,5.5,true,false);
    await rendered('double-dashed',2.5,5.5,custom,true,false);
    await close(panel);await close(sheet);await read(['double-dashed',2.5,5.5,custom,true,false]);
    await rendered('double-dashed',2.5,5.5,custom,true,false);
    await marked.tap();
    const highlight=byName(page,'dialog','高亮');
    assert.equal(await highlight.getByLabel('高亮备注').inputValue(),'保留备注');await close(highlight);
    await open();await controls('double-dashed',2.5,5.5,true,false);
    assert.equal(await color.inputValue(),custom);
    await title.tap();await body.tap();await follow.tap();
    await rendered('double-dashed',2.5,5.5,'currentColor',false,true);
    await close(panel);await close(sheet);await read(['double-dashed',2.5,5.5,'',false,true]);
    await rendered('double-dashed',2.5,5.5,'currentColor',false,true);
    await open();await controls('double-dashed',2.5,5.5,false,true);
    await close(panel);await close(sheet);
    const night=byName(page,'button','夜间模式');
    await night.tap();
    const titleInk=()=>article.locator('h1 > .reader-underline').evaluate(el=>{
      const style=getComputedStyle(el);
      return [style.color,style.backgroundImage.includes(style.color)];
    });
    assert.deepEqual(await titleInk(),['rgb(173, 173, 173)',true]);
    await night.tap();
    assert.deepEqual(await titleInk(),['rgb(62, 61, 59)',true]);
    await appearance.tap();
    await byName(sheet,'button','信息').tap();
    const info=byName(page,'dialog','信息'),align=byName(info,'combobox','章节标题位置');
    await align.selectOption('hidden');
    assert.equal(await article.locator('h1').isVisible(),false);
    assert.equal(await article.locator('.reader-underline').count(),0);
    await align.selectOption('left');await close(info);await close(sheet);
    await open();await body.tap();await close(panel);await close(sheet);
    const selected=await marked.evaluate(el=>{
      const range=document.createRange(),selection=getSelection();
      const before=el.previousSibling.firstChild,after=el.nextSibling.firstChild;
      range.setStart(before,before.length-2);range.setEnd(after,2);
      selection.removeAllRanges();selection.addRange(range);
      return selection.toString();
    });
    assert.equal(selected,'沿着山间小路散去');
    await byName(byName(page,'toolbar','选中文字操作'),'button','高亮').click();
    await highlight.waitFor();
    assert.equal(await highlight.locator('blockquote').textContent(),selected);
    await close(highlight);
    await open();await mode.selectOption('off');
    await button('关闭').tap();await panel.waitFor({state:'detached'});await close(sheet);
    await read(['off',2.5,5.5,'',true,true]);assert.equal(await article.locator('.reader-underline').count(),0);
    const original=article.locator('[data-highlight]').filter({hasText:excerpt});
    await original.tap();await highlight.waitFor();
    assert.equal(await highlight.locator('blockquote').textContent(),selected);
    await close(highlight);await open();await controls('off',2.5,5.5);
    assert.deepEqual(errors,[]);
    console.log('Reader underline:',layouts.length,'layouts, safe areas, touch, keyboard, line styles, colors, widths, distances, scopes, selection, highlights and reload passed');
  }finally{await page.close();}
};
