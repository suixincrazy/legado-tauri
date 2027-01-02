const fs=require('node:fs'),path=require('node:path'),esbuild=require('esbuild');
async function fixture(){
 const common={bundle:true,write:false,outdir:'out',platform:'browser',format:'esm',target:['es2021','chrome90','safari15'],minify:true,external:['node:fs','fs','path','/legado/*'],define:{'process.env.NODE_ENV':'"production"'}};
 const raw={name:'raw',setup(b){b.onResolve({filter:/\?raw$/},a=>({path:path.resolve(a.resolveDir,a.path.slice(0,-4)),namespace:'raw'}));b.onLoad({filter:/.*/,namespace:'raw'},a=>({contents:fs.readFileSync(a.path,'utf8'),loader:'text'}));b.onLoad({filter:/legacy-settings\.ts$/},a=>({contents:fs.readFileSync(a.path,'utf8').replace(/import\.meta\.glob<string>\([^;]+\)/,'{}'),loader:'ts'}));}};
 const workers={};
 for(const name of ['replacement','resegment','reader-search','local-zip','txt-rules']){const result=await esbuild.build({...common,entryPoints:[path.join(__dirname,'../src/'+name+'.worker.ts')],plugins:[raw]});workers[name]=result.outputFiles.find(x=>x.path.endsWith('.js')).text;}
 const inline={name:'real-workers',setup(b){b.onLoad({filter:/(replacement|reader-content|reader-search|local-zip|txt-rules)\.ts$/},a=>({contents:fs.readFileSync(a.path,'utf8').replace(/new URL\('\.\/(replacement|resegment|reader-search|local-zip|txt-rules)\.worker\.ts',\s*import\.meta\.url\)/g,(_,name)=>'URL.createObjectURL(new Blob(['+JSON.stringify(workers[name])+'],{type:"text/javascript"}))'),loader:'ts'}));}};
 const build=await esbuild.build({...common,entryPoints:[path.join(__dirname,'uncached-speech-check.tsx')],plugins:[raw,inline]});
 const script=build.outputFiles.find(x=>x.path.endsWith('.js')).text,css=build.outputFiles.find(x=>x.path.endsWith('.css')).text;
 return {html:'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+css+'</style></head><body><div id="root"></div><script type="module">'+script.replaceAll('</script','<\\/script')+'</script></body></html>',css};
}
module.exports=fixture;
if(require.main===module)fixture().then(({html})=>{const folder=path.join(__dirname,'ios-browser-checks/Fixtures');fs.mkdirSync(folder,{recursive:true});fs.writeFileSync(path.join(folder,'uncached-speech.html'),html);console.log('Generated public uncached speech fixture with real workers');}).catch(error=>{console.error(error);process.exitCode=1;});
