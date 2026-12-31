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
      settings.put([{id:'long',name:group,order:0,show:true,enableRefresh:true},
        {id:'short',name:'组',order:1,show:true,enableRefresh:true}],'bookGroups');
      for(const [id,name] of [['long',title],['short','短']]){
        tx.objectStore('books').put({id,name,author:'作者',kind:'txt',groups:id==='short'?['long','short']:['long'],chapter:0,offset:.5,
          lastRead:1,added:1,finished:false,bookmarks:[],note:'',
          ...(id==='long'?{intro:'长篇简介示例'.repeat(40)}:{userTags:'横向滚动的标签'.repeat(40)}),
          chapters:[{title:'第一章',content:'甲'},{title:'第二章',content:'乙'}]},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    },{title,group});
    await page.reload();await shelf.waitFor();
    const read=shelf.locator('[data-book-id=long] .book-open'),folder=folders.locator('[data-shelf-group=long]');
    assert.equal(await read.getAttribute('aria-label'),'阅读 '+title);
    assert.equal(await folder.getAttribute('aria-label'),'打开分组 '+group+'，2 本书');
    const toggle=panel.getByRole('checkbox',{name:'网格标题居中'}),row=toggle.locator('..');
    const small=panel.getByRole('checkbox',{name:'网格小号标题'}),smallRow=small.locator('..');
    const font=locator=>locator.evaluate(node=>getComputedStyle(node).fontSize);
    const bookTitle=read.locator('h2'),folderTitle=folder.locator('.shelf-folder-name');
    const gridFonts=async(compact,immersive=false)=>{
      assert.equal(await font(bookTitle),compact?'11px':'12px');
      assert.equal(await font(folderTitle),compact?'11px':immersive?'12px':'14px');
    };
    const badgeFonts=()=>Promise.all([font(read.locator('.shelf-unread')),font(folder.locator('.shelf-folder-count'))]);
    const alignment=async centered=>{
      const positions=await page.evaluate(()=>{
        const box=s=>document.querySelector(s).getBoundingClientRect();
        const measure=(selector,text)=>{
          const node=document.querySelector(selector),style=getComputedStyle(node),rect=box(selector);
          const range=document.createRange();range.selectNodeContents(text?node.querySelector(text):node);
          const label=range.getBoundingClientRect();
          const left=label.left-rect.left-parseFloat(style.paddingLeft);
          const right=rect.right-label.right-parseFloat(style.paddingRight);
          return {left,right,start:style.direction==='rtl'?right:left,width:label.width};
        };
        const book='[data-book-id=short] ',group='[data-shelf-group=short] ';
        const labels=[measure(book+'h2','.shelf-book-name')];
        if(document.querySelector('.shelf-folders.grid'))labels.push(measure(group+'.shelf-folder-name'));
        const fixed=[book+'.shelf-cover',book+'.shelf-unread',group+'.group-cover',group+'.shelf-folder-count'];
        const others=fixed.filter(s=>document.querySelector(s)).map(s=>{
          const b=box(s);return [b.left,b.top,b.width,b.height];
        });
        if(labels.length===2)others.push(measure(group+'.shelf-folder-count'));
        return {labels,others};
      });
      for(const {left,right,start,width} of positions.labels){
        assert.ok(width>0&&left+right>8&&(centered?Math.abs(left-right)<3:Math.abs(start)<2),JSON.stringify({centered,positions}));
      }
      return positions.others;
    };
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
    assert.ok(await toggle.isChecked());assert.ok(!await small.isChecked());
    await gridFonts(false);
    for(const [width,height,top,side,bottom] of layouts){
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await page.setViewportSize({width,height});
      await smallRow.evaluate(n=>n.scrollIntoView({block:'center'}));
      const bounds=await smallRow.boundingBox(),badges=await badgeFonts();
      assert.ok(bounds.height>=44&&bounds.width>=44&&bounds.x>=side-1&&bounds.x+bounds.width<=width-side+1&&
        bounds.y>=top-1&&bounds.y+bounds.height<=height-bottom+1,JSON.stringify({width,bounds}));
      await smallRow.tap();assert.ok(await small.isChecked());
      await gridFonts(true);await alignment(true);
      assert.deepEqual(await badgeFonts(),badges);
      await row.evaluate(n=>n.scrollIntoView({block:'center'}));
      const target=await row.boundingBox();
      assert.ok(target.height>=44&&target.width>=44&&target.x>=side-1&&target.x+target.width<=width-side+1&&
        target.y>=top-1&&target.y+target.height<=height-bottom+1,JSON.stringify({width,target}));
      const fixed=await alignment(true);
      await row.tap();assert.ok(!await toggle.isChecked());
      assert.deepEqual(await alignment(false),fixed);
      await toggle.press('Space');assert.ok(await toggle.isChecked());await alignment(true);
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
      await small.press('Space');assert.ok(!await small.isChecked());
      await gridFonts(false);await check(4,side);
      await style.evaluate(el=>el.remove());
    }
    await small.check();await toggle.uncheck();
    await page.evaluate(()=>document.documentElement.dir='rtl');await alignment(false);
    await close();await page.reload();await shelf.waitFor();await check(4);await alignment(false);
    await gridFonts(true);
    await folder.tap();await button('返回书架文件夹').waitFor();
    assert.equal(await font(bookTitle),'11px');
    assert.equal(await read.locator('h2').evaluate(n=>n.offsetHeight),64);await alignment(false);
    await button('返回书架文件夹').tap();await open();
    await choose('列表');assert.equal(await toggle.count(),0);assert.equal(await small.count(),0);
    assert.equal(await font(bookTitle),'16px');assert.equal(await font(folderTitle),'14px');await check(4);await slider.press('ArrowLeft');await check(3);
    await choose('紧凑列表');assert.equal(await toggle.count(),0);await check(3);await slider.press('End');await check(5);
    assert.equal(await small.count(),0);assert.equal(await font(bookTitle),'16px');
    await choose('三列');await choose('覆盖');await gridFonts(true);
    await alignment(false);await toggle.check();await alignment(true);
    const caption=bookTitle;
    assert.equal(await caption.evaluate(n=>n.clientHeight-parseFloat(getComputedStyle(n).paddingTop)-
      parseFloat(getComputedStyle(n).paddingBottom)),32);
    await panel.getByLabel('沉浸网格',{exact:true}).check();
    await gridFonts(true);
    await small.uncheck();await gridFonts(false,true);await small.check();await gridFonts(true);
    assert.equal(await caption.evaluate(n=>n.offsetHeight),32);
    await alignment(true);await toggle.uncheck();await alignment(false);
    await choose('隐藏');assert.equal(await caption.isVisible(),false);
    assert.equal(await folders.locator('.shelf-folder-name').first().isVisible(),false);
    await choose('显示');await check(5);await alignment(false);await gridFonts(true);
    assert.equal(await read.getAttribute('aria-label'),'阅读 '+title);
    assert.equal(await folder.getAttribute('aria-label'),'打开分组 '+group+'，2 本书');
    await panel.getByLabel('文件夹布局',{exact:true}).selectOption('horizontal');
    const heading=folders.locator('.shelf-folder-heading>span').first();
    const single=await heading.evaluate(n=>n.scrollWidth>n.clientWidth&&n.clientHeight<32);
    assert.ok(single);
    const preview=folders.locator('.shelf-folder-book>span').first();
    const previewAlign=async()=>Promise.all([heading,preview].map(l=>l.evaluate(n=>getComputedStyle(n).textAlign)));
    const previewFonts=await Promise.all([font(heading),font(preview)]);
    await small.uncheck();assert.equal(await font(bookTitle),'12px');
    assert.deepEqual(await Promise.all([font(heading),font(preview)]),previewFonts);
    const before=await previewAlign();await toggle.check();await alignment(true);
    assert.deepEqual(await previewAlign(),before);
    await slider.press('Home');
    assert.equal(await folders.locator('.shelf-folder-book>span').first().evaluate(n=>getComputedStyle(n).webkitLineClamp),'2');
    const center=panel.getByLabel('封面垂直居中',{exact:true}),centerRow=center.locator('..');
    const intro=panel.getByLabel('显示书籍简介'),below=panel.getByLabel('简介显示在书卡下方');
    const listPositions=async(centered,selectors)=>{
      const rows=await page.evaluate(selectors=>selectors.map(selector=>{
        const button=document.querySelector(selector),box=button.getBoundingClientRect();
        const rect=s=>button.querySelector(s).getBoundingClientRect();
        const image=rect('.shelf-cover,.group-cover'),text=rect('.book-meta,.shelf-folder-info');
        const below=button.querySelector(':scope>.shelf-intro')?.getBoundingClientRect();
        return {extra:text.height-image.height,offset:image.top-text.top,
          fixed:[box.width,box.height,text.left-box.left,text.top-box.top,text.width,text.height,image.width,image.height],
          fits:button.scrollWidth<=button.clientWidth+1&&image.right<text.left&&
            (!below||below.top>=Math.max(image.bottom,text.bottom)-1&&Math.abs(below.width-box.width)<1)};
      }),selectors);
      for(const {extra,offset,fits} of rows)assert.ok(extra>8&&Math.abs(offset-(centered?extra/2:0))<1&&fits,
        JSON.stringify({centered,selectors,rows}));
      return rows.map(r=>r.fixed);
    };
    const bookList=['[data-book-id=long] .book-open','[data-book-id=short] .book-open'];
    const folderList=['[data-shelf-group=long]'],all=[...bookList,...folderList];
    await page.setViewportSize({width:390,height:844});
    await choose('列表');assert.equal(await center.count(),0);
    await intro.check();assert.ok(await center.isChecked());
    await panel.getByLabel('显示标签',{exact:true}).check();
    await slider.press('End');
    await panel.getByLabel('列表封面宽度跟随布局').uncheck();
    await panel.getByRole('slider',{name:'列表封面宽度',exact:true}).press('Home');
    const strip=folders.locator('.shelf-folder-cover').first(),stripBox=await strip.boundingBox();
    await center.uncheck();await listPositions(false,bookList);
    assert.deepEqual(await strip.boundingBox(),stripBox);
    await center.check();
    await panel.getByLabel('文件夹布局',{exact:true}).selectOption('standard');
    for(const [width,height,top,side,bottom] of layouts){
      const style=await page.addStyleTag({content:css({top,bottom,left:side,right:side})});
      await page.setViewportSize({width,height});
      await centerRow.evaluate(n=>n.scrollIntoView({block:'center'}));
      const hit=await centerRow.boundingBox();
      assert.ok(hit.width>=44&&hit.height>=44&&hit.x>=side-1&&hit.x+hit.width<=width-side+1&&
        hit.y>=top-1&&hit.y+hit.height<=height-bottom+1&&await centerRow.evaluate(n=>{
          const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.x+8,r.y+r.height/2));
        }),JSON.stringify({width,hit}));
      const fixed=await listPositions(true,all);
      await centerRow.tap();assert.ok(!await center.isChecked());
      assert.deepEqual(await listPositions(false,all),fixed);
      await center.press('Space');await listPositions(true,all);
      assert.ok(await shelf.locator('.shelf-tags').first().evaluate(n=>n.scrollWidth>n.clientWidth));
      await style.evaluate(n=>n.remove());
    }
    await page.setViewportSize({width:390,height:844});
    await below.check();assert.ok(await read.locator(':scope>.shelf-intro').isVisible());
    await listPositions(true,all);
    await choose('紧凑列表');await listPositions(true,[bookList[0],...folderList]);
    await center.uncheck();await listPositions(false,[bookList[0],...folderList]);
    await choose('列表');await intro.uncheck();assert.equal(await center.count(),0);
    await listPositions(false,all);await intro.check();assert.ok(!await center.isChecked());
    await panel.getByLabel('文件夹使用独立布局').check();
    await choose('三列');await listPositions(false,folderList);
    const image=read.locator('.shelf-cover'),gridBox=await image.boundingBox();
    await center.check();await listPositions(true,folderList);assert.deepEqual(await image.boundingBox(),gridBox);
    await panel.locator('.shelf-folder-orientation-choice').selectOption('3');assert.equal(await center.count(),0);
    await choose('列表');await center.uncheck();await close();
    await page.reload();await read.waitFor();await listPositions(false,bookList);
    await folder.tap();await button('返回书架文件夹').waitFor();await listPositions(false,bookList);
    await open();await center.press('Space');await close();await listPositions(true,bookList);
    console.log('List cover alignment:',layouts.length,'layouts, inline and below intro, tags, folders, compact, grid, horizontal, group, touch, keyboard and reload passed');
    assert.deepEqual(errors,[]);
    console.log('Small grid titles:',layouts.length,'layouts, book and folder fonts, badges, overlays, horizontal preview, keyboard, touch and reload passed');
    console.log('Grid title alignment:',layouts.length,'layouts, centered and start, RTL, touch, keyboard, folders, overlays and reload passed');
    console.log('Shelf title lines:',layouts.length,'layouts, 1-5 lines, badges, folders, keyboard, safe areas, fixed overlays and reload passed');
  }finally{await page.close();}
}
