import { scanTxtHeadings } from './txt-rules-engine';
self.onmessage=event=>{
  const {text,pattern,volumeRule}=event.data;
  try{self.postMessage({headings:scanTxtHeadings(text,pattern,volumeRule)});}
  catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)});}
};
