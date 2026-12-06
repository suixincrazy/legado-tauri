import type {Source} from './model';
import type {SourceCheckResult} from './source-check-model';

export function applySourceCheckResult(source:Source,result:SourceCheckResult):Source {
  const next={...source,respondTime:result.respondTime,checkResult:result.checkResult};
  if(!result.annotations||!next.checkResult)return next;
  const previous=source.checkResult?.annotations;
  let group=source.bookSourceGroup||'',groupRemoved=false;
  if(Array.isArray(previous?.groups)&&previous.groups.every(value=>typeof value==='string')&&previous.groups.length){
    const suffix=previous.groups.join(',');
    if(group===suffix){group='';groupRemoved=true;}
    else if(group.endsWith(','+suffix)){group=group.slice(0,-suffix.length-1);groupRemoved=true;}
  }
  const absentGroup=source.bookSourceGroup===undefined||(groupRemoved&&previous?.absentGroup===true&&!group);
  const existing=new Set(group.split(/[,，;；\n]/).map(value=>value.trim()).filter(Boolean));
  const groups=[...new Set(result.annotations.groups)].filter(value=>!existing.has(value));
  if(groups.length)group+=(group?',':'')+groups.join(',');
  if(group!==(source.bookSourceGroup||''))next.bookSourceGroup=group;
  if(!group&&absentGroup)delete next.bookSourceGroup;
  let comment=source.bookSourceComment||'',owned=typeof previous?.comment==='string'?previous.comment:undefined,absentComment=previous?.absentComment===true;
  if(result.annotations.writeComment){
    let commentRemoved=false;
    if(owned){
      if(comment===owned){comment='';commentRemoved=true;}
      else if(comment.startsWith(owned+'\n\n')){comment=comment.slice(owned.length+2);commentRemoved=true;}
    }
    absentComment=source.bookSourceComment===undefined||(commentRemoved&&absentComment&&!comment);
    owned=next.checkResult.status==='error'?'// Error: '+next.checkResult.message.replace(/[\r\n]+/g,' '):undefined;
    if(owned)comment=owned+(comment?'\n\n'+comment:'');
    if(comment!==(source.bookSourceComment||''))next.bookSourceComment=comment;
    if(!comment&&absentComment)delete next.bookSourceComment;
  }
  next.checkResult={...next.checkResult,...(groups.length||owned?{annotations:{groups,...(groups.length&&absentGroup?{absentGroup:true}:{}),...(owned?{comment:owned,...(absentComment?{absentComment:true}:{})}:{})}}:{})};
  return next;
}
