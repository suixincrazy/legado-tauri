const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {webkit, chromium} = require(process.env.READER_PLAYWRIGHT || 'playwright');
const root = path.resolve(__dirname, '..');
const ts = require('typescript');
const css = ['styles.css', 'legado.css'].map(file => fs.readFileSync(path.join(root, 'src', file), 'utf8')).join('\n');
const pagination = ts.transpile(fs.readFileSync(path.join(root, 'src/pagination.ts'), 'utf8').replaceAll('export ', ''), {target: ts.ScriptTarget.ES2022});
const text = 'A public text fixture measures chapter pagination across rendering engines. '.repeat(6);
const body = Array.from({length:180}, (_, i) => `<p data-index="${i}">Paragraph ${i+1}. ${text}</p>`).join('');
const style = '--read-font-size:24px;--read-line-height:1.8;--paragraph-gap:0.8em;--read-weight:400;--read-indent:2em;--read-letter-spacing:0em;--read-pad-top:10px;--read-pad-bottom:20px;--read-pad-left:24px;--read-pad-right:24px;--read-title-size:24px;--read-title-align:left;--read-font:serif';
const html = `<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body><section class="reader reader-menu-hidden serif pages" style="${style}"><header class="reader-toolbar hidden-controls">Fixture</header><div class="reader-running-title">Fixture chapter</div><div class="reader-viewport"><article class="chapter-body"><h1>Fixture chapter</h1>${body}<div class="chapter-end">End</div></article></div><div class="reader-footer">Footer</div></section><script>${pagination}</script></body></html>`;

async function probe(name, engine, options) {
  const browser = await engine.launch(options);
  const results = [];
  try {
    const page = await browser.newPage();
    await page.setContent(html);
    for (const [width, height, twoPage, fontSize, padding] of [
      [834,1194,false,24,24], [1194,834,false,24,24], [1194,834,true,24,24],
      [834,1194,true,32,50], [640,360,true,18,16], [390,844,false,24,24],
      [320,568,false,36,40], [1194,834,true,36,80], [834,1194,false,24,24]
    ]) {
      await page.setViewportSize({width,height});
      const result = await page.evaluate(({twoPage,fontSize,padding}) => {
        const reader=document.querySelector('.reader'), v=document.querySelector('.reader-viewport'), a=document.querySelector('.chapter-body');
        reader.classList.toggle('two-page',twoPage);
        reader.style.setProperty('--read-font-size',fontSize+'px');
        reader.style.setProperty('--read-pad-left',padding+'px');
        reader.style.setProperty('--read-pad-right',(padding+7)+'px');
        if(typeof layoutPages === 'function') layoutPages(v,a,true);
        v.scrollLeft=0;
        const before=pagination(v,a);
        const verticalOverflow=v.scrollHeight-v.clientHeight;
        v.scrollLeft=before.stride;
        const next=pagination(v,a);
        v.scrollLeft=(before.total-1)*before.stride;
        const last=pagination(v,a), end=a.querySelector('.chapter-end').getBoundingClientRect(), bounds=v.getBoundingClientRect();
        const endVisible=end.left<bounds.right&&end.right>bounds.left&&end.top<bounds.bottom&&end.bottom>bounds.top;
        v.scrollLeft=Math.round(.5*(before.total-1))*before.stride;
        const resumed=pagination(v,a);
        v.scrollLeft=0;
        return {before,next,last,resumed,verticalOverflow,endVisible,columnWidth:getComputedStyle(a).columnWidth};
      },{twoPage,fontSize,padding});
      const label=`${name} ${width}x${height} twoPage=${twoPage} font=${fontSize}`;
      assert.ok(result.before.total>1,`${label}: chapter must have multiple pages`);
      assert.equal(result.next.current,2,`${label}: next page`);
      assert.ok(result.verticalOverflow<=1,`${label}: text must not overflow below viewport (${result.verticalOverflow})`);
      assert.equal(result.last.current,result.before.total,`${label}: last page`);
      assert.ok(result.endVisible,`${label}: chapter end must be visible`);
      assert.equal(result.resumed.current,Math.round(.5*(result.before.total-1))+1,`${label}: saved progress`);
      results.push({width,height,twoPage,fontSize,padding,...result});
    }
    const scroll=await page.evaluate(()=>{
      const reader=document.querySelector('.reader'),v=document.querySelector('.reader-viewport'),a=document.querySelector('.chapter-body');
      reader.classList.remove('pages');reader.classList.add('scroll');
      if(typeof layoutPages==='function')layoutPages(v,a,false);
      v.scrollTop=500;
      return {top:v.scrollTop,overflow:v.scrollHeight-v.clientHeight,height:a.style.height,columnWidth:a.style.columnWidth};
    });
    assert.ok(scroll.top>0&&scroll.overflow>0,`${name}: scroll reading remains available`);
    assert.equal(scroll.height,'');assert.equal(scroll.columnWidth,'');
    return {name,version:browser.version(),cases:results,scroll};
  } finally {await browser.close();}
}
(async()=>{
  const result=[await probe('webkit',webkit,{headless:true})];
  if(process.env.READER_CHROMIUM)result.push(await probe('chromium',chromium,{headless:true,executablePath:process.env.READER_CHROMIUM,args:['--disable-features=AutofillAiWalletPrivatePasses']}));
  const report=JSON.stringify(result,null,2);
  if(process.env.READER_REPORT)fs.writeFileSync(process.env.READER_REPORT,report+'\n');
  console.log(report);
})().catch(error=>{console.error(error);process.exitCode=1;});
