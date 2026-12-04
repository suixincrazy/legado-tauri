from pathlib import Path
import os

mode=os.environ['PROBE_VARIANT']
p=Path('src/source-runtime.ts');s=p.read_text()
if mode.startswith('custom-'):
    old="    const { default: variant } = await import('@jitl/quickjs-singlefile-cjs-release-asyncify');"
    assert old in s
    s=s.replace(old,"""    const { QuickJSAsyncFFI } = await import('@jitl/quickjs-singlefile-cjs-release-asyncify/ffi');
    const { default: loader } = await import('@jitl/quickjs-singlefile-cjs-release-asyncify/emscripten-module');
    const variant={type:'async' as const,importFFI:async()=>QuickJSAsyncFFI,importModuleLoader:async()=>loader};""")
if mode in ['dispose-031','dispose-032']:
    old='      if (this.vm) this.vm.dispose();'
    assert old in s
    s=s.replace(old,'      if (this.vm) { const runtime=this.vm.runtime; this.vm.dispose(); if(runtime.alive)runtime.dispose(); }')
if mode in ['serial-restart','serial-032']:
    p2=Path('src/RssSourceDebugger.tsx');t=p2.read_text()
    t=t.replace('  const current=useRef(0)', '  const pending=useRef<Promise<unknown>|null>(null);\n  const current=useRef(0)')
    old='      const value=await debugRssSource(run.feed,run.target,run.input,{signal:abort.signal,session:run.session,onEvent:event=>add(rssDebugEvent(++sequence.current,event))},cursor);'
    assert old in t
    t=t.replace(old,'      await pending.current?.catch(()=>{});if(id!==current.current)return;\n      const work=debugRssSource(run.feed,run.target,run.input,{signal:abort.signal,session:run.session,onEvent:event=>add(rssDebugEvent(++sequence.current,event))},cursor);pending.current=work;\n      const value=await work;')
    p2.write_text(t,encoding='utf-8',newline='\n')
if mode in ['browser-032','wasmfile-032','compiled-032','compiled-031','compiled-ng','optimized-032','optimized-compiled-032']:
    package='@jitl/quickjs-singlefile-browser-release-asyncify' if mode=='browser-032' else '@jitl/quickjs-ng-wasmfile-release-asyncify' if mode=='compiled-ng' else '@jitl/quickjs-wasmfile-release-asyncify'
    s=s.replace('@jitl/quickjs-singlefile-cjs-release-asyncify',package)
    if mode!='browser-032':
        s=s.replace('newQuickJSAsyncWASMModuleFromVariant,','newQuickJSAsyncWASMModuleFromVariant, newVariant,')
        s=s.replace('    const module = await newQuickJSAsyncWASMModuleFromVariant(variant);',f"    const wasm=await import('{package}/wasm?url');\n    const module = await newQuickJSAsyncWASMModuleFromVariant(newVariant(variant,{{wasmLocation:wasm.default}}));")
        p2=Path('scripts/build-source-runtime-check.cjs');t=p2.read_text()
        old="      build.onResolve({filter:/\\?raw$/}"
        assert old in t
        t=t.replace(old,"      build.onResolve({filter:/\\/wasm\\?url$/},args=>({path:require.resolve(args.path.slice(0,-4)),namespace:'wasm-data'}));\n      build.onLoad({filter:/.*/,namespace:'wasm-data'},args=>({contents:JSON.stringify('data:application/octet-stream;base64,'+fs.readFileSync(args.path).toString('base64')),loader:'json'}));\n"+old)
        p2.write_text(t,encoding='utf-8',newline='\n')
        if mode in ['compiled-032','compiled-031','compiled-ng','optimized-compiled-032']:
            s=s.replace('export class SourceRuntime {','let compiled:Promise<WebAssembly.Module>|undefined;\nexport class SourceRuntime {')
            s=s.replace('newVariant(variant,{wasmLocation:wasm.default})',"newVariant(variant,{wasmModule:()=>compiled??=fetch(wasm.default).then(r=>r.arrayBuffer()).then(b=>WebAssembly.compile(b))})")
if mode=='reuse-clean-031':
    s=s.replace('export class SourceRuntime {','let idleModule: Awaited<ReturnType<typeof newQuickJSAsyncWASMModuleFromVariant>>|undefined;\nexport class SourceRuntime {\n  private module?: Awaited<ReturnType<typeof newQuickJSAsyncWASMModuleFromVariant>>;\n  private initialized=false;')
    s=s.replace('    const module = await newQuickJSAsyncWASMModuleFromVariant(variant);','    const cached=idleModule;idleModule=undefined;\n    const module=this.module=cached??await newQuickJSAsyncWASMModuleFromVariant(variant);')
    s=s.replace('    return this;\n  }','    this.initialized=true;\n    return this;\n  }',1)
    s=s.replace('      if (this.vm) this.vm.dispose();','      if(this.vm){const runtime=this.vm.runtime;this.vm.dispose();if(runtime.alive)runtime.dispose();}\n      if(this.initialized&&!idleModule)idleModule=this.module;this.module=undefined;')
p.write_text(s,encoding='utf-8',newline='\n')
p2=Path('scripts/source-runtime-check.ts');t=p2.read_text()
old="  if(scenario==='subscription-theme')return runSubscriptionThemeCheck();"
assert old in t
t=t.replace(old,"""  if(scenario==='initialization-loop'){
    for(let i=0;i<80;i++){
      const vm=new SourceRuntime({bookSourceUrl:'https://example.com',bookSourceName:'Public fixture'},{ephemeral:{state:{}}});
      let phase='initialize';
      try{await vm.initialize();phase='eval';equal(await vm.evaluate('1+1'),2);phase='close';await vm.close();}
      catch(e){throw new Error('Iteration '+i+' phase '+phase+': '+String(e));}
    }
    return {scenario,passed:true};
  }
"""+old)
p2.write_text(t,encoding='utf-8',newline='\n')
p2=Path('scripts/check-source-runtime.cjs');t=p2.read_text();t=t.replace("['execution','timeout'","['initialization-loop','execution','timeout'");p2.write_text(t,encoding='utf-8',newline='\n')
