const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const engines=require(process.env.READER_PLAYWRIGHT||'playwright'),root=path.resolve(__dirname,'..');
const requests=[],canceled=[];let slow=false;
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 if(url.pathname.startsWith('/public/')){
  requests.push({path:url.pathname,key:url.searchParams.get('q')});res.setHeader('Content-Type','text/html; charset=utf-8');
  if(slow){res.on('close',()=>{if(!res.writableEnded)canceled.push(url.pathname);});return;}
  const stage=url.pathname.split('/')[2];res.end(stage==='search'||stage==='explore'?'<a href="/public/book">Public</a>':stage==='book'?'<a href="/public/toc">Contents</a>':stage==='toc'?'<a href="/public/chapter">Chapter</a>':'<p>Public body</p>');return;
 }
 const file=path.resolve(root,'dist',url.pathname==='/'?'index.html':'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(path.join(root,'dist')+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
async function until(check){const end=Date.now()+12000;while(!await check()){if(Date.now()>end)throw Error('Keyword condition timed out '+JSON.stringify(requests));await new Promise(resolve=>setTimeout(resolve,20));}}
async function run(){
 const engine=process.env.RSS_CHECK_ENGINE||'webkit',launch={headless:true};
 if(engine==='chromium'){const defaults=process.env.RSS_CHROMIUM_DEFAULT_DISABLE_FEATURES;assert.ok(defaults);launch.executablePath=process.env.RSS_CHROMIUM_PATH;launch.ignoreDefaultArgs=['--disable-features='+defaults];launch.args=['--disable-features='+[...new Set([...defaults.split(','),'AutofillAiWalletPrivatePasses'])].join(',')];}
 const browser=await engines[engine].launch(launch),origin='http://127.0.0.1:'+server.address().port,errors=[];let page;
 try{
  page=await browser.newPage({viewport:{width:390,height:844}});page.on('pageerror',error=>errors.push(error.message));await page.goto(origin);await page.getByRole('button',{name:'搜索书籍',exact:true}).waitFor();
  const source={bookSourceUrl:origin+'/public/source',bookSourceName:'Public keyword',extra:{kept:true},searchUrl:origin+'/public/search?q={{key}}',ruleSearch:{bookList:'a',name:'text',bookUrl:'href',checkKeyWord:'Configured'},ruleBookInfo:{tocUrl:'a@href'},ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'},ruleContent:{content:'p@text'}};
  const second={...source,bookSourceUrl:origin+'/public/second',bookSourceName:'Second keyword',ruleSearch:{...source.ruleSearch,checkKeyWord:'Second'}};
  await page.evaluate(async sources=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),tx=db.transaction(['sources','sourceRevisions'],'readwrite');for(const name of ['sources','sourceRevisions'])tx.objectStore(name).clear();for(const s of sources){tx.objectStore('sources').put(s,s.bookSourceUrl);tx.objectStore('sourceRevisions').put(crypto.randomUUID(),s.bookSourceUrl);}await new Promise(resolve=>tx.oncomplete=resolve);db.close();},[source,second]);
  const snapshot=()=>page.evaluate(async()=>{const db=await new Promise(resolve=>{const q=indexedDB.open('legado-reader');q.onsuccess=()=>resolve(q.result);}),out={};for(const name of db.objectStoreNames)out[name]=await new Promise(resolve=>{const q=db.transaction(name).objectStore(name).getAll();q.onsuccess=()=>resolve(q.result);});db.close();return out;});
  const stored=async()=>(await snapshot()).sources.find(s=>s.bookSourceName==='Public keyword');
  const enter=async()=>{await page.getByRole('button',{name:'我的',exact:true}).click();await page.getByRole('button',{name:/^书源管理/}).click();};
  const edit=async()=>{await page.getByRole('button',{name:'编辑 Public keyword',exact:true}).click();await page.getByRole('navigation',{name:'书源编辑栏目'}).getByRole('button',{name:'搜索',exact:true}).click();};
  const field=()=>page.getByRole('textbox',{name:'校验关键字（checkKeyWord）',exact:true});
  const save=async()=>{await page.getByRole('button',{name:'保存',exact:true}).click();await page.getByRole('button',{name:'编辑 Public keyword',exact:true}).waitFor();};
  const checkDialog=()=>page.getByRole('dialog',{name:'校验书源',exact:true}),debugDialog=()=>page.getByRole('dialog',{name:'调试源',exact:true});
  const openCheck=async()=>{await page.getByRole('button',{name:'书源管理菜单',exact:true}).click();await page.getByRole('button',{name:'校验书源',exact:true}).click();};
  const closeCheck=()=>checkDialog().getByRole('button',{name:'关闭',exact:true}).click();
  const check=async fallback=>{await checkDialog().getByRole('textbox',{name:'校验关键词',exact:true}).fill(fallback);await checkDialog().getByRole('button',{name:'校验当前列表',exact:true}).click();await until(()=>checkDialog().getByRole('button',{name:'校验当前列表',exact:true}).isEnabled());};
  const openDebug=async()=>{await page.getByRole('button',{name:'调试源',exact:true}).click();await debugDialog().getByRole('button',{name:'停止加载发现',exact:true}).waitFor({state:'hidden'});};
  const debugInput=()=>debugDialog().getByRole('textbox',{name:'调试输入',exact:true});
  const debug=async()=>{await debugDialog().getByRole('button',{name:'开始调试',exact:true}).click();await debugDialog().getByText(/︽正文页解析完成/).waitFor();await debugDialog().getByRole('button',{name:'停止调试',exact:true}).waitFor({state:'hidden'});};
  const closeDebug=()=>debugDialog().locator(':scope > header').getByRole('button',{name:'关闭',exact:true}).click();
  await page.reload();await enter();let cases=0;
  for(const keyword of ['  Saved keyword  ','',' \t\n','https://example.com/book','Category::'+origin+'/public/explore','++'+origin+'/public/toc','--'+origin+'/public/chapter','HTTP word']){
   await edit();await field().fill(keyword);await save();await edit();assert.equal(await field().inputValue(),keyword);await save();assert.equal((await stored()).ruleSearch.checkKeyWord,keyword);
   await openCheck();let mark=requests.length;await check('Fallback');assert.equal((await stored()).checkResult.status,'ok');const expected=keyword.trim()&&!['http','::','++','--'].some(m=>keyword.includes(m))?keyword:'Fallback';assert.deepEqual(requests.slice(mark).filter(r=>r.path==='/public/search').map(r=>r.key).sort(),[expected,'Second'].sort());await closeCheck();
   if(keyword==='https://example.com/book'){await edit();await field().fill(origin+'/public/book');await save();}
   await edit();await openDebug();const value=keyword==='https://example.com/book'?origin+'/public/book':keyword.trim()?keyword:'我的';assert.equal(await debugInput().inputValue(),value);mark=requests.length;await debug();const first=value.startsWith('http')?'/public/book':value.includes('::')?'/public/explore':value.startsWith('++')?'/public/toc':value.startsWith('--')?'/public/chapter':'/public/search';assert.equal(requests[mark].path,first);
   await debugInput().fill('Explicit query');mark=requests.length;await debug();assert.equal(requests[mark].key,'Explicit query');await debugInput().fill('');mark=requests.length;await debugDialog().getByRole('button',{name:'开始调试',exact:true}).click();assert.equal(requests.length,mark);assert.equal(await debugInput().inputValue(),'');await closeDebug();await save();cases++;
  }
  await edit();await field().fill('Configured');await save();await openCheck();let mark=requests.length;await check('');assert.deepEqual(requests.slice(mark).filter(r=>r.path==='/public/search').map(r=>r.key).sort(),['Configured','Second'].sort());await closeCheck();
  await edit();await field().fill('  ');await save();await openCheck();const before=await snapshot();mark=requests.length;await check('');assert.equal(requests.length,mark);await checkDialog().getByRole('alert').waitFor();assert.deepEqual(await snapshot(),before);await closeCheck();
  await edit();await field().fill('Configured');await save();await openCheck();const cancelBefore=await snapshot();slow=true;mark=requests.length;await checkDialog().getByRole('button',{name:'校验当前列表',exact:true}).click();await until(()=>requests.length>mark);await checkDialog().getByRole('button',{name:'停止校验',exact:true}).click();await until(()=>canceled.length===1);assert.deepEqual(await snapshot(),cancelBefore);slow=false;await check('Fallback');await closeCheck();
  await edit();await openDebug();const debugBefore=await snapshot();slow=true;mark=requests.length;await debugDialog().getByRole('button',{name:'开始调试',exact:true}).click();await until(()=>requests.length>mark);await debugDialog().getByRole('button',{name:'停止调试',exact:true}).click();await until(()=>canceled.length===2);assert.deepEqual(await snapshot(),debugBefore);slow=false;await debug();await closeDebug();await save();
  await page.reload();await enter();await edit();assert.equal(await field().inputValue(),'Configured');assert.deepEqual(errors,[]);
  return {engine,requests:requests.length,serverVerifiedCancellations:canceled.length,cases,editorSaveReopen:true,perSourceSelection:true,emptyFallbackPreflightZeroWrites:true,defaultAndExplicitDebug:true,reload:true};
 }catch(error){if(page&&process.env.RSS_CHECK_EVIDENCE)await page.screenshot({path:path.join(process.env.RSS_CHECK_EVIDENCE,'keyword-'+engine+'-failure.png')}).catch(()=>{});throw error;}finally{await browser.close();}
}
(async()=>{await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));console.log(JSON.stringify(await run()));})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{server.closeAllConnections();server.close();});
