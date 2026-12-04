const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..'),requests=[];
function png(){
 const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;};
 const chunk=(type,data)=>{const b=Buffer.concat([Buffer.from(type),data]),size=Buffer.alloc(4),sum=Buffer.alloc(4);size.writeUInt32BE(data.length);sum.writeUInt32BE(crc(b));return Buffer.concat([size,b,sum]);};
 const header=Buffer.alloc(13);header.writeUInt32BE(160);header.writeUInt32BE(90,4);header[8]=8;header[9]=2;const pixels=Buffer.alloc(481*90,130);for(let y=0;y<90;y++)pixels[y*481]=0;
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
const picture=png();
const markup=()=>'<h2>Public heading</h2><p>Public <strong>bold</strong> and <em>emphasis</em>.</p><img src="../image/good" alt="Public image"><p><a href="../opened">Public link</a></p><ul><li>First item</li><li>Second item</li></ul><blockquote>Public quote</blockquote><pre>'+('long-code-'.repeat(60))+'</pre><table><tr><th>Heading</th><th>Value</th></tr><tr><td>Public cell</td><td>Value</td></tr></table><img src="../image/missing" alt="Missing image"><script>window.rssUnsafe=1</script><iframe src="/unexpected-frame"></iframe><form><input autofocus><button>Hidden submit</button></form><style>body{display:none}</style><a href="javascript:alert(1)">Unsafe link</a>';
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1'),event={path:url.pathname,query:url.search,authorization:req.headers.authorization,cookie:req.headers.cookie,cancelled:false};
 if(/^\/(source|article|final|image|slow|opened|unexpected)/.test(url.pathname)){
  requests.push(event);res.on('close',()=>{if(!res.writableEnded)event.cancelled=true;});res.setHeader('Cache-Control','no-store');
  if(url.pathname==='/source'){res.setHeader('Content-Type','text/html');res.end('<article><h2>Public rich article</h2><a href="/article">Read</a><p>Original summary</p></article>');return;}
  if(url.pathname==='/article'){res.writeHead(302,{Location:'/final/page'});res.end();return;}
  if(url.pathname==='/final/page'){res.setHeader('Content-Type','text/html;charset=utf-8');res.end('<main>'+markup()+'</main><a class="next" href="/final/second">Next</a>');return;}
  if(url.pathname==='/final/second'){res.setHeader('Content-Type','text/html');res.end('<main><p>Public second page.</p></main>');return;}
  if(url.pathname==='/slow-body'){setTimeout(()=>{if(!res.destroyed)res.end('<main><p>Late body</p></main>');},2500);return;}
  if(url.pathname==='/slow-image-body'){res.setHeader('Content-Type','text/html');res.end('<main><p>Slow image body.</p><img src="/slow-image" alt="Slow"></main>');return;}
  if(url.pathname==='/slow-image'){res.setHeader('Content-Type','image/png');setTimeout(()=>{if(!res.destroyed)res.end(picture);},2500);return;}
  if(url.pathname==='/image/good'){res.setHeader('Content-Type','image/png');res.end(picture);return;}
  if(url.pathname==='/image/missing'){res.writeHead(404);res.end('Missing');return;}
  if(url.pathname==='/opened'){res.setHeader('Content-Type','text/html');res.end('<p>Public linked page</p>');return;}
  res.writeHead(404);res.end('Unexpected');return;
 }
 let file=path.join(root,'dist',url.pathname);if(!fs.existsSync(file)||fs.statSync(file).isDirectory())file=path.join(root,'dist/index.html');res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
