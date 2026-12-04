const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..'),requests=[];
const book={bookSourceName:'Remote book',bookSourceUrl:'https://public.test/book',enabled:true,enabledExplore:true,bookSourceGroup:'Remote',customOrder:0,extra:{public:true}};
const rss={sourceName:'Remote RSS',sourceUrl:'https://public.test/feed',enabled:true,sourceGroup:'Remote',customOrder:0,lastUpdateTime:2,extra:{public:true}};
const rule={id:93001,name:'Remote rule',pattern:'a',replacement:'remote',isRegex:false,extra:{public:true}};
const dictionary={name:'Public dictionary',urlRule:'https://public.test/dictionary?word={{key}}&long='+('x'.repeat(200)),showRule:'p@text',enabled:true,sortNumber:0,remote:{public:true}};
const theme={themeName:'Public theme',isNightTheme:false,primaryColor:'#123456',accentColor:'#654321',backgroundColor:'#ffffff',bottomBackground:'#eeeeee',remote:{public:true}},sameTheme={...theme,themeName:'Same theme'},oldTheme={...theme,primaryColor:'#abcdef',local:{kept:true}};
const txt={id:94001,name:'Public TXT',rule:'^Chapter \\d+$',replacement:'',example:'Chapter 1',enable:true,serialNumber:0,remote:{kept:true}},oldTxt={...txt,rule:'^Old',enable:false,serialNumber:91,local:{kept:true}};
const payloads={book:[book,{...book,bookSourceName:'New book',bookSourceUrl:'https://public.test/new-book'}],rss:[rss,{...rss,sourceName:'New RSS',sourceUrl:'https://public.test/new-feed'}],rule:[rule,{...rule,id:93002,name:'New rule'}],dictionary:[dictionary,{...dictionary,name:'New dictionary'}],txt:[txt,{...txt,id:94002,name:'New TXT'}],txtInvalid:{...txt,rule:'['},txtUnsafe:{...txt,id:9007199254740992},txtAlias:{...txt,rule:undefined,chapterRule:txt.rule},theme:[theme,{...theme,themeName:'New theme'},sameTheme],mixed:[theme,rss],ambiguous:{...theme,...dictionary},empty:[]};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname.startsWith('/subscription/')){
  const name=url.pathname.split('/').pop(),event={name,cancelled:false};requests.push(event);res.on('close',()=>{if(!res.writableEnded)event.cancelled=true;});res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');
  if(name==='slow'){const timer=setTimeout(()=>{if(!res.destroyed)res.end(JSON.stringify(payloads.theme));},5000);res.on('close',()=>clearTimeout(timer));return;}
  if(name==='error'){res.writeHead(503);res.end('[]');return;}
  res.end(JSON.stringify(payloads[name]));return;
 }
 const file=path.join(root,'dist',url.pathname==='/'?'index.html':decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 const ext=path.extname(file);res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.wasm':'application/wasm'})[ext]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
async function check(){
 const name=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
 if(name==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[name].launch(options),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.waitForSelector('.bottom-nav');
  await page.evaluate(async({origin,book,rss,rule,dictionary,oldTheme,sameTheme,oldTxt})=>{
   const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),tx=db.transaction(['settings','sources','feeds','sourceState'],'readwrite');
   tx.objectStore('settings').put({startPage:'profile',welcomeShowTime:0},'reader');
   tx.objectStore('settings').put(['book','rss','rule','dictionary','theme','txt','txtInvalid','txtUnsafe','txtAlias','mixed','ambiguous','empty','error','slow'].map((v,i)=>({id:String(93000+i),name:'Public '+v,url:origin+'/subscription/'+v,type:3,customOrder:i,extra:{kept:true}})),'sourceSubscriptions');tx.objectStore('settings').put(1,'sourceSubscriptionsVersion');
   tx.objectStore('sources').put({...book,bookSourceName:'Local book',enabled:false,enabledExplore:false,bookSourceGroup:'Local',customOrder:91},book.bookSourceUrl);
   tx.objectStore('feeds').put({id:rss.sourceUrl,url:rss.sourceUrl,name:'Local RSS',legacy:{...rss,sourceName:'Local RSS',enabled:false,sourceGroup:'Local',customOrder:91,lastUpdateTime:1}},rss.sourceUrl);
   tx.objectStore('settings').put([{...rule,name:'Local rule',replacement:'local'}],'replaceRules');tx.objectStore('settings').put([{...dictionary,urlRule:'https://public.test/old',enabled:false,sortNumber:91,local:{kept:true}}],'dictRules');tx.objectStore('sourceState').put({public:'keep'},'unrelated');
   tx.objectStore('settings').put([oldTheme,sameTheme],'themeConfigs');tx.objectStore('settings').put([oldTxt],'txtTocRules');
   await new Promise(resolve=>tx.oncomplete=resolve);db.close();
  },{origin,book,rss,rule,dictionary,oldTheme,sameTheme,oldTxt});await page.reload();
  await page.waitForFunction(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const value=await new Promise(resolve=>{const q=db.transaction('settings').objectStore('settings').get('backupConfig');q.onsuccess=()=>resolve(q.result);});db.close();return !!value?.deviceName;});
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),out={};for(const n of db.objectStoreNames)if(n!=='backups')out[n]=await new Promise(resolve=>{const q=db.transaction(n).objectStore(n).getAll();q.onsuccess=()=>resolve(q.result);});db.close();return out;});
  const enter=async()=>{await page.locator('.setting-row').filter({hasText:'书源管理'}).click();await page.getByRole('button',{name:'书源管理菜单',exact:true}).click();await page.getByRole('button',{name:'书源订阅',exact:true}).click();};
  await enter();const initial=await snapshot();assert.equal(requests.length,0);
  const open=async kind=>{await page.getByRole('button',{name:'检查更新 Public '+kind,exact:true}).click();};
  let layoutChecks=0,syntheticSafeAreaChecks=0;
  for(const [kind,label] of [['book','书源'],['rss','订阅源'],['rule','替换规则'],['dictionary','词典规则'],['theme','主题'],['txt','TXT目录规则']]){
   await open(kind);await page.getByText('自动识别为'+label,{exact:true}).waitFor();
   for(const [width,height] of [[320,568],[390,844],[844,390],[834,1194],[1194,834],[640,360],[507,1194]]){
    await page.setViewportSize({width,height});const dialog=page.getByRole('dialog',{name:'导入'+label,exact:true});
    await dialog.getByRole('button',{name:'全选',exact:true}).scrollIntoViewIfNeeded();
    const result=await dialog.evaluate(el=>({overflow:el.scrollWidth-el.clientWidth,bounds:el.getBoundingClientRect().toJSON(),touch:[...el.querySelectorAll('button,.check-line,.source-import-item')].filter(n=>!n.disabled).map(n=>({h:n.getBoundingClientRect().height,w:n.getBoundingClientRect().width}))}));
    assert.ok(result.overflow<=1&&result.bounds.x>=-1&&result.bounds.right<=width+1&&result.bounds.y>=-1&&result.bounds.bottom<=height+1,JSON.stringify(result));assert.ok(result.touch.every(v=>v.w>=44&&v.h>=44),JSON.stringify(result.touch));layoutChecks++;
    const insets=width>height?{top:0,right:47,bottom:21,left:47}:{top:47,right:0,bottom:34,left:0};
    const safe=await page.addStyleTag({content:fs.readFileSync(path.join(root,'src/subscription-import.css'),'utf8').replace(/env\(safe-area-inset-(top|right|bottom|left)\)/g,(_,side)=>insets[side]+'px')});
    await dialog.getByRole('button',{name:'导入选中 2 项',exact:true}).or(dialog.getByRole('button',{name:'导入选中 1 项',exact:true})).scrollIntoViewIfNeeded();
    const box=await dialog.boundingBox();assert.ok(box.x>=insets.left&&box.y>=insets.top&&box.x+box.width<=width-insets.right+1&&box.y+box.height<=height-insets.bottom+1,JSON.stringify({box,insets}));syntheticSafeAreaChecks++;await safe.evaluate(el=>el.remove());
   }
   await page.setViewportSize({width:390,height:844});if(process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,`browser-${name}-${kind}.png`)});
   assert.deepEqual(await snapshot(),initial);await page.getByRole('button',{name:'取消导入',exact:true}).click();
  }
  await open('book');await page.getByText('自动识别为书源',{exact:true}).waitFor();await page.getByLabel('更新已有书源',{exact:true}).uncheck();await page.getByRole('button',{name:'导入选中 2 项',exact:true}).click();await page.getByRole('dialog',{name:'导入书源',exact:true}).waitFor({state:'detached'});
  await open('rss');await page.getByText('自动识别为订阅源',{exact:true}).waitFor();assert.ok(await page.getByLabel('选择 Remote RSS',{exact:true}).isChecked());await page.getByRole('button',{name:'导入选中 2 项',exact:true}).click();await page.getByRole('dialog',{name:'导入订阅源',exact:true}).waitFor({state:'detached'});
  await open('rule');await page.getByText('自动识别为替换规则',{exact:true}).waitFor();assert.equal(await page.getByLabel('选择 Remote rule',{exact:true}).isChecked(),false);assert.equal(await page.getByLabel('选择 New rule',{exact:true}).isChecked(),true);await page.getByRole('button',{name:'导入选中 1 项',exact:true}).click();await page.getByRole('dialog',{name:'导入替换规则',exact:true}).waitFor({state:'detached'});
  await open('dictionary');await page.getByText('自动识别为词典规则',{exact:true}).waitFor();assert.equal(await page.getByLabel('选择 Public dictionary',{exact:true}).isChecked(),false);assert.ok(await page.getByLabel('选择 New dictionary',{exact:true}).isChecked());
  await page.getByRole('button',{name:'全选',exact:true}).click();await page.getByRole('button',{name:'导入选中 2 项',exact:true}).click();await page.getByRole('dialog',{name:'导入词典规则',exact:true}).waitFor({state:'detached'});
  const dictionaries=await page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const values=await new Promise(resolve=>{const q=db.transaction('settings').objectStore('settings').get('dictRules');q.onsuccess=()=>resolve(q.result);});db.close();return values;});
  assert.deepEqual(dictionaries,[{...dictionary,name:'New dictionary'},{...dictionary,enabled:false,sortNumber:91,local:{kept:true}}]);
  const setting=key=>page.evaluate(async key=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const value=await new Promise(resolve=>{const q=db.transaction('settings').objectStore('settings').get(key);q.onsuccess=()=>resolve(q.result);});db.close();return value;},key),reader=await setting('reader');
  await open('theme');await page.getByText('自动识别为主题',{exact:true}).waitFor();
  assert.ok(await page.getByLabel('选择 Public theme',{exact:true}).isChecked());assert.ok(await page.getByLabel('选择 New theme',{exact:true}).isChecked());assert.equal(await page.getByLabel('选择 Same theme',{exact:true}).isChecked(),false);
  await page.getByRole('button',{name:'导入选中 2 项',exact:true}).click();await page.getByRole('dialog',{name:'导入主题',exact:true}).waitFor({state:'detached'});
  assert.deepEqual(await setting('themeConfigs'),[{...oldTheme,...theme},sameTheme,{...theme,themeName:'New theme'}]);assert.deepEqual(await setting('reader'),reader);
  await open('txt');await page.getByText('自动识别为TXT目录规则',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('选择 Public TXT',{exact:true}).isChecked(),false);assert.ok(await page.getByLabel('选择 New TXT',{exact:true}).isChecked());
  await page.getByRole('button',{name:'全选',exact:true}).click();await page.getByRole('button',{name:'导入选中 2 项',exact:true}).click();await page.getByRole('dialog',{name:'导入TXT目录规则',exact:true}).waitFor({state:'detached'});
  assert.deepEqual(await setting('txtTocRules'),[{...oldTxt,...txt,enable:false,serialNumber:91},{...txt,id:94002,name:'New TXT'}]);assert.deepEqual(await setting('reader'),reader);
  const changed=await snapshot();assert.equal(changed.sources.length,2);assert.deepEqual(changed.sources.find(v=>v.bookSourceUrl===book.bookSourceUrl),initial.sources[0]);
  assert.deepEqual(changed.feeds.find(v=>v.id===rss.sourceUrl),{...initial.feeds[0],legacy:{...initial.feeds[0].legacy,lastUpdateTime:2}});
  const subscriptions=await page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const result=await new Promise(resolve=>{const q=db.transaction('settings').objectStore('settings').get('sourceSubscriptions');q.onsuccess=()=>resolve(q.result);});db.close();return result;});
  assert.deepEqual(subscriptions.slice(0,6).map(v=>[v.type,v.count,v.customOrder]),[[3,1,0],[3,2,1],[3,1,2],[3,2,3],[3,2,4],[3,2,5]]);assert.ok(subscriptions.every(v=>v.extra.kept));
  await open('theme');await page.getByText('自动识别为主题',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'导入选中 0 项',exact:true}).isDisabled(),true);await page.getByRole('button',{name:'全选',exact:true}).click();await page.getByRole('button',{name:'导入选中 3 项',exact:true}).click();await page.getByRole('alert').filter({hasText:'没有可导入'}).waitFor();await page.getByRole('button',{name:'取消导入',exact:true}).click();assert.deepEqual(await snapshot(),changed);
  await open('txt');await page.getByText('自动识别为TXT目录规则',{exact:true}).waitFor();assert.ok(await page.getByRole('button',{name:'导入选中 0 项',exact:true}).isDisabled());await page.getByRole('button',{name:'全选',exact:true}).click();await page.getByLabel('覆盖相同 ID 的目录规则',{exact:true}).uncheck();await page.getByRole('button',{name:'导入选中 2 项',exact:true}).click();await page.getByRole('alert').filter({hasText:'没有可导入'}).waitFor();await page.getByRole('button',{name:'取消导入',exact:true}).click();assert.deepEqual(await snapshot(),changed);
  await open('txtAlias');await page.getByText('自动识别为TXT目录规则',{exact:true}).waitFor();await page.getByRole('button',{name:'取消导入',exact:true}).click();assert.deepEqual(await snapshot(),changed);
  for(const [kind,message] of [['txtInvalid','Invalid regular expression'],['txtUnsafe','安全整数'],['mixed','混合类型'],['ambiguous','多种类型标识'],['empty','空列表'],['error','HTTP 503']]){await open(kind);await page.locator('.subscription-import [role=alert]').filter({hasText:message}).waitFor();await page.getByRole('button',{name:'取消导入',exact:true}).click();assert.deepEqual(await snapshot(),changed);}
  const waitRequest=async count=>{for(let i=0;i<150;i++){if(requests.filter(v=>v.name==='slow').length===count)return;await page.waitForTimeout(20);}throw Error('Slow request did not start');};
  await open('slow');await waitRequest(1);await page.getByRole('button',{name:'停止获取规则',exact:true}).click();await page.getByText('规则获取已停止',{exact:true}).waitFor();await page.getByRole('button',{name:'重新获取',exact:true}).click();await waitRequest(2);await page.keyboard.press('Escape');
  for(let i=0;i<150&&!requests.filter(v=>v.name==='slow').every(v=>v.cancelled);i++)await page.waitForTimeout(20);
  assert.equal(requests.filter(v=>v.name==='slow'&&v.cancelled).length,2);assert.deepEqual(await snapshot(),changed);
  await page.reload();await enter();assert.deepEqual(await snapshot(),changed);assert.deepEqual(errors,[]);
  await page.getByRole('dialog',{name:'书源管理',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();await page.getByRole('button',{name:'书源管理菜单',exact:true}).waitFor();await page.getByRole('dialog',{name:'书源管理',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();await page.getByRole('dialog',{name:'书源管理',exact:true}).waitFor({state:'detached'});await page.locator('.setting-row').filter({hasText:'主题设置'}).click();await page.getByRole('button',{name:'主题配置 导入、应用和管理主题',exact:true}).click();
  const themesBeforeDelete=await setting('themeConfigs'),deleteTheme=()=>page.getByRole('button',{name:'删除主题 New theme',exact:true}).click(),confirmation=page.getByRole('dialog',{name:'删除主题',exact:true});
  await deleteTheme();await confirmation.getByRole('button',{name:'取消',exact:true}).click();assert.deepEqual(await snapshot(),changed);
  await deleteTheme();await page.keyboard.press('Escape');await confirmation.waitFor({state:'detached'});await page.getByRole('dialog',{name:'主题配置',exact:true}).waitFor();assert.deepEqual(await snapshot(),changed);
  await deleteTheme();await confirmation.getByRole('button',{name:'确定',exact:true}).click();await confirmation.waitFor({state:'detached'});await page.getByRole('button',{name:'删除主题 New theme',exact:true}).waitFor({state:'detached'});
  const deleted=await snapshot();assert.deepEqual(await setting('themeConfigs'),themesBeforeDelete.filter(v=>v.themeName!=='New theme'));assert.deepEqual(await setting('reader'),reader);for(const key of Object.keys(changed).filter(k=>k!=='settings'))assert.deepEqual(deleted[key],changed[key]);assert.deepEqual(deleted.settings,changed.settings.map(v=>JSON.stringify(v)===JSON.stringify(themesBeforeDelete)?themesBeforeDelete.filter(t=>t.themeName!=='New theme'):v));assert.deepEqual(errors,[]);
  return {name,layoutChecks,syntheticSafeAreaChecks,autoTypes:[0,1,2,'dictionary','theme','txt'],phonePortraitLandscapeAndIpadSplit:true,allTouchTargets44:true,previewAndCancelNoWrites:true,actualCancellations:2,selectedActualCounts:[1,2,1,2,2,2],txtIdSelectionAndLocalStatePreserved:true,txtAllSkippedNoWrites:true,txtAliasPreviewAndUnsafeIdRejection:true,dictionaryLocalStateAndUnknownFieldsPreserved:true,themeChangedSelectionAndPositionPreserved:true,themeImportDoesNotActivate:true,unchangedThemeConfirmationNoWrites:true,themeDeleteConfirmationReachable:true,themeDeleteCancelAndEscapeNoWrites:true,themeDeleteOnlySelectedConfig:true,savedAutoTypeAndMetadataPreserved:true,reloadDataExact:true,originalSourceAndRuleStatePreserved:true,physicalDevicesAccessed:false};
 }catch(error){if(page){console.error((await page.locator('body').innerText()).slice(-2500));console.error(await page.locator('.modal,#source-toolbar,.modal header,[aria-label="书源管理菜单"]').evaluateAll(nodes=>nodes.map(n=>({tag:n.className,box:n.getBoundingClientRect().toJSON(),display:getComputedStyle(n).display,visibility:getComputedStyle(n).visibility}))));console.error('Page errors',errors);if(process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,`browser-${name}-failure.png`)}).catch(()=>{});}throw error;}finally{await browser.close();}
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));console.log(JSON.stringify(await check()));})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
