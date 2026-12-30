const assert=require('node:assert/strict');

module.exports=async function checkShelfDrag(browser,origin,layouts,css){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const main=page.locator('main.main-content'),cards=main.locator('.bookshelf .book');
  const top=()=>main.evaluate(n=>n.scrollTop);
  const ids=()=>cards.evaluateAll(items=>items.map(n=>n.dataset.bookId));
  const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  const target=()=>page.locator('[data-drop-target]').getAttribute('data-book-id',{timeout:1500});
  const stopped=async()=>{
    const before=await top();
    await settle();
    assert.equal(await top(),before);
    assert.equal(await page.locator('[data-drop-target]').count(),0);
  };
  const setup=async(layout,floating=false)=>{
    await page.evaluate(async({layout,floating})=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
      const tx=db.transaction(['books','settings'],'readwrite');
      tx.objectStore('settings').put({welcomeShowTime:0,startPage:'books',layout,shelfSort:'manual',shelfSortDirection:'asc',
        shelfListColumns:2,shelfColumns:4,shelfGroupStyle:'tabs',shelfFastScroller:true,floatingBottomBar:floating},'reader');
      for(let i=0;i<64;i++){
        const id='drag-'+i;
        tx.objectStore('books').put({id,name:'样书 '+i,author:'作者',kind:'txt',groups:[],order:i+1,added:i+1,
          lastRead:64-i,chapter:0,offset:.25,finished:false,bookmarks:[],note:'',chapters:[{title:'正文',content:'样本'}]},id);
      }
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=reject;});db.close();
    },{layout,floating});
    await page.reload();await cards.last().waitFor();await main.evaluate(n=>{n.scrollTop=0;});await settle();
  };
  const bounds=()=>main.evaluate(n=>{
    const box=n.getBoundingClientRect(),bottom=box.bottom-parseFloat(getComputedStyle(n).paddingBottom);
    return {up:box.top+12,down:bottom-12,mid:(box.top+bottom)/2,bottom,top:box.top};
  });
  const begin=async(index=0)=>{
    const box=await cards.nth(index).locator('.shelf-reorder').boundingBox();
    const x=box.x+box.width/2,y=box.y+box.height/2;
    assert.ok(box.width>=44&&box.height>=44);
    await page.evaluate(()=>document.addEventListener('pointerdown',e=>{window.dragPointer=e.pointerId;},{once:true}));
    await page.mouse.move(x,y);await page.mouse.down();
    return {x,y};
  };
  try{
    await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
    page.setDefaultTimeout(8000);
    const modes=['list','compact','grid','list','grid','compact','list'];
    for(const [i,[width,height,above,side,below]] of layouts.entries()){
      await page.setViewportSize({width,height});
      await setup(modes[i],i===1||i===4);
      const style=await page.addStyleTag({content:css({top:above,bottom:below,left:side,right:side})});
      await settle();
      const before=await ids(),view=await bounds();
      assert.ok(view.top>=above&&view.bottom<=height-below+1);
      const {x,y}=await begin();
      try{
        assert.ok(x>=side&&x<width-44-side&&y>view.top&&y<view.bottom);
        await page.mouse.move(x,y+3);await stopped();
        await page.mouse.move(x,view.down);
        await page.waitForFunction(()=>document.querySelector('main').scrollTop>120);
        const first=await target();
        await page.waitForFunction(id=>{const n=document.querySelector('[data-drop-target]');return n&&n.dataset.bookId!==id;},first);
        assert.deepEqual(await ids(),before);
        await page.mouse.move(x,view.mid);
        const paused=await top();await settle();assert.equal(await top(),paused);
        await page.mouse.move(x,view.up);
        await page.waitForFunction(y=>document.querySelector('main').scrollTop<y-40,paused);
        await page.keyboard.press('Escape');await stopped();
      }finally{await page.mouse.up();}
      assert.deepEqual(await ids(),before);
      await main.evaluate(n=>{n.scrollTop=0;});
      await begin();
      let drop;
      try{
        await page.mouse.move(x,view.down);
        await page.waitForFunction(()=>document.querySelector('main').scrollTop>200);
        await page.mouse.move(x,view.mid);
        drop=await target();
      }finally{await page.mouse.up();}
      const pos=before.indexOf(drop);
      assert.ok(pos>0);
      const expected=[...before];expected.splice(pos,0,expected.shift());
      await page.waitForFunction(index=>document.querySelectorAll('.bookshelf .book')[index].dataset.bookId==='drag-0',pos);
      await stopped();
      assert.deepEqual(await ids(),expected);
      assert.equal(await page.locator('.reader,[role=dialog]').count(),0);
      await style.evaluate(n=>n.remove());
      await page.reload();await cards.last().waitFor();
      assert.deepEqual(await ids(),expected);
    }
    await page.setViewportSize({width:390,height:844});await setup('list',true);
    const view=await bounds(),before=await ids();
    for(const action of ['rail','bottom','cancel','blur','lost','other','resize']){
      await main.evaluate(n=>{n.scrollTop=0;});
      const {x}=await begin();
      try{
        await page.mouse.move(x,view.down);
        await page.waitForFunction(()=>document.querySelector('main').scrollTop>60);
        if(action==='rail')await page.mouse.move(378,view.down);
        if(action==='bottom')await page.mouse.move(195,view.bottom+36);
        if(action==='blur')await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
        if(action==='resize'){
          await page.setViewportSize({width:844,height:390});
          await settle();
          await page.mouse.move(x,(await bounds()).down);
        }
        if(action==='other')await page.evaluate(()=>document.body.dispatchEvent(
          new PointerEvent('pointerdown',{pointerType:'touch',pointerId:61,isPrimary:false,bubbles:true})));
        if(action==='lost'){
          await cards.first().locator('.shelf-reorder').evaluate(n=>n.releasePointerCapture(window.dragPointer));
          await page.mouse.move(x-3,view.down-1);
        }
        if(action==='cancel')await page.evaluate(()=>{
          const grip=document.querySelector('.shelf-reorder');
          grip.dispatchEvent(new PointerEvent('pointercancel',{pointerId:window.dragPointer,bubbles:true}));
        });
        await stopped();
      }finally{
        await page.mouse.up();
        if(action==='resize'){
          await page.setViewportSize({width:390,height:844});
          await settle();
        }
      }
      assert.deepEqual(await ids(),before);
    }
    await main.evaluate(n=>{n.scrollTop=n.scrollHeight-n.clientHeight-150;});await settle();
    const lastVisible=await cards.evaluateAll(items=>items.findIndex(n=>{
      const box=n.querySelector('.shelf-reorder').getBoundingClientRect();
      const area=document.querySelector('main').getBoundingClientRect();
      return box.top>area.top+40&&box.bottom<area.bottom-120;
    }));
    assert.ok(lastVisible>=0&&lastVisible<63);
    const endGrip=await begin(lastVisible);
    try{
      await page.mouse.move(endGrip.x,view.down);
      await page.waitForFunction(()=>{const n=document.querySelector('main');return n.scrollHeight-n.scrollTop-n.clientHeight<1;});
      await settle();assert.equal(await target(),'drag-63');
    }finally{await page.mouse.up();}
    await page.waitForFunction(id=>document.querySelector('.bookshelf .book:last-child').dataset.bookId===id,before[lastVisible]);
    await stopped();
    await main.evaluate(n=>{n.scrollTop=150;});await settle();
    const firstGrip=await begin(2);
    try{
      await page.mouse.move(firstGrip.x,view.up);
      await page.waitForFunction(()=>!document.querySelector('main').scrollTop);
      await settle();assert.equal(await target(),'drag-0');
    }finally{await page.mouse.up();}
    await page.waitForFunction(()=>document.querySelector('.bookshelf .book').dataset.bookId==='drag-2');
    await stopped();
    const moved=await ids();
    if(browser.browserType().name()==='chromium'){
      await main.evaluate(n=>{n.scrollTop=0;});await settle();
      const input=await page.context().newCDPSession(page);
      const send=(type,touchPoints)=>input.send('Input.dispatchTouchEvent',{type,touchPoints});
      try{
        const box=await cards.first().locator('.shelf-reorder').boundingBox(),x=box.x+22;
        await send('touchStart',[{x,y:box.y+22}]);
        await send('touchMove',[{x,y:view.down}]);
        await page.waitForFunction(()=>document.querySelector('main').scrollTop>240);
        await send('touchCancel',[]);await stopped();
        assert.deepEqual(await ids(),moved);
      }finally{await input.detach();}
    }
    assert.deepEqual(errors,[]);
    console.log('Shelf drag:',layouts.length,'layouts, both ends, live targets, cancellation on resize and lost capture, floating bar, fast scroller and saved order passed');
  }finally{await page.close();}
};
