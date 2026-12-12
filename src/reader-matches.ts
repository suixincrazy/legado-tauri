export type ReaderSearchScope='all'|'down'|'up';
export type SearchRange={start:number;end:number};
export type ChapterScan={text:string;offset:number;query:string;scope:ReaderSearchScope;position?:number;limit:number};

export function scanChapter({text,offset,query,scope,position,limit}:ChapterScan,regex=false):SearchRange[] {
  // Keep one extra match so the caller can distinguish exact and truncated counts.
  const ranges:SearchRange[]=[],capacity=limit+1;
  let count=0;
  const collect=(start:number,end:number)=>{
    if(position!==undefined){
      if(scope==='up'&&start>position)return false;
      if(scope==='down'&&start<position)return true;
    }
    ranges[count++%capacity]={start,end};
    return scope==='up'||count<capacity;
  };
  if(!query.trim())return [];
  if(regex){
    // matchAll advances by a Unicode code point after empty matches.
    for(const match of text.slice(offset).matchAll(new RegExp(query,'gu'))){
      if(!match[0])continue;
      const start=offset+match.index!;
      if(!collect(start,start+match[0].length))break;
    }
  }else{
    let cursor=offset;
    while(cursor<=text.length-query.length){
      const start=text.indexOf(query,cursor);if(start<0)break;
      cursor=start+query.length;
      if(!collect(start,cursor))break;
    }
  }
  return scope==='up'?Array.from({length:ranges.length},(_,i)=>ranges[(count-1-i)%capacity]):ranges;
}
