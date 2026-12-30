const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..'),requests=[];
function png(width,height){
 const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
 const chunk=(type,data)=>{const b=Buffer.concat([Buffer.from(type),data]),size=Buffer.alloc(4),sum=Buffer.alloc(4);size.writeUInt32BE(data.length);sum.writeUInt32BE(crc(b));return Buffer.concat([size,b,sum]);};
 const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=2;const pixels=Buffer.alloc((width*3+1)*height,135);for(let y=0;y<height;y++)pixels[y*(width*3+1)]=0;
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
const images=[png(100,180),png(180,90)];
const items=(start,end)=>Array.from({length:end-start},(_,j)=>{const i=start+j;return `<article><h2>Article ${i}</h2><a href="/body/${i}">Read</a><time>2026-12-04</time><p>${'Public summary '.repeat(i%4+1)}</p><img src="/image/${i}"></article>`;}).join('');
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1'),event={path:url.pathname,query:url.search,auth:req.headers.authorization,cookie:req.headers.cookie,cancelled:false};
 if(/^\/(source|search|body|image|slow)(\/|$)/.test(url.pathname)){
  requests.push(event);res.on('close',()=>{if(!res.writableEnded)event.cancelled=true;});
  if(url.pathname.startsWith('/slow/')){res.setHeader('Content-Type','image/png');setTimeout(()=>{if(!res.destroyed)res.end(images[0]);},2500);return;}
  if(url.pathname.startsWith('/image/')){const n=Number(url.pathname.split('/').pop());if(n===3){res.writeHead(404);res.end('Missing');}else{res.setHeader('Content-Type','image/png');res.end(images[n%2]);}return;}
  res.setHeader('Content-Type','text/html;charset=utf-8');if(url.pathname.startsWith('/body/')){res.end('<main>Public full body.</main>');return;}
  const next=url.searchParams.get('page')==='2';res.end(items(next?6:0,next?9:6)+(next?'':'<a class="next" href="?page=2">More</a>'));return;
 }
 let file=path.join(root,'dist',url.pathname);if(!fs.existsSync(file)||fs.statSync(file).isDirectory())file=path.join(root,'dist/index.html');res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
async function check(){
 const name=process.env.RSS_CHECK_ENGINE||'webkit',options={headless:true};if(name==='chromium'){
  const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults,'Provide the selected Playwright default disabled features');
  options.executablePath=process.env.RSS_CHROMIUM_PATH;options.ignoreDefaultArgs=['--disable-features='+defaults];options.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];
 }
 const browser=await engines[name].launch(options);let page;const origin='http://127.0.0.1:'+server.address().port,errors=[];
 try{
  page=await browser.newPage({viewport:{width:834,height:1194}});page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await page.waitForSelector('.bottom-nav');await page.evaluate(async origin=>{
   const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),tx=db.transaction(['feeds','settings','sourceState'],'readwrite');
   tx.objectStore('feeds').put({id:'public-presentation',name:'Public presentation',url:origin+'/source',enabled:true,legacy:{sourceUrl:origin+'/source',articleStyle:0,ruleArticles:'article',ruleTitle:'h2@text',ruleLink:'a@href',ruleImage:'img@src',ruleDescription:'p@text',rulePubDate:'time@text',ruleNextPage:'a.next@href',ruleContent:'main@text',searchUrl:'/search?q={{key}}',extension:{public:true}}},'public-presentation');tx.objectStore('settings').put({startPage:'subscriptions',welcomeShowTime:0,readingRecordEnabled:false},'reader');tx.objectStore('sourceState').put({value:'preserve-session'},'public-unrelated');await new Promise(resolve=>tx.oncomplete=resolve);db.close();
  },origin);await page.reload();
  // The first startup writes the backup configuration independently of editor actions.
  await page.waitForFunction(async()=>{
   const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
   try{
    const config=await new Promise((resolve,reject)=>{const q=db.transaction('settings').objectStore('settings').get('backupConfig');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
    return !!config?.deviceName;
   }finally{db.close();}
  });
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),out={};for(const name of db.objectStoreNames)if(name!=='backups')out[name]=await new Promise(resolve=>{const q=db.transaction(name).objectStore(name).getAll();q.onsuccess=()=>resolve(q.result);});db.close();return out;});
  const baseline=await snapshot(),openSource=()=>page.locator('.source-row strong').filter({hasText:/^Public presentation$/}).click();
  const edit=async()=>{await page.getByRole('button',{name:'更多选项',exact:true}).click();await page.getByRole('button',{name:'订阅源管理',exact:true}).click();await page.getByRole('button',{name:'编辑订阅 Public presentation',exact:true}).click();};
  const save=async()=>{const count=requests.length;await page.getByRole('button',{name:'保存',exact:true}).click();await page.waitForSelector('.rss-source-editor',{state:'detached'});assert.equal(requests.length,count);await page.keyboard.press('Escape');};
  let layoutChecks=0;const views=[[320,568],[390,844],[834,1194],[1194,834],[640,360]];
  await edit();for(const [width,height] of views){await page.setViewportSize({width,height});const choice=page.getByLabel('文章布局',{exact:true});await choice.scrollIntoViewIfNeeded();await choice.focus();const box=await choice.boundingBox();assert.ok(box.width>=44&&box.height>=44&&box.x>=0&&box.x+box.width<=width+1);assert.ok(await page.locator('.rss-source-editor').evaluate(el=>el.scrollWidth<=el.clientWidth+1));}await page.setViewportSize({width:834,height:1194});await page.getByLabel('文章布局',{exact:true}).press('ArrowDown');await page.getByLabel('文章布局',{exact:true}).selectOption('4');await page.getByRole('button',{name:'取消',exact:true}).click();assert.deepEqual(await snapshot(),baseline);await page.keyboard.press('Escape');assert.equal(requests.length,0);
  for(let style=0;style<5;style++){
   await edit();await page.getByLabel('文章布局',{exact:true}).selectOption(String(style));await save();await openSource();await page.locator(`.rss-style-${style} .article-row`).nth(5).waitFor();
   for(const [width,height] of views){
    await page.setViewportSize({width,height});await page.locator('.rss-article-list').scrollIntoViewIfNeeded();await page.waitForTimeout(200);
    const layout=await page.locator('.rss-article-list').evaluate(el=>({overflow:el.scrollWidth-el.clientWidth,columns:getComputedStyle(el).gridTemplateColumns.split(' ').length,width:el.clientWidth,items:[...el.querySelectorAll('.article-row')].map(item=>{const r=item.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};}),order:[...el.querySelectorAll('h3')].map(x=>x.textContent)}));
    assert.ok(layout.overflow<=1,JSON.stringify(layout));assert.ok(layout.items.every(r=>r.width>=44&&r.height>=44&&r.x>=0&&r.right<=width+1),JSON.stringify(layout));assert.deepEqual(layout.order,Array.from({length:6},(_,i)=>'Article '+i));
    if(style>=2){const columns=style===4?3:style===3&&layout.width>=700&&width>height?3:2;assert.equal(layout.columns,columns);for(let i=0;i<layout.items.length;i++)for(let j=i+1;j<layout.items.length;j++){const a=layout.items[i],b=layout.items[j];assert.ok(Math.min(a.right,b.right)<=Math.max(a.x,b.x)+1||Math.min(a.bottom,b.bottom)<=Math.max(a.y,b.y)+1,'Cards overlap');}}
    layoutChecks++;
   }
   await page.setViewportSize({width:834,height:1194});await page.locator('.article-row').nth(3).scrollIntoViewIfNeeded();await page.locator('.rss-article-image[data-failed=true]').waitFor();await page.locator('.article-row').first().scrollIntoViewIfNeeded();await page.waitForFunction(()=>document.querySelector('.article-row img')?.naturalWidth>0);
   if(process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,`browser-${name}-style-${style}.png`),fullPage:false});
   await page.getByRole('button',{name:'加载下一页',exact:true}).click();await page.locator('.rss-article-list .article-row').nth(8).waitFor();assert.equal(await page.locator('.rss-article-list .article-row').count(),9);
  }
  await page.locator('.rss-article-list .article-row').first().click();await page.getByText('Public full body.',{exact:true}).waitFor();await page.keyboard.press('Escape');assert.equal(await page.locator('.rss-style-4 .article-row').count(),9);
  await page.getByRole('button',{name:'搜索订阅文章 Public presentation',exact:true}).click();await page.getByLabel('文章关键词',{exact:true}).fill('Reader');await page.getByRole('button',{name:'搜索文章',exact:true}).click();await page.locator('.rss-remote-search .rss-style-4 .article-row').nth(5).waitFor();await page.keyboard.press('Escape');
  await page.reload();await openSource();await page.locator('.rss-style-4 .article-row').nth(5).waitFor();
  await edit();await page.getByRole('button',{name:'列表',exact:true}).click();await page.getByLabel('文章图片规则',{exact:true}).fill('@js:"/slow/public"');await save();await openSource();await page.waitForFunction(()=>document.querySelectorAll('.article-row').length===6);
  let deadline=Date.now()+10000;while(!requests.some(r=>r.path.startsWith('/slow/'))){if(Date.now()>deadline)throw Error('No image request started');await page.waitForTimeout(30);}await page.getByRole('button',{name:'我的',exact:true}).click();await page.waitForTimeout(2800);assert.ok(requests.some(r=>r.path.startsWith('/slow/')&&r.cancelled));
  const saved=await snapshot();assert.equal(saved.feeds[0].articleStyle,4);assert.deepEqual(saved.feeds[0].legacy.extension,{public:true});assert.deepEqual(saved.sourceState,baseline.sourceState);assert.ok(requests.filter(r=>/^\/(image|slow)\//.test(r.path)).every(r=>!r.auth&&!r.cookie));assert.deepEqual(errors,[]);
  return {name,layoutChecks,styles:5,viewports:5,pagination:true,search:true,editorCancelAndZeroNetworkSave:true,reloadPersistence:true,realImagesAndFallback:true,imageCancellation:true,sourceStatePreserved:true};
 }catch(error){if(page&&!page.isClosed()){if(process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,`browser-${name}-failure.png`)}).catch(()=>{});console.error('Page errors:',errors);console.error((await page.locator('body').innerText()).slice(-3000));console.error('Pagination state:',await page.locator('.rss-article-list').evaluateAll(elements=>elements.map(el=>({style:el.className,items:[...el.querySelectorAll('.article-row')].map(n=>({text:n.textContent,width:n.getBoundingClientRect().width,height:n.getBoundingClientRect().height}))}))));console.error('Source requests:',requests.filter(r=>r.path.startsWith('/source')));}throw error;}finally{await browser.close();}
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));console.log(JSON.stringify(await check()));})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
