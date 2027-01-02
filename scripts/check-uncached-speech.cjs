const http=require('node:http'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright');
function wave(){const count=5600,data=Buffer.alloc(44+count*2);data.write('RIFF');data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(8000,24);data.writeUInt32LE(16000,28);data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(count*2,40);for(let i=0;i<count;i++)data.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*440/8000)*1500),44+i*2);return data;}
async function main(){
 const {html,css}=await require('./build-uncached-speech-check.cjs')(),requests=[],cancellations=[];let retry=0;
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');if(url.pathname==='/'){res.setHeader('Content-Type','text/html');res.end(html);return;}if(url.pathname==='/favicon.ico'||url.pathname.startsWith('/legado/')){res.writeHead(204);res.end();return;}
  const entry={path:url.pathname,text:url.searchParams.get('text'),authorization:req.headers.authorization,audio:req.headers['x-public-audio']};requests.push(entry);let done=false;res.on('finish',()=>done=true);res.on('close',()=>{if(!done)cancellations.push(url.pathname);});
  if(url.pathname==='/slow-chapter')return;
  if(url.pathname==='/chapter'||url.pathname==='/retry-chapter'){
   const ok=req.headers.authorization==='Bearer public-source',failed=url.pathname==='/retry-chapter'&&retry++===0;
   res.writeHead(!ok?401:failed?503:200,{'Content-Type':'text/plain;charset=utf-8'});res.end(ok&&!failed?'下一章\n我來到\n窗前。':'public error');return;
  }
  if(url.pathname==='/audio'){res.writeHead(entry.audio==='voice'?200:401,{'Content-Type':'audio/wav'});res.end(wave());return;}
  res.writeHead(404);res.end();
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
 try{
  const engine=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
  if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.headless=false;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--headless=new','--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(','),'--autoplay-policy=no-user-gesture-required'];}
  browser=await engines[engine].launch(options);const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port);
  const navigation=await browser.newPage({viewport:{width:390,height:844}});
  navigation.on('pageerror',e=>errors.push(e.message));
  await navigation.goto(page.url());
  assert.deepEqual(await navigation.evaluate(()=>window.checkMainNavigationOrder()),{passed:true});
  await navigation.reload();
  assert.deepEqual(await navigation.evaluate(()=>window.checkMainNavigationLabels()),{passed:true});
  console.log('Main navigation labels: four modes, hidden tab, reload, select and back passed');
  await navigation.reload();
  assert.deepEqual(await navigation.evaluate(()=>window.checkMainNavigationIcons()),{passed:true});
  console.log('Main navigation icons: local thumbnail, selection, hide, remove, restore and restart passed');
  await navigation.reload();
  assert.deepEqual(await navigation.evaluate(()=>window.checkNavigationIconPacks()),{passed:true});
  console.log('Bottom navigation icon packs: ZIP, selection, palette, deletion and restore passed');
  await navigation.reload();
  assert.deepEqual(await navigation.evaluate(()=>window.checkMainPageSwipe()),{passed:true});
  console.log('Main page swipe: shelf groups, folder boundaries, hidden tabs, back and restore passed');
  await navigation.reload();
  assert.deepEqual(await navigation.evaluate(()=>window.checkBottomNavigationVisibility()),{passed:true});
  console.log('Bottom navigation visibility: hide, choose, swipe, back, restore and show again passed');
  await navigation.reload();
  assert.deepEqual(await navigation.evaluate(()=>window.checkMainNavigationTransition()),{passed:true});
  console.log('Main navigation transitions: three styles, forward, back, dialog, quick switch, restore and e-ink passed');
  await navigation.reload();
  assert.deepEqual(await navigation.evaluate(()=>window.checkFloatingBottomBar()),{passed:true});
  console.log('Floating bottom bar: hide, show, custom order, icon, tap, swipe, restart and restore passed');
  await navigation.close();
  console.log('Main navigation order: hidden tab, restart, launch and back passed');
  const shelf=await browser.newPage({viewport:{width:390,height:700}});
  shelf.on('pageerror',e=>errors.push(e.message));
  await shelf.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',700,390],['restore',507,768],['finish',844,390]]){
    await shelf.setViewportSize({width,height});
    assert.deepEqual(await shelf.evaluate(step=>window.checkShelfOrientation(step),step),{passed:true});
  }
  await shelf.close();
  console.log('Shelf and folder orientation: resize with dialog, ZIP restore, ignore layout, invalid values and restart passed');
  const lists=await browser.newPage({viewport:{width:390,height:700}});
  lists.on('pageerror',e=>errors.push(e.message));
  await lists.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await lists.setViewportSize({width,height});
    assert.deepEqual(await lists.evaluate(step=>window.checkShelfListColumns(step),step),{passed:true});
  }
  await lists.close();
  console.log('Shelf and folder list columns: orientation, compact, grid, ZIP restore, ignore layout and restart passed');
  const grid=await browser.newPage({viewport:{width:390,height:700}});
  grid.on('pageerror',e=>errors.push(e.message));
  await grid.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await grid.setViewportSize({width,height});
    assert.deepEqual(await grid.evaluate(step=>window.checkShelfGridSizing(step),step),{passed:true});
  }
  await grid.close();
  console.log('Shelf and folder grid sizing: fixed, adaptive, fill, ZIP restore, ignore layout and restart passed');
  const immersive=await browser.newPage({viewport:{width:390,height:700}});
  immersive.on('pageerror',e=>errors.push(e.message));
  await immersive.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await immersive.setViewportSize({width,height});
    assert.deepEqual(await immersive.evaluate(step=>window.checkShelfImmersive(step),step),{passed:true});
  }
  await immersive.close();
  console.log('Immersive grid: books, folders, title modes, ZIP restore, ignore layout and restart passed');
  const titles=await browser.newPage({viewport:{width:390,height:700}});
  titles.on('pageerror',e=>errors.push(e.message));
  await titles.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await titles.setViewportSize({width,height});
    assert.deepEqual(await titles.evaluate(step=>window.checkShelfTitleLines(step),step),{passed:true});
  }
  await titles.close();
  console.log('Shelf title lines: list, compact, grid, ZIP restore, ignore layout and restart passed');
  const groupMenu=await browser.newPage({viewport:{width:390,height:700}});
  groupMenu.on('pageerror',e=>errors.push(e.message));
  await groupMenu.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await groupMenu.setViewportSize({width,height});
    assert.deepEqual(await groupMenu.evaluate(step=>window.checkShelfGroupMenu(step),step),{passed:true});
  }
  await groupMenu.close();
  console.log('Shelf group menu: select, filter, back, ZIP, ignore layout, folder and restart passed');
  const selectedGroup=await browser.newPage({viewport:{width:390,height:700}});
  selectedGroup.on('pageerror',e=>errors.push(e.message));
  await selectedGroup.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await selectedGroup.setViewportSize({width,height});
    assert.deepEqual(await selectedGroup.evaluate(step=>window.checkShelfSelectedGroup(step),step),{passed:true});
  }
  await selectedGroup.close();
  console.log('Shelf selected group: portrait, landscape, temporary filter, split view, ZIP, ignore layout and restart passed');
  const txtVolume=await browser.newPage({viewport:{width:390,height:700}});
  txtVolume.on('pageerror',e=>errors.push(e.message));
  await txtVolume.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await txtVolume.setViewportSize({width,height});
    assert.deepEqual(await txtVolume.evaluate(step=>window.checkTxtVolumeRule(step),step),{passed:true});
  }
  await txtVolume.close();
  console.log('TXT volume rule: import, reparse, split view, ZIP, bookmarks, navigation and restart passed');
  const underline=await browser.newPage({viewport:{width:390,height:700}});
  underline.on('pageerror',e=>errors.push(e.message));
  await underline.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await underline.setViewportSize({width,height});
    assert.deepEqual(await underline.evaluate(step=>window.checkReaderUnderline(step),step),{passed:true});
  }
  await underline.close();
  console.log('Reader underline: rotation, split view, ZIP, progress, highlights and restart passed');
  const compactDetails=await browser.newPage({viewport:{width:390,height:700}});
  compactDetails.on('pageerror',e=>errors.push(e.message));
  await compactDetails.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await compactDetails.setViewportSize({width,height});
    assert.deepEqual(await compactDetails.evaluate(step=>window.checkShelfCompactDetails(step),step),{passed:true});
  }
  await compactDetails.close();
  console.log('Shelf compact details: cover width, ZIP restore, ignore layout and restart passed');
  const moreInfo=await browser.newPage({viewport:{width:390,height:700}});
  moreInfo.on('pageerror',e=>errors.push(e.message));
  await moreInfo.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await moreInfo.setViewportSize({width,height});
    assert.deepEqual(await moreInfo.evaluate(step=>window.checkShelfMoreInfo(step),step),{passed:true});
  }
  await moreInfo.close();
  console.log('Shelf more info: ZIP restore, ignore layout and restart passed');
  const searchActions=await browser.newPage({viewport:{width:390,height:700}});
  searchActions.on('pageerror',e=>errors.push(e.message));
  await searchActions.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await searchActions.setViewportSize({width,height});
    assert.deepEqual(await searchActions.evaluate(step=>window.checkShelfSearchAction(step),step),{passed:true});
  }
  await searchActions.close();
  console.log('Shelf search action: tap, hold, group filter, prefill, keyboard, ZIP, ignore layout and restart passed');
  const updateTimes=await browser.newPage({viewport:{width:390,height:700}});
  updateTimes.on('pageerror',e=>errors.push(e.message));
  await updateTimes.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await updateTimes.setViewportSize({width,height});
    assert.deepEqual(await updateTimes.evaluate(step=>window.checkShelfUpdateTime(step),step),{passed:true});
  }
  await updateTimes.close();
  console.log('Shelf update time: online group, growth, recheck, compact, grid, ZIP, ignore layout and restart passed');
  const updates=await browser.newPage({viewport:{width:390,height:700}});
  updates.on('pageerror',e=>errors.push(e.message));
  await updates.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await updates.setViewportSize({width,height});
    assert.deepEqual(await updates.evaluate(step=>window.checkShelfUpdateBadge(step),step),{passed:true});
  }
  await updates.close();
  console.log('Shelf new chapters: update while hidden, list, compact, grid, ZIP, ignore layout, restart and reading passed');
  const limits=await browser.newPage({viewport:{width:390,height:700}});
  limits.on('pageerror',e=>errors.push(e.message));
  await limits.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await limits.setViewportSize({width,height});
    assert.deepEqual(await limits.evaluate(step=>window.checkShelfUpdateLimit(step),step),{passed:true});
  }
  await limits.close();
  console.log('Shelf update limit: sorted prefix, no backfill, empty queue, ZIP restore, ignore layout and restart passed');
  const remaining=await browser.newPage({viewport:{width:390,height:700}});
  remaining.on('pageerror',e=>errors.push(e.message));
  await remaining.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await remaining.setViewportSize({width,height});
    assert.deepEqual(await remaining.evaluate(step=>window.checkShelfWaitUpCount(step),step),{passed:true});
  }
  await remaining.close();
  console.log('Shelf pending updates: running and queued, failure, ZIP restore, ignore layout and restart passed');
  const groupCounts=await browser.newPage({viewport:{width:390,height:700}});
  groupCounts.on('pageerror',e=>errors.push(e.message));
  await groupCounts.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await groupCounts.setViewportSize({width,height});
    assert.deepEqual(await groupCounts.evaluate(step=>window.checkShelfGroupBookCount(step),step),{passed:true});
  }
  await groupCounts.close();
  console.log('Folder book counts: labels, compact, hidden overlay, preview limit, ZIP restore, ignore layout and restart passed');
  const cardColors=await browser.newPage({viewport:{width:390,height:700}});
  cardColors.on('pageerror',e=>errors.push(e.message));
  await cardColors.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await cardColors.setViewportSize({width,height});
    assert.deepEqual(await cardColors.evaluate(step=>window.checkShelfListCardColors(step),step),{passed:true});
  }
  await cardColors.close();
  console.log('Shelf list card colors: back, day, night, compact, grid, ZIP without images, ignore layout and restart passed');
  const dividers=await browser.newPage({viewport:{width:390,height:700}});
  dividers.on('pageerror',e=>errors.push(e.message));
  await dividers.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await dividers.setViewportSize({width,height});
    assert.deepEqual(await dividers.evaluate(step=>window.checkShelfListDivider(step),step),{passed:true});
  }
  await dividers.close();
  console.log('Shelf list dividers: intro, compact, grid, horizontal groups, ZIP without images, ignore layout and restart passed');
  const listCenter=await browser.newPage({viewport:{width:390,height:700}});
  listCenter.on('pageerror',e=>errors.push(e.message));
  await listCenter.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await listCenter.setViewportSize({width,height});
    assert.deepEqual(await listCenter.evaluate(step=>window.checkShelfListCoverCenter(step),step),{passed:true});
  }
  await listCenter.close();
  console.log('List cover alignment: compact folders, intro placement, independent grids, ZIP without images, ignore layout and restart passed');
  const shadows=await browser.newPage({viewport:{width:390,height:700}});
  shadows.on('pageerror',e=>errors.push(e.message));
  await shadows.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await shadows.setViewportSize({width,height});
    assert.deepEqual(await shadows.evaluate(step=>window.checkShelfCoverShadow(step),step),{passed:true});
  }
  await shadows.close();
  console.log('Shelf cover shadows: independent lists, landscape grids, immersive seams, ZIP without images, ignore layout and restart passed');
  const smallTitle=await browser.newPage({viewport:{width:390,height:700}});
  smallTitle.on('pageerror',e=>errors.push(e.message));
  await smallTitle.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await smallTitle.setViewportSize({width,height});
    assert.deepEqual(await smallTitle.evaluate(step=>window.checkShelfTitleSmallFont(step),step),{passed:true});
  }
  await smallTitle.close();
  console.log('Small grid title font: independent folders, landscape, immersive overlay, ZIP restore, ignore layout and restart passed');
  const alignment=await browser.newPage({viewport:{width:390,height:700}});
  alignment.on('pageerror',e=>errors.push(e.message));
  await alignment.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await alignment.setViewportSize({width,height});
    assert.deepEqual(await alignment.evaluate(step=>window.checkShelfTitleCenter(step),step),{passed:true});
  }
  await alignment.close();
  console.log('Grid title alignment: independent folders, landscape, immersive overlay, ZIP restore, ignore layout and restart passed');
  const listWidth=await browser.newPage({viewport:{width:390,height:700}});
  listWidth.on('pageerror',e=>errors.push(e.message));
  await listWidth.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await listWidth.setViewportSize({width,height});
    assert.deepEqual(await listWidth.evaluate(step=>window.checkShelfListCoverWidth(step),step),{passed:true});
  }
  await listWidth.close();
  console.log('Shelf and folder list cover widths: defaults, compact, automatic columns, ZIP restore, ignore layout and restart passed');
  const drag=await browser.newPage({viewport:{width:390,height:700}});
  drag.on('pageerror',e=>errors.push(e.message));
  await drag.goto(page.url());
  for(const [step,width,height] of [['start',390,700],['landscape',844,390],['restore',507,768],['finish',844,390]]){
    await drag.setViewportSize({width,height});
    if(step==='landscape')await drag.waitForSelector('.bookshelf.manual.grid');
    assert.deepEqual(await drag.evaluate(step=>{
      if(step==='landscape'){
        // The media query can switch to grid before the dynamic viewport height catches up.
        const app=document.querySelector('.app');
        app.style.height='700px';
        let frames=3;
        const rotate=()=>{if(--frames)requestAnimationFrame(rotate);else app.style.removeProperty('height');};
        requestAnimationFrame(rotate);
      }
      return window.checkShelfDrag(step);
    },step),{passed:true});
  }
  await drag.close();
  console.log('Shelf drag: manual group, edge scroll, pinned boundary, cancellation, ZIP restore and restart passed');
  const startup=await browser.newPage({viewport:{width:390,height:844}});
  startup.on('pageerror',e=>errors.push(e.message));
  await startup.goto(page.url());
  assert.deepEqual(await startup.evaluate(()=>window.checkStartRecentReading()),{passed:true});
  await startup.close();
  console.log('Start recent reading: switch, restart, chapter, back, theme and fallback passed');
  const reader=await browser.newPage({viewport:{width:390,height:844}});
  reader.on('pageerror',e=>errors.push(e.message));
  await reader.goto(page.url());
  const result=await reader.evaluate(()=>window.checkReaderRegex());
  assert.deepEqual(result,{invalid:'无效的正则表达式',matches:'已有正文|净化成功。',hit:'净化成功。',remembered:true});
  await reader.reload();
  await reader.evaluate(async()=>{await window.openReaderSearch();});
  const flag=reader.getByRole('checkbox',{name:'正则表达式'}),input=reader.locator('.reader-search input[type=search]');
  assert.equal(await flag.isChecked(),true);
  await input.fill('净化成.。');await input.press('Enter');
  await reader.locator('.reader-search-result mark').waitFor();
  await flag.press('Space');await reader.locator('.reader-search .legado-empty').waitFor();
  await flag.press('Space');await reader.locator('.reader-search-result mark').waitFor();
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await reader.setViewportSize({width,height});
   const inset=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   const style=await reader.addStyleTag({content:css.replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>inset[side]+'px')});
   assert.ok(await reader.locator('.reader-search').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
   for(const el of await reader.locator('.reader-search-flags label,.reader-search-result').all()){
    await el.evaluate(e=>e.scrollIntoView({block:'center'}));const b=await el.boundingBox();
    assert.ok(b.height>=44&&b.width>=44&&b.x>=inset.left-1&&b.x+b.width<=width-inset.right+1&&b.y>=inset.top-1&&b.y+b.height<=height-inset.bottom+1,JSON.stringify({width,height,b}));
   }
   await style.evaluate(e=>e.remove());
  }
  await reader.close();assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
  console.log(JSON.stringify({readerRegex:true,engine,layouts:7,coldRestart:true,keyboard:true,crossChapter:true}));
  if(process.env.READER_REGEX_ONLY)return;
  const command=(action,args={})=>page.evaluate(({action,args})=>window.speechCommand(action,args),{action,args});
  const until=async test=>{const end=Date.now()+20000;while(!await test()){if(Date.now()>end)throw Error('Uncached speech timed out '+JSON.stringify({state:await command('status'),notice:await page.evaluate(()=>document.documentElement.dataset.notice),requests,errors}));await page.waitForTimeout(20);}};
  const seed=path=>page.evaluate(path=>window.seedUncachedSpeech(path),path),start=()=>page.evaluate(()=>window.startUncachedSpeech()),data=()=>page.evaluate(()=>window.uncachedData());
  const select=async()=>assert.equal((await page.evaluate(()=>window.selectSpeechText())).selected,'正文');
  const action=name=>page.getByRole('toolbar',{name:'选中文字操作'}).getByRole('button',{name,exact:true});
  await seed('/chapter');await select();
  await page.evaluate(()=>{
   window.shares=[];window.copies=[];
   Object.defineProperty(navigator,'share',{configurable:true,value:async item=>{
    window.shares.push(item);if(window.shares.length===1)throw new DOMException('Cancelled','AbortError');
   }});
   Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copies.push(text);}}});
  });
  await action('分享').click();
  assert.equal(await page.evaluate(()=>getSelection().toString()),'正文');
  await action('分享').click();await action('分享').waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>window.shares),Array(2).fill({title:'分享',text:'正文'}));
  await page.evaluate(()=>Object.defineProperty(navigator,'share',{value:undefined}));
  const preview=page.getByRole('dialog',{name:'分享选文'}),copy=preview.getByRole('button',{name:'复制选文'});
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});
   const inset=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   const style=await page.addStyleTag({content:css.replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>inset[side]+'px')});
   await select();
   const check=async el=>{
    await el.evaluate(e=>e.scrollIntoView({block:'nearest',inline:'nearest'}));const b=await el.boundingBox();
    assert.ok(b.width>=44&&b.height>=44&&b.x>=inset.left-1&&b.x+b.width<=width-inset.right+1&&b.y>=inset.top-1&&b.y+b.height<=height-inset.bottom+1,JSON.stringify({width,height,b}));
   };
   await check(action('分享'));await action('分享').click();
   assert.equal(await preview.getByRole('textbox').inputValue(),'正文');
   if(width===640)await preview.evaluate(e=>e.style.fontSize='24px');
   const bounds=await preview.boundingBox();
   assert.ok(bounds.y>=inset.top-1&&bounds.y+bounds.height<=height-inset.bottom+1,JSON.stringify({width,height,bounds}));
   assert.ok(await preview.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
   for(const target of await preview.getByRole('button').all())await check(target);
   await page.keyboard.press('Escape');await preview.waitFor({state:'hidden'});
   await style.evaluate(e=>e.remove());
  }
  assert.deepEqual(await page.evaluate(()=>window.copies),[]);
  await page.setViewportSize({width:390,height:844});await select();await action('分享').click();
  await copy.press('Enter');await preview.waitFor({state:'hidden'});
  assert.deepEqual(await page.evaluate(()=>window.copies),['正文']);
  assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
  console.log(JSON.stringify({selectionShare:true,engine,layouts:7,cancel:true,copy:true,keyboard:true}));
  if(process.env.SELECTION_SHARE_ONLY)return;
  await page.reload();await select();
  await action('朗读').click();await until(async()=>requests.length>0&&(await command('status')).state==='ended');
  assert.deepEqual(requests.map(r=>r.text),['正文']);
  await page.getByRole('button',{name:'停止',exact:true}).click();await select();
  await action('朗读').click({delay:650});await action('连续朗读').waitFor();
  assert.equal(await page.evaluate(()=>getSelection().toString()),'正文');
  assert.equal(requests.length,1);assert.equal((await data()).settings.selectionReadFromHere,true);
  await page.reload();await select();
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});
   const inset=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   const style=await page.addStyleTag({content:css.replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>inset[side]+'px')});
   const bar=await page.locator('.reader-selection').boundingBox();
   assert.ok(bar.x>=inset.left-1&&bar.y>=inset.top-1&&bar.x+bar.width<=width-inset.right+1&&bar.y+bar.height<=height-inset.bottom+1,JSON.stringify({bar,width,height}));
   for(const name of ['连续朗读','从此处朗读']){
    const button=action(name);await button.evaluate(e=>e.scrollIntoView({inline:'nearest',block:'nearest'}));const b=await button.boundingBox();
    assert.ok(b.width>=44&&b.height>=44&&b.x>=bar.x-1&&b.x+b.width<=bar.x+bar.width+1,JSON.stringify({b,bar}));
   }
   await style.evaluate(e=>e.remove());
  }
  await action('连续朗读').click({button:'right'});await action('朗读').waitFor();
  await action('朗读').press('Shift+F10');await action('连续朗读').waitFor();assert.equal(requests.length,1);
  await action('连续朗读').click();await until(async()=>(await command('status')).chapter===2&&(await command('status')).audioSeconds>.1);
  assert.deepEqual(requests.slice(1,4).map(r=>r.text),['正文。',null,'下一章']);
  // Playback can advance before the reader's resegmentation and replacement workers finish.
  await page.locator('.chapter-body').filter({hasText:'下一章'}).filter({hasText:'净化成功。'}).waitFor();
  await command('stop');await page.reload();requests.length=0;await page.setViewportSize({width:390,height:844});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({selectionSpeech:true,engine,selectionLayouts:7,holdWithoutPlayback:true,coldRestart:true,chapterContinuation:true}));
  await seed('/chapter');await page.evaluate(()=>window.showUncachedPanel());assert.equal(requests.length,0);await page.getByRole('button',{name:'播放',exact:true}).click();await until(async()=>(await command('status')).audioSeconds>.1);await until(async()=>(await command('status')).chapter===2&&(await command('status')).audioSeconds>.1);
  await command('pause');const paused=await command('status');assert.ok(paused.remaining>280);const count=requests.length;await page.waitForTimeout(120);assert.equal((await command('status')).audioSeconds,paused.audioSeconds);await command('resume');await until(async()=>(await command('status')).state==='playing');assert.equal(requests.length,count);await until(async()=>(await command('status')).state==='ended');
  assert.deepEqual(requests.filter(r=>r.path==='/audio').map(r=>r.text),['缓存章','已有正文。','下一章','净化成功。','末章','净化成功。']);assert.equal(requests.filter(r=>r.path==='/chapter').length,1);
  const saved=(await data()).books.find(b=>b.id==='public-uncached-speech');assert.equal(saved.chapters[2].content,'下一章\n我來到\n窗前。');assert.equal(saved.chapter,3);assert.ok(saved.syncPosition.position>0);
  const backup=await page.evaluate(()=>window.uncachedRestore());await page.reload();await start();await until(async()=>(await command('status')).audioSeconds>.1);await command('stop');assert.equal(requests.filter(r=>r.path==='/chapter').length,1);
  await seed('/retry-chapter');await start();await command('skip',{direction:1,chapter:true});await until(async()=>(await command('status')).state==='error');assert.equal((await command('status')).chapter,2);assert.ok(!(await data()).books.find(b=>b.id==='public-uncached-speech').chapters[2].content);await command('resume');await until(async()=>(await command('status')).chapter===2&&(await command('status')).audioSeconds>.1);await command('stop');
  await seed('/slow-chapter');await start();await command('skip',{direction:1,chapter:true});await until(()=>requests.some(r=>r.path==='/slow-chapter'));const before=await data();await command('pause');await until(()=>cancellations.length===1);assert.deepEqual({...await data(),created:before.created},before);
  await page.evaluate(()=>window.showUncachedPanel());let layouts=0,safeAreas=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   for(const safe of [false,true]){const style=safe?await page.addStyleTag({content:css.replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px')}):null;const panel=page.getByRole('dialog',{name:'朗读',exact:true});assert.ok(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1));for(const name of ['上一章','上一段','播放','停止','下一段','下一章']){const b=await panel.getByRole('button',{name,exact:true}).boundingBox();assert.ok(b.width>=44&&b.height>=44&&b.x>=-1&&b.x+b.width<=width+1,JSON.stringify(b));}if(style){await style.evaluate(e=>e.remove());safeAreas++;}else layouts++;}
  }
  await command('resume');await until(()=>requests.filter(r=>r.path==='/slow-chapter').length===2);await command('skip',{direction:1,chapter:true});await until(()=>cancellations.length===2);await until(async()=>(await command('status')).chapter===3&&(await command('status')).audioSeconds>.1);await command('stop');
  await seed('/chapter');await start();await command('timer',{chapters:1});await until(async()=>(await command('status')).state==='paused');assert.equal((await command('status')).chapter,2);await command('resume');await until(async()=>(await command('status')).chapter===2&&(await command('status')).audioSeconds>.1);await command('stop');
  await seed('/chapter');await page.setViewportSize({width:390,height:844});await page.evaluate(()=>window.showUncachedApp());await page.getByText('公开连续朗读',{exact:true}).first().click();await page.locator('.chapter-body').filter({hasText:'已有正文。'}).waitFor();if(!await page.getByRole('button',{name:'朗读',exact:true}).isVisible())await page.locator('.chapter-body').click();await page.getByRole('button',{name:'朗读',exact:true}).click({button:'right'});await page.getByRole('button',{name:'播放',exact:true}).click();await until(async()=>(await command('status')).chapter===2&&(await command('status')).audioSeconds>.1);await page.locator('.chapter-body').filter({hasText:'净化成功'}).waitFor();await page.getByRole('button',{name:'后台',exact:true}).click();await until(async()=>(await command('status')).chapter===3&&(await command('status')).audioSeconds>.1);
  await until(async()=>(await command('status')).state==='ended');await page.getByText('公开连续朗读',{exact:true}).first().click();await page.locator('.chapter-body').filter({hasText:'净化成功'}).waitFor();if(!await page.getByRole('button',{name:'朗读',exact:true}).isVisible())await page.locator('.chapter-body').click();await page.getByRole('button',{name:'朗读',exact:true}).click({button:'right'});await page.getByRole('dialog',{name:'朗读',exact:true}).getByRole('button',{name:'上一章',exact:true}).click();await until(async()=>(await data()).books.find(b=>b.id==='public-uncached-speech').chapter===2);await page.locator('.chapter-body').filter({hasText:'净化成功'}).waitFor();await page.waitForTimeout(900);await page.getByRole('button',{name:'播放',exact:true}).click();await until(async()=>(await command('status')).chapter===2&&(await command('status')).audioSeconds>.1);await command('stop');
  assert.deepEqual(errors,[]);console.log(JSON.stringify({engine,bodyHTTPToActualAudio:true,realContentWorkers:true,sourceHeader:true,continuousCachedAndMissingChapters:true,retrySameChapter:true,cancelledBodyRequests:cancellations,chapterAndMinuteTimer:true,paragraphPosition:true,backup,coldRestoredPlayback:true,fullReaderAndShelfContinuation:true,restartAfterEndedNavigation:true,layouts,syntheticSafeAreas:safeAreas,requests:requests.length}));
 }finally{await browser?.close();server.closeAllConnections();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
