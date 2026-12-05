const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..');
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 const file=path.join(root,'dist',url.pathname==='/'?'index.html':decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
function builtCssWithSafeArea(insets){
 const html=fs.readFileSync(path.join(root,'dist','index.html'),'utf8');
 const sheets=[...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(match=>path.join(root,'dist',match[1].replace(/^\//,'')));
 assert.ok(sheets.length>0,'Built CSS stylesheets not found in dist/index.html');
 return sheets.map(file=>fs.readFileSync(file,'utf8')).join('\n').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px');
}
async function check(){
 const name=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
 if(name==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[name].launch(options),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.waitForSelector('.bottom-nav');
  const rows=[
   {id:'9223372036854775806',name:'Shared Alpha',url:'https://public.test/shared',type:0,customOrder:4,autoUpdate:true,updateInterval:6,silentUpdate:false,js:'result',extra:{kept:true}},
   {id:'9223372036854775807',name:'Future Shared Beta',url:'https://public.test/shared',type:19,customOrder:8,autoUpdate:true,updateInterval:12,silentUpdate:true,extra:{unknown:true}},
   {id:30,name:'Gamma Replace',url:'https://public.test/gamma',type:2,customOrder:15,autoUpdate:false,updateInterval:0,silentUpdate:false},
  ];
  await page.evaluate(async rows=>{
   const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});
   const tx=db.transaction(['settings','sources','sourceState'],'readwrite');
   tx.objectStore('settings').put({startPage:'profile',welcomeShowTime:0},'reader');
   tx.objectStore('settings').put(rows,'sourceSubscriptions');
   tx.objectStore('settings').delete('sourceSubscriptionsVersion');
   tx.objectStore('sources').put({bookSourceName:'Keep source',bookSourceUrl:'https://public.test/keep',enabled:false,extra:{kept:true}},'https://public.test/keep');
   tx.objectStore('sourceState').put({public:'keep'},'unrelated');
   await new Promise(resolve=>tx.oncomplete=resolve);db.close();
  },rows);
  await page.reload();
  await page.waitForFunction(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const value=await new Promise(resolve=>{const q=db.transaction('settings').objectStore('settings').get('backupConfig');q.onsuccess=()=>resolve(q.result);});db.close();return !!value?.deviceName;});
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),out={};for(const n of db.objectStoreNames)if(n!=='backups')out[n]=await new Promise(resolve=>{const tx=db.transaction(n),store=tx.objectStore(n),keys=store.getAllKeys(),values=store.getAll();tx.oncomplete=()=>resolve(Object.fromEntries(keys.result.map((key,i)=>[key,values.result[i]])));});db.close();return out;});
  const setRows=async next=>page.evaluate(async next=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),tx=db.transaction('settings','readwrite');tx.objectStore('settings').put(next,'sourceSubscriptions');await new Promise(resolve=>tx.oncomplete=resolve);db.close();},next);
  const enter=async()=>{await page.locator('.setting-row').filter({hasText:'书源管理'}).click();await page.getByRole('button',{name:'书源管理菜单',exact:true}).click();await page.getByRole('button',{name:'书源订阅',exact:true}).click();};
  await enter();
  const initial=await snapshot();
  const editDialog=page.getByRole('dialog',{name:'编辑规则订阅',exact:true}),createDialog=page.getByRole('dialog',{name:'新增规则订阅',exact:true});
  let layoutChecks=0,syntheticSafeAreaChecks=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});
   const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   const safe=await page.addStyleTag({content:builtCssWithSafeArea(insets)});
   await page.getByRole('button',{name:'编辑 Future Shared Beta',exact:true}).click();
   await editDialog.waitFor();
   const dialogBox=await editDialog.boundingBox();
   assert.ok(dialogBox.x>=insets.left-1&&dialogBox.y>=insets.top-1&&dialogBox.x+dialogBox.width<=width-insets.right+1&&dialogBox.y+dialogBox.height<=height-insets.bottom+1,JSON.stringify({width,height,dialogBox,insets}));
   const controls=editDialog.locator('.subscription-editor input:not([type=checkbox]),.subscription-editor select,.subscription-editor .check-line,.subscription-editor .source-actions button');
   const boxes=await controls.evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
   assert.ok(boxes.every(box=>box.width>=44&&box.height>=44),JSON.stringify({width,height,boxes}));
   assert.ok(await editDialog.locator('.subscription-editor').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   await editDialog.getByRole('button',{name:'保存',exact:true}).scrollIntoViewIfNeeded();
   assert.ok(await editDialog.getByRole('button',{name:'保存',exact:true}).isVisible());
   await editDialog.getByRole('button',{name:'取消',exact:true}).click();
   await editDialog.waitFor({state:'detached'});
   await page.getByRole('button',{name:'规则订阅菜单',exact:true}).click();
   const popupBox=await page.locator('.rule-subscriptions .source-popup').boundingBox();
   assert.ok(popupBox.x>=insets.left-1&&popupBox.x+popupBox.width<=width-insets.right+1&&popupBox.y+popupBox.height<=height-insets.bottom+1,JSON.stringify({width,height,popupBox,insets}));
   await page.getByRole('button',{name:'关闭订阅菜单',exact:true}).click();
   await safe.evaluate(el=>el.remove());
   layoutChecks++;syntheticSafeAreaChecks++;
   assert.deepEqual(await snapshot(),initial);
  }
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'编辑 Future Shared Beta',exact:true}).click();
  assert.equal(await editDialog.getByLabel('订阅类型',{exact:true}).inputValue(),'19');
  await editDialog.getByLabel('订阅类型',{exact:true}).selectOption('0');
  await editDialog.getByLabel('订阅类型',{exact:true}).selectOption('19');
  await editDialog.getByRole('button',{name:'保存',exact:true}).click();
  await page.getByText('订阅内容未变',{exact:true}).waitFor();
  assert.deepEqual(await snapshot(),initial);
  await page.getByRole('button',{name:'新增规则订阅',exact:true}).click();
  await createDialog.getByRole('button',{name:'保存',exact:true}).click();
  await createDialog.getByText('订阅地址不能为空',{exact:true}).waitFor();
  await createDialog.getByLabel('订阅地址',{exact:true}).fill('https://public.test/shared');
  await createDialog.getByRole('button',{name:'保存',exact:true}).click();
  await createDialog.getByText('此订阅地址已存在',{exact:true}).waitFor();
  await createDialog.getByLabel('订阅地址',{exact:true}).fill('https://public.test/new-auto');
  await createDialog.getByLabel('订阅名称',{exact:true}).fill('Created Auto');
  await createDialog.getByLabel('订阅类型',{exact:true}).selectOption('3');
  await createDialog.getByLabel('自动更新',{exact:true}).check();
  await createDialog.getByLabel('更新间隔（小时）',{exact:true}).fill('');
  await createDialog.getByRole('button',{name:'保存',exact:true}).click();
  await createDialog.getByText('更新间隔必须是有效的非负整数',{exact:true}).waitFor();
  await createDialog.getByLabel('更新间隔（小时）',{exact:true}).fill('12');
  await createDialog.getByLabel('静默更新',{exact:true}).check();
  await page.keyboard.press('Escape');
  await createDialog.waitFor({state:'detached'});
  assert.deepEqual(await snapshot(),initial);
  await page.getByRole('button',{name:'新增规则订阅',exact:true}).click();
  await createDialog.getByLabel('订阅名称',{exact:true}).fill('Created Auto');
  await createDialog.getByLabel('订阅地址',{exact:true}).fill('https://public.test/new-auto');
  await createDialog.getByLabel('订阅类型',{exact:true}).selectOption('3');
  await createDialog.getByLabel('自动更新',{exact:true}).check();
  await createDialog.getByLabel('更新间隔（小时）',{exact:true}).fill('12');
  await createDialog.getByLabel('静默更新',{exact:true}).check();
  await createDialog.getByRole('button',{name:'保存',exact:true}).click();
  await page.getByText('已新增规则订阅',{exact:true}).waitFor();
  const afterCreate=await snapshot();
  assert.equal(afterCreate.settings.sourceSubscriptions.length,4);
  assert.equal(afterCreate.settings.sourceSubscriptions[3].customOrder,16);
  await page.getByRole('button',{name:'编辑 Shared Alpha',exact:true}).click();
  const concurrentSibling={id:77,name:'Concurrent Sibling',url:'https://public.test/concurrent',type:3,customOrder:20};
  const concurrentRows=[{...afterCreate.settings.sourceSubscriptions[0],autoUpdate:true,updateInterval:24,silentUpdate:true},...afterCreate.settings.sourceSubscriptions.slice(1),concurrentSibling];
  await setRows(concurrentRows);
  await editDialog.getByLabel('订阅名称',{exact:true}).fill('Shared Alpha Merged');
  await editDialog.getByRole('button',{name:'保存',exact:true}).click();
  await page.getByText('已保存规则订阅',{exact:true}).waitFor();
  const afterMerge=await snapshot();
  assert.equal(afterMerge.settings.sourceSubscriptions.length,5);
  assert.deepEqual(afterMerge.settings.sourceSubscriptions[0],{...concurrentRows[0],name:'Shared Alpha Merged'});
  await page.getByRole('button',{name:'编辑 Shared Alpha Merged',exact:true}).click();
  const externalEdit=[{...afterMerge.settings.sourceSubscriptions[0],name:'External Alpha'},...afterMerge.settings.sourceSubscriptions.slice(1)];
  await setRows(externalEdit);
  await editDialog.getByLabel('订阅名称',{exact:true}).fill('Stale Alpha');
  await editDialog.getByRole('button',{name:'保存',exact:true}).click();
  await editDialog.getByText('此订阅已在其他位置修改，请重新打开编辑',{exact:true}).waitFor();
  assert.equal((await snapshot()).settings.sourceSubscriptions[0].name,'External Alpha');
  await editDialog.getByRole('button',{name:'取消',exact:true}).click();
  await page.getByRole('button',{name:'编辑 External Alpha',exact:true}).waitFor();
  await page.getByRole('button',{name:'编辑 External Alpha',exact:true}).click();
  await setRows(externalEdit.slice(1));
  await editDialog.getByLabel('订阅名称',{exact:true}).fill('Ghost Alpha');
  await editDialog.getByRole('button',{name:'保存',exact:true}).click();
  await editDialog.getByText('此订阅已不存在',{exact:true}).waitFor();
  await editDialog.getByRole('button',{name:'取消',exact:true}).click();
  assert.equal(await page.locator('.subscription-row').count(),4);
  const firstRowButton=page.getByRole('button',{name:'Future Shared Beta',exact:true});
  await firstRowButton.focus();
  await page.keyboard.press('Alt+ArrowDown');
  await page.getByText('已调整订阅顺序',{exact:true}).waitFor();
  const afterMove=await snapshot();
  assert.deepEqual(await page.locator('.subscription-row strong').allTextContents(),['Gamma Replace','Future Shared Beta','Created Auto','Concurrent Sibling']);
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Future Shared Beta');
  const swapped=afterMove.settings.sourceSubscriptions.map(row=>row.id==='9223372036854775807'?{...row,customOrder:99}:row.id===30?{...row,customOrder:98}:row);
  await setRows(swapped);
  await page.getByRole('button',{name:'规则订阅菜单',exact:true}).click();
  await page.getByRole('button',{name:'重新编号',exact:true}).click();
  await page.getByText('排序已变化，请重试',{exact:true}).waitFor();
  await page.getByRole('button',{name:'规则订阅菜单',exact:true}).click();
  await page.getByRole('button',{name:'重新编号',exact:true}).click();
  await page.getByText('已重新编号 4 条订阅',{exact:true}).waitFor();
  await page.getByRole('button',{name:'规则订阅菜单',exact:true}).click();
  await page.getByRole('button',{name:'重新编号',exact:true}).click();
  await page.getByText('订阅编号已是连续顺序',{exact:true}).waitFor();
  const finalState=await snapshot();
  assert.deepEqual(finalState.settings.sourceSubscriptions.map(row=>row.customOrder).sort((a,b)=>a-b),[1,2,3,4]);
  await page.reload();await enter();
  assert.deepEqual(await snapshot(),finalState);
  assert.deepEqual(errors,[]);
  if(process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,`subscription-edit-${name}.png`)});
  return {name,layoutChecks,syntheticSafeAreaChecks,allTouchTargets44:true,noopEditZeroWrite:true,validationAndCancelNoWrites:true,disjointConcurrentMerge:true,sameFieldConflictRejected:true,deletedConflictRejected:true,keyboardReorderAndFocusRestored:true,orderConflictRejected:true,renumberAndIdempotentNoop:true,reloadDataExact:true,physicalDevicesAccessed:false};
 }catch(error){if(page&&process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,`subscription-edit-${name}-failure.png`)}).catch(()=>{});throw error;}finally{await browser.close();}
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));console.log(JSON.stringify(await check()));})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
