import type {Source} from './model';

export function sourceCheckKeyword(source:Source,fallback:string):string{
  const value=source.ruleSearch?.checkKeyWord;
  return value?.trim()&&!['http','::','++','--'].some(marker=>value.includes(marker))?value:fallback;
}

export function sourceDebugInput(source:Source):string{
  const value=source.ruleSearch?.checkKeyWord;
  return value?.trim()?value:'我的';
}
