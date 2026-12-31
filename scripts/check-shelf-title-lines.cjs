const assert=require('node:assert/strict');

module.exports=async function checkShelfTitleLines(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const panel=page.locator('.bookshelf-config'),slider=panel.getByRole('slider',{name:'标题最大行数'});
  const button=name=>page.getByRole('button',{name,exact:true});
  const open=async()=>{await button('更多选项').click();await button('书架布局').click();await slider.waitFor();};
  const close=async()=>{await panel.locator('footer button').click();await panel.waitFor({state:'detached'});};
  const choose=name=>panel.getByRole('radio',{name,exact:true}).check();
  const shelf=page.locator('.bookshelf'),folders=page.locator('.shelf-folders');
  const title='长书名和章节示例'.repeat(24),group='LongFolderName'.repeat(20);
  try{
    await page.goto(origin);await button('搜索书籍').waitFor();page.setDefaultTimeout(8000);
    await page.evaluate(async({title,group})=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['books','settings'],'readwrite'),settings=tx.objectStore('settings');
      settings.put({startPage:'books',welcomeShowTime:0,shelfGroupStyle:'folder',shelfProgress:4,layout:'grid',
        shelfColumns:3,shelfListColumns:2,shelfSort:'name',shelfUnread:true},'reader');
      settings.put([{id:'long',name:group,order:0,show:true,enableRefresh:true}],'bookGroups');
      for(const [id,name] of [['long',title],['short','短']]){
        tx.objectStore('books').put({id,name,author:'作者',kind:'txt',groups:['long'],chapter:0,offset:.5,
          lastRead:1,added:1,finished:false,bookmarks:[],note:'',
          chapters:[{title:'第一章',content:'甲'},{title:'第二章',content:'乙'}]},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    },{title,group});
    await page.reload();await shelf.waitFor();
    const read=shelf.locator('[data-book-id=long] .book-open'),folder=folders.locator('[data-shelf-group=long]');
    assert.equal(await read.getAttribute('aria-label'),'阅读 '+title);
    assert.equal(await folder.getAttribute('aria-label'),'打开分组 '+group+'，2 本书');
    const check=async(lines,side=0)=>{
      const state=await page.evaluate(()=>{
        const one=s=>document.querySelector(s),box=s=>one(s).getBoundingClientRect();
        const card='[data-book-id=long] ',isGrid=!!one('.bookshelf.grid');
        const text=isGrid?'.book-meta h2':'.shelf-book-name';
        const rows=s=>Math.round(box(s).height/parseFloat(getComputedStyle(one(s)).lineHeight));
        const target=s=>{
          const r=box(s);
          return r.width>=44&&r.height>=44&&r.left>=-1&&r.right<=innerWidth+1;
        };
        const label='.shelf-folder-name',badge=box(card+'.shelf-unread'),name=box(card+text);
        return {book:rows(card+text),short:rows('[data-book-id=short] '+text),folder:rows(label),
          fits:[one('.bookshelf'),one('.shelf-folders')].every(n=>n.scrollWidth<=n.clientWidth+1),
          count:box(label).bottom<=box('.shelf-folder-count').top+1,
          unread:badge.width>=16&&(isGrid||badge.left>=name.right-1)&&badge.right<=box(card+'.book-open').right+1,
          controls:target(card+'.book-open')&&target('[data-shelf-group=long]'),
          left:Math.min(name.left,box(label).left),right:Math.min(innerWidth-name.right,innerWidth-box(label).right)};
      });
      assert.ok(state.book===lines&&state.folder===lines&&state.short===1&&state.count&&state.unread&&
        state.fits&&state.controls&&state.left>=side-1&&state.right>=side-1,JSON.stringify({lines,side,state}));
    };
    await check(2);await open();assert.equal(await slider.inputValue(),'2');
    for(const [width,height,top,side,bottom] of layouts){
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await page.setViewportSize({width,height});
      await slider.evaluate(n=>n.scrollIntoView({block:'center'}));
      const box=await slider.boundingBox();
      assert.ok(box.width>=44&&box.height>=44&&box.x>=side-1&&box.x+box.width<=width-side+1&&
        box.y>=top-1&&box.y+box.height<=height-bottom+1&&await slider.evaluate(n=>{
          const r=n.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===n;
        }),JSON.stringify({width,height,box}));
      assert.ok(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
      await slider.press('Home');await check(1,side);
      await slider.press('End');await check(5,side);
      assert.equal(await slider.getAttribute('aria-valuetext'),'5 行');
      await slider.press('ArrowLeft');await check(4,side);
      await style.evaluate(el=>el.remove());
    }
    await close();await page.reload();await shelf.waitFor();await check(4);
    await folder.tap();await button('返回书架文件夹').waitFor();
    assert.equal(await read.locator('h2').evaluate(n=>n.offsetHeight),64);
    await button('返回书架文件夹').tap();await open();
    await choose('列表');await check(4);await slider.press('ArrowLeft');await check(3);
    await choose('紧凑列表');await check(3);await slider.press('End');await check(5);
    await choose('三列');await choose('覆盖');
    const caption=read.locator('h2');
    assert.equal(await caption.evaluate(n=>n.clientHeight-parseFloat(getComputedStyle(n).paddingTop)-
      parseFloat(getComputedStyle(n).paddingBottom)),32);
    await panel.getByLabel('沉浸网格',{exact:true}).check();
    assert.equal(await caption.evaluate(n=>n.offsetHeight),32);
    await choose('隐藏');assert.equal(await caption.isVisible(),false);
    assert.equal(await folders.locator('.shelf-folder-name').first().isVisible(),false);
    await choose('显示');await check(5);
    await panel.getByLabel('文件夹布局',{exact:true}).selectOption('horizontal');
    const heading=folders.locator('.shelf-folder-heading>span').first();
    const single=await heading.evaluate(n=>n.scrollWidth>n.clientWidth&&n.clientHeight<32);
    assert.ok(single);
    await slider.press('Home');
    assert.equal(await folders.locator('.shelf-folder-book>span').first().evaluate(n=>getComputedStyle(n).webkitLineClamp),'2');
    assert.deepEqual(errors,[]);
    console.log('Shelf title lines:',layouts.length,'layouts, 1-5 lines, badges, folders, keyboard, safe areas, fixed overlays and reload passed');
  }finally{await page.close();}
}
