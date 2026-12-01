import {runFilenameScript} from './filename-rule-runtime';
self.onmessage=async(event:MessageEvent<{src:string;script:string}>)=>{
  try{self.postMessage({value:await runFilenameScript(event.data.src,event.data.script)});}
  catch(error){self.postMessage({error:error instanceof Error?error.message:'脚本执行失败'});}
};
