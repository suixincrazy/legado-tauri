import {scanChapter,type ChapterScan} from './reader-matches';

self.onmessage=({data}:MessageEvent<ChapterScan>)=>{
  try{self.postMessage({ranges:scanChapter(data,true)});}
  catch(error){self.postMessage({error:error instanceof SyntaxError?'无效的正则表达式':'正则搜索失败，请简化表达式'});}
};
