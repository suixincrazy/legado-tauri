import {startReadingRecord} from './reading-records';
import type {Book,ReadingRecord} from './model';

export function trackReaderTime(book:Book,chapter:string,enabled:boolean,saveRecord:(record:ReadingRecord)=>void,saveProgress:()=>void){
  enabled=enabled&&book.readingRecordEnabled!==false;
  let session:ReadingRecord|undefined,since:number|null=null,elapsed=0,pageHidden=false,stopped=false;
  function sample(visible:boolean){
    const now=performance.now();
    if(since!==null&&session){
      elapsed+=Math.max(0,Math.min(5000,now-since));
      const seconds=Math.floor(elapsed/1000);
      if(seconds>session.seconds){session.seconds=seconds;saveRecord({...session});}
    }
    since=enabled&&visible?now:null;
    if(since!==null&&!session)session=startReadingRecord(book,chapter);
  }
  function update(){sample(!pageHidden&&!document.hidden);saveProgress();}
  function hide(){pageHidden=true;update();}
  function show(){pageHidden=false;update();}
  sample(!document.hidden);
  const timer=setInterval(update,5000);
  document.addEventListener('visibilitychange',update);
  window.addEventListener('pagehide',hide);
  window.addEventListener('pageshow',show);
  return ()=>{
    if(stopped)return;
    stopped=true;clearInterval(timer);sample(false);
    document.removeEventListener('visibilitychange',update);
    window.removeEventListener('pagehide',hide);
    window.removeEventListener('pageshow',show);
  };
}
