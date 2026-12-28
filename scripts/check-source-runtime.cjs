const http=require('node:http'),assert=require('node:assert/strict');
const {webkit}=require(process.env.READER_PLAYWRIGHT||'playwright');
(async()=>{
  const html=await require('./build-source-runtime-check.cjs')();
  const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end(html);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await webkit.launch({headless:true});
    const page=await browser.newPage();
    await page.goto('http://127.0.0.1:'+server.address().port);
    for(const scenario of ['initialization-loop','execution','timeout','cancel','rss-library','rss-library-timeout','rss-library-cancel','rss-session','rss-session-cancel','rss-presentation','rss-rich-content','subscription-detection','subscription-dictionary','subscription-theme','subscription-txt','subscription-tts','subscription-list','subscription-edit','book-transport-cancel','book-search-cancel','discovery-cache','discovery-fast-scroll','source-check','source-debugger','source-check-options','source-keyword','source-concurrency','source-quick-mode','source-check-annotations','search-relevance','search-indicators','shelf-tag-content','shelf-tag-colors','shelf-recent','shelf-fast-scroll','library-interval','library-group-filter','library-title-detail','library-group-manager','library-source-change','library-catalog-update','library-cover-persistence','library-cover-restore','library-source-cover-restore','search-scope','search-source-results','search-empty-recovery','search-history','search-results-clear','search-source-layout','search-result-preview','search-preview-actions']){
      const result=await page.evaluate(scenario=>window.runSourceRuntimeCheck(scenario),scenario);
      assert.deepEqual(result,{scenario,passed:true});console.log('Source runtime:',scenario,'passed');
    }
  }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
