const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..');
let requests=0;
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname==='/pending'){requests++;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({bookSourceUrl:'https://public.test/pending-source',bookSourceName:'Pending source'}));return;}
 const file=path.join(root,'dist',url.pathname==='/'?'index.html':decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
async function check(){
 const name=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
 if(name==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[name].launch(options),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.waitForSelector('.bottom-nav');
  const rows=[{id:'9223372036854775806',name:'Public Alpha',url:'https://public.test/shared',type:3,customOrder:1,extra:{kept:true}},{id:'9223372036854775807',name:'Public Beta',url:'https://public.test/shared',type:19,customOrder:2,js:'throw Error("never run")'},{id:3,name:'Hidden',url:'https://hidden.test',type:19,customOrder:3},{id:4,name:'Pending book',url:origin+'/pending',type:0,customOrder:4},...Array.from({length:18},(_,i)=>({id:100+i,name:'Long hidden '+i+' '+('text '.repeat(10)),url:'https://hidden.test/'+i+'?long='+('x'.repeat(160)),type:19,customOrder:i+5}))];
  await page.evaluate(async rows=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),tx=db.transaction(['settings','sources','sourceState'],'readwrite');tx.objectStore('settings').put({startPage:'profile',welcomeShowTime:0},'reader');tx.objectStore('settings').put(rows,'sourceSubscriptions');tx.objectStore('settings').put(1,'sourceSubscriptionsVersion');tx.objectStore('settings').put([{id:95001,name:'Keep TTS',url:'https://public.test/speak',lastUpdateTime:1}],'httpTtsRules');tx.objectStore('sources').put({bookSourceName:'Keep source',bookSourceUrl:'https://public.test/keep',enabled:false,extra:{kept:true}},'https://public.test/keep');tx.objectStore('sourceState').put({public:'keep'},'unrelated');await new Promise(resolve=>tx.oncomplete=resolve);db.close();},rows);await page.reload();
  await page.waitForFunction(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const value=await new Promise(resolve=>{const q=db.transaction('settings').objectStore('settings').get('backupConfig');q.onsuccess=()=>resolve(q.result);});db.close();return !!value?.deviceName;});
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),out={};for(const n of db.objectStoreNames)if(n!=='backups')out[n]=await new Promise(resolve=>{const tx=db.transaction(n),store=tx.objectStore(n),keys=store.getAllKeys(),values=store.getAll();tx.oncomplete=()=>resolve(Object.fromEntries(keys.result.map((key,i)=>[key,values.result[i]])));});db.close();return out;});
  const enter=async()=>{await page.locator('.setting-row').filter({hasText:'书源管理'}).click();await page.getByRole('button',{name:'书源管理菜单',exact:true}).click();await page.getByRole('button',{name:'书源订阅',exact:true}).click();};
  const setRows=async rows=>page.evaluate(async rows=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),tx=db.transaction('settings','readwrite');tx.objectStore('settings').put(rows,'sourceSubscriptions');await new Promise(resolve=>tx.oncomplete=resolve);db.close();},rows);
  await enter();const initial=await snapshot(),search=page.getByLabel('搜索规则订阅',{exact:true}),selectAll=page.getByLabel('全选可见订阅',{exact:true}),confirmation=page.getByRole('dialog',{name:'删除规则订阅',exact:true});
  let layoutChecks=0,syntheticSafeAreaChecks=0;
  for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
   await page.setViewportSize({width,height});await search.fill('PUBLIC');await search.focus();await page.keyboard.press('Tab');
   assert.equal(await page.locator('.subscription-row').count(),2);await selectAll.check();
   const targets=page.locator('.subscription-search input,.subscription-search button,.subscription-selection label,.subscription-selection button,.subscription-row button,.subscription-select');
   const boxes=await targets.evaluateAll(nodes=>nodes.map(el=>({box:el.getBoundingClientRect().toJSON(),overflow:el.scrollWidth-el.clientWidth})));
   assert.ok(boxes.every(({box})=>box.width>=44&&box.height>=44&&box.x>=-1&&box.right<=width+1),JSON.stringify(boxes));
   assert.ok(await page.locator('.rule-subscriptions').evaluate(el=>el.scrollWidth<=el.clientWidth+1));layoutChecks++;
   const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
   const html=fs.readFileSync(path.join(root,'dist','index.html'),'utf8');
   const stylesheets=[...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(match=>path.join(root,'dist',match[1].replace(/^\//,'')));
   assert.ok(stylesheets.length>0,'Built CSS stylesheets not found in dist/index.html');
   const css=stylesheets.map(file=>fs.readFileSync(file,'utf8')).join('\n').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px');
   const safe=await page.addStyleTag({content:css});await page.getByRole('button',{name:'删除所选',exact:true}).click();
   const box=await confirmation.boundingBox();assert.ok(box.x>=insets.left&&box.y>=insets.top&&box.x+box.width<=width-insets.right+1&&box.y+box.height<=height-insets.bottom+1,JSON.stringify({box,insets}));
   await confirmation.getByRole('button',{name:'确认删除订阅',exact:true}).scrollIntoViewIfNeeded();assert.ok(await confirmation.getByRole('button',{name:'确认删除订阅',exact:true}).isVisible());
   await confirmation.getByRole('button',{name:'取消',exact:true}).click();
   const field=await search.boundingBox();assert.ok(field.x>=insets.left&&field.x+field.width<=width-insets.right+1,JSON.stringify(field));syntheticSafeAreaChecks++;
   await safe.evaluate(el=>el.remove());await selectAll.uncheck();await page.getByRole('button',{name:'清空订阅搜索',exact:true}).click();
   await page.getByLabel('选择订阅 '+rows.at(-1).name,{exact:true}).scrollIntoViewIfNeeded();await page.getByLabel('选择订阅 '+rows.at(-1).name,{exact:true}).check();await search.fill('missing');assert.equal(await page.locator('.subscription-row').count(),0);assert.ok(await page.getByRole('button',{name:'删除所选',exact:true}).isDisabled());await search.fill('');
   await page.getByLabel('选择订阅 '+rows.at(-1).name,{exact:true}).uncheck();assert.deepEqual(await snapshot(),initial);
  }
  await page.setViewportSize({width:390,height:844});await page.getByLabel('选择订阅 Hidden',{exact:true}).check();await search.fill('sHaReD');await selectAll.check();await page.getByRole('button',{name:'反选订阅',exact:true}).click();assert.ok(await page.getByRole('button',{name:'删除所选',exact:true}).isDisabled());await selectAll.check();
  await page.getByRole('button',{name:'删除所选',exact:true}).click();await page.keyboard.press('Escape');await confirmation.waitFor({state:'detached'});assert.deepEqual(await snapshot(),initial);
  await search.fill('');assert.equal(await page.getByLabel('选择订阅 Hidden',{exact:true}).isChecked(),false);await page.getByLabel('选择订阅 Hidden',{exact:true}).check();await search.fill('public');
  await page.getByRole('button',{name:'删除所选',exact:true}).click();assert.ok((await confirmation.innerText()).includes('选中的 2 条订阅'));
  const changed={...rows[0],extra:{concurrent:true}},added={...rows[0],id:5,name:'Public added'},live=[changed,...rows.slice(1),added];await setRows(live);
  await confirmation.getByRole('button',{name:'确认删除订阅',exact:true}).click();await page.getByText('已删除 1 条订阅，1 条已变化或不存在，已跳过',{exact:true}).waitFor();
  const deleted=await snapshot(),expected={...initial,settings:{...initial.settings,sourceSubscriptions:live.filter(row=>row.id!==rows[1].id)}};assert.deepEqual(deleted,expected);
  await search.fill('');await page.getByRole('button',{name:'订阅操作 Public Alpha',exact:true}).click();await page.locator('.source-popup').getByRole('button',{name:'删除',exact:true}).click();await confirmation.getByRole('button',{name:'取消',exact:true}).click();assert.deepEqual(await snapshot(),deleted);
  await page.getByRole('button',{name:'订阅操作 Public Alpha',exact:true}).click();await page.locator('.source-popup').getByRole('button',{name:'删除',exact:true}).click();await confirmation.getByRole('button',{name:'确认删除订阅',exact:true}).click();await page.getByText('已删除 1 条订阅',{exact:true}).waitFor();
  const single=await snapshot();assert.deepEqual(single,{...expected,settings:{...expected.settings,sourceSubscriptions:expected.settings.sourceSubscriptions.filter(row=>row.id!==rows[0].id)}});
  await page.getByRole('button',{name:'检查更新 Pending book',exact:true}).click();await page.getByRole('button',{name:'导入选中 1 项',exact:true}).waitFor();await setRows(single.settings.sourceSubscriptions.filter(row=>row.id!==4));const pending=await snapshot();
  await page.getByRole('button',{name:'导入选中 1 项',exact:true}).click();await page.getByText('此订阅已不存在',{exact:true}).waitFor();assert.deepEqual(await snapshot(),pending);assert.equal(requests,1);
  await page.reload();await enter();assert.deepEqual(await snapshot(),pending);assert.equal(await page.locator('.subscription-select input:checked').count(),0);assert.equal(await search.inputValue(),'');assert.deepEqual(errors,[]);
  if(process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,`subscription-list-${name}.png`)});
  return {name,layoutChecks,syntheticSafeAreaChecks,allTouchTargets44:true,caseInsensitiveSearch:true,visibleAllAndInvert:true,cancelAndEscapeNoWrites:true,hiddenAndConcurrentRowsPreserved:true,actualDeletedCounts:[1,1],staleBookImportNoWrites:true,reloadDataExact:true,physicalDevicesAccessed:false};
 }catch(error){if(page&&process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,`subscription-list-${name}-failure.png`)}).catch(()=>{});throw error;}finally{await browser.close();}
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));console.log(JSON.stringify(await check()));})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
