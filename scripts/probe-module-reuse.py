from pathlib import Path
p=Path('src/source-runtime.ts');s=p.read_text()
s=s.replace('export class SourceRuntime {', 'let idleModule: Awaited<ReturnType<typeof newQuickJSAsyncWASMModuleFromVariant>>|undefined;\nexport class SourceRuntime {\n  private module?: Awaited<ReturnType<typeof newQuickJSAsyncWASMModuleFromVariant>>;\n  private initialized=false;')
s=s.replace('    const module = await newQuickJSAsyncWASMModuleFromVariant(variant);', '    const cached=idleModule;idleModule=undefined;\n    const module = this.module = cached??await newQuickJSAsyncWASMModuleFromVariant(variant);')
s=s.replace('    return this;\n  }', '    this.initialized=true;\n    return this;\n  }',1)
s=s.replace('      if (this.vm) this.vm.dispose();', '      if (this.vm) this.vm.dispose();\n      if(this.initialized&&!idleModule)idleModule=this.module;\n      this.module=undefined;')
p.write_text(s,encoding='utf-8',newline='\n')
