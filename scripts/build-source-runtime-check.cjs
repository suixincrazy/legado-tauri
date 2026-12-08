const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
async function fixture(){
  const result=await require('esbuild').build({
    entryPoints:[path.join(__dirname,'source-runtime-check.ts')],bundle:true,write:false,format:'iife',platform:'browser',
    target:['es2021','chrome90','safari15'],minifyIdentifiers:false,minifySyntax:true,minifyWhitespace:true,
    plugins:[{name:'raw-source',setup(build){
      build.onResolve({filter:/\?raw$/},args=>({path:path.resolve(args.resolveDir,args.path.slice(0,-4)),namespace:'raw-source'}));
      build.onLoad({filter:/.*/,namespace:'raw-source'},args=>({contents:fs.readFileSync(args.path,'utf8'),loader:'text'}));
    }}],
    external:['fs','node:fs','path','node:path'],loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"production"'},
  });
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"></head><body>Public source runtime checks<script>'+result.outputFiles[0].text.replaceAll('</script','<\\/script')+'</script></body></html>';
}
module.exports=fixture;
if(require.main===module)fixture().then(html=>{
  const folder=path.join(root,'scripts/ios-browser-checks/Fixtures');fs.mkdirSync(folder,{recursive:true});
  fs.writeFileSync(path.join(folder,'runtime.html'),html);console.log('Generated public source runtime fixture');
}).catch(error=>{console.error(error);process.exitCode=1;});
