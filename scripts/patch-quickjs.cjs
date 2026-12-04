const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'../node_modules/quickjs-emscripten-core');
if(JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version!=='0.32.0')throw new Error('Review QuickJS cleanup patch for the installed version');
const before='this.callbacks.deleteRuntime(rt_ptr),this.ffi.QTS_FreeRuntime(rt_ptr)';
const after='this.ffi.QTS_FreeRuntime(rt_ptr),this.callbacks.deleteRuntime(rt_ptr)';
for(const name of ['index.js','chunk-TAV5CUKK.mjs']){
  const file=path.join(root,'dist',name),source=fs.readFileSync(file,'utf8');
  if(source.includes(before))fs.writeFileSync(file,source.replace(before,after));
  else if(!source.includes(after))throw new Error('QuickJS runtime cleanup pattern changed: '+name);
}
