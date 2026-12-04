import {newQuickJSAsyncWASMModuleFromVariant} from 'quickjs-emscripten-core';
import {FILENAME_OUTPUT_LIMIT,type FilenameMetadata} from './filename-rule-model';

export async function runFilenameScript(src:string,script:string):Promise<FilenameMetadata> {
  const {default:variant}=await import('@jitl/quickjs-singlefile-cjs-release-asyncify');
  const module=await newQuickJSAsyncWASMModuleFromVariant(variant),vm=module.newContext();
  const deadline=Date.now()+100;
  vm.runtime.setMemoryLimit(8*1024*1024);vm.runtime.setMaxStackSize(256*1024);
  vm.runtime.setInterruptHandler(()=>Date.now()>deadline);
  try{
    const input=vm.newString(src);vm.setProp(vm.global,'src',input);input.dispose();
    const result=vm.evalCode(script+'\n;JSON.stringify({name:typeof name==="string"?name:"",author:typeof author==="string"?author:""})','filename-rule.js');
    if(result.error){result.error.dispose();throw new Error(Date.now()>deadline?'脚本执行超时':'脚本执行失败');}
    let output:unknown;
    try{output=JSON.parse(vm.getString(result.value));}finally{result.value.dispose();}
    if(!output||typeof output!=='object')throw new Error('脚本输出无效');
    const value=output as FilenameMetadata;
    if(typeof value.name!=='string'||typeof value.author!=='string'||value.name.length>FILENAME_OUTPUT_LIMIT||value.author.length>FILENAME_OUTPUT_LIMIT)throw new Error('书名或作者输出过长或无效');
    if(vm.runtime.hasPendingJob())throw new Error('文件名规则只支持同步脚本');
    return {name:value.name.trim(),author:value.author.trim()};
  }finally{vm.dispose();}
}