async function check(){
 const name=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};
 if(name==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[name].launch(options),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:834,height:1194}});page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.waitForSelector('.bottom-nav');
  await page.evaluate(async origin=>{
   const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),tx=db.transaction(['feeds','settings','sourceState','rssFavorites'],'readwrite');
   for(const [id,title,article] of [['rich','Public rich','/article'],['body','Public slow body','/slow-body'],['image','Public slow image','/slow-image-body']])tx.objectStore('feeds').put({id,name:title,url:origin+'/source?kind='+id,enabled:true,legacy:{sourceUrl:origin+'/source?kind='+id,ruleArticles:'article',ruleTitle:'h2@text',ruleLink:'@js:'+JSON.stringify(article),ruleDescription:'p@text',ruleContent:'main@html',nextContentUrl:id==='rich'?'a.next@href':''}},id);
   tx.objectStore('settings').put({startPage:'subscriptions',welcomeShowTime:0,readingRecordEnabled:false,rssHistoryEnabled:true},'reader');tx.objectStore('sourceState').put({value:'keep-unrelated'},'public-unrelated');
   tx.objectStore('rssFavorites').put({sourceUrl:'https://original.test/feed',sourceName:'Original',url:'https://original.test/article',title:'Original',content:'Original summary',body:'Original saved body',group:'Original',savedAt:1},['https://original.test/feed','https://original.test/article']);
   await new Promise(resolve=>tx.oncomplete=resolve);db.close();
  },origin);await page.reload();
  await page.waitForFunction(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);});const value=await new Promise(resolve=>{const q=db.transaction('settings').objectStore('settings').get('backupConfig');q.onsuccess=()=>resolve(q.result);});db.close();return !!value?.deviceName;});
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),out={};for(const n of db.objectStoreNames)if(n!=='backups')out[n]=await new Promise(resolve=>{const q=db.transaction(n).objectStore(n).getAll();q.onsuccess=()=>resolve(q.result);});db.close();return out;});
  const initial=await snapshot(),open=async title=>{await page.locator('.source-row strong').filter({hasText:new RegExp('^'+title+'$')}).click();await page.locator('.article-row').first().click();};
  await open('Public rich');await page.getByText('Public second page.',{exact:true}).waitFor();await page.locator('.rss-rich img').first().scrollIntoViewIfNeeded();await page.waitForFunction(()=>document.querySelector('.rss-rich img')?.naturalWidth>0);
  await page.locator('.rss-rich .rss-article-image').last().scrollIntoViewIfNeeded();await page.locator('.rss-rich [data-failed=true]').waitFor();
  assert.equal(await page.locator('.rss-rich strong').innerText(),'bold');assert.equal(await page.locator('.rss-rich iframe,.rss-rich script,.rss-rich form,.rss-rich style').count(),0);assert.equal(await page.evaluate(()=>window.rssUnsafe),undefined);
  const link=page.getByRole('link',{name:'Public link',exact:true});assert.equal(await link.getAttribute('href'),origin+'/opened');assert.equal(await link.getAttribute('rel'),'noopener noreferrer');assert.equal(requests.filter(r=>r.path==='/opened').length,0);
  let layoutChecks=0;for(const [width,height] of [[320,568],[390,844],[834,1194],[1194,834],[640,360]]){
   await page.setViewportSize({width,height});await link.scrollIntoViewIfNeeded();const box=await link.boundingBox();assert.ok(box.width>=44&&box.height>=44&&box.x>=0&&box.x+box.width<=width+1);assert.ok(await page.locator('.rss-article').evaluate(el=>el.scrollWidth<=el.clientWidth+1));assert.ok(await page.locator('.rss-rich').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   const header=await page.locator('.rss-reader .activity-page>header').evaluate(el=>({width:el.clientWidth,overflow:el.scrollWidth-el.clientWidth,buttons:[...el.querySelectorAll('button')].map(n=>({w:n.getBoundingClientRect().width,h:n.getBoundingClientRect().height}))}));assert.ok(header.overflow<=1&&header.buttons.every(b=>b.w>=44&&b.h>=44),JSON.stringify(header));layoutChecks++;
  }
  await page.setViewportSize({width:834,height:1194});await page.locator('.rss-rich h2').scrollIntoViewIfNeeded();if(process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,`browser-${name}-rich.png`)});
  const popupPromise=page.waitForEvent('popup');await link.click();const popup=await popupPromise;await popup.waitForLoadState();assert.equal(popup.url(),origin+'/opened');assert.equal(await popup.evaluate(()=>window.opener),null);await popup.close();
  await page.getByRole('button',{name:'收藏文章',exact:true}).click();await page.locator('.favorite-form').waitFor();await page.locator('.favorite-form').getByRole('button',{name:'保存',exact:true}).click();
  const saved=await snapshot(),favorite=saved.rssFavorites.find(v=>v.title==='Public rich article'),history=saved.rssHistory.find(v=>v.title==='Public rich article');assert.ok(favorite.body.includes('Public second page.'));assert.ok(favorite.bodyHtml.includes(origin+'/image/good'));assert.equal(favorite.bodyHtml,history.bodyHtml);assert.equal(favorite.body,history.body);assert.ok(saved.rssFavorites.some(v=>v.title==='Original'&&v.body==='Original saved body'));
  await page.keyboard.press('Escape');const bodyRequests=requests.filter(r=>['/article','/final/page','/final/second'].includes(r.path)).length;await page.locator('.article-row').first().click();await page.locator('.rss-rich strong').waitFor();assert.equal(requests.filter(r=>['/article','/final/page','/final/second'].includes(r.path)).length,bodyRequests);await page.keyboard.press('Escape');
  await page.reload();await page.getByRole('button',{name:'文章收藏',exact:true}).click();await page.getByLabel('收藏分组',{exact:true}).selectOption(favorite.group);await page.locator('.rss-favorites .source-row strong').filter({hasText:/^Public rich article$/}).click();await page.locator('.rss-rich strong').waitFor();assert.equal(requests.filter(r=>['/article','/final/page','/final/second'].includes(r.path)).length,bodyRequests);await page.keyboard.press('Escape');await page.keyboard.press('Escape');
  await open('Public slow body');await page.getByRole('button',{name:'停止加载正文',exact:true}).click();await page.getByText('正文加载已停止',{exact:true}).waitFor();await page.waitForTimeout(2700);assert.ok(requests.some(r=>r.path==='/slow-body'&&r.cancelled));assert.equal(await page.locator('.rss-content').textContent(),'Original summary');await page.keyboard.press('Escape');
  await open('Public slow image');await page.getByText('Slow image body.',{exact:true}).waitFor();await page.locator('.rss-rich .rss-article-image').scrollIntoViewIfNeeded();let end=Date.now()+10000;while(!requests.some(r=>r.path==='/slow-image')){assert.ok(Date.now()<end);await page.waitForTimeout(30);}await page.keyboard.press('Escape');await page.waitForTimeout(2700);assert.ok(requests.some(r=>r.path==='/slow-image'&&r.cancelled));
  const after=await snapshot();for(const key of Object.keys(initial).filter(k=>!['rssFavorites','rssHistory'].includes(k)))assert.deepEqual(after[key],initial[key],key);assert.ok(requests.filter(r=>r.path.startsWith('/image/')||r.path==='/slow-image').every(r=>!r.cookie&&!r.authorization));assert.ok(!requests.some(r=>r.path.startsWith('/unexpected')));assert.deepEqual(errors,[]);
  return {name,layoutChecks,semanticContent:true,linksExplicitAndNoOpener:true,sanitizedMarkup:true,isolatedImages:true,image404Placeholder:true,bodyAndImageCancellations:2,favoriteHistoryRichSnapshots:true,reopenAndReloadWithoutBodyFetch:true,unrelatedDataPreserved:true};
 }catch(error){if(page){if(process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,`browser-${name}-rich-failure.png`)}).catch(()=>{});console.error((await page.locator('body').innerText()).slice(-2200));console.error('Page errors',errors);}throw error;}finally{await browser.close();}
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));console.log(JSON.stringify(await check()));})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
