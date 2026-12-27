import type {Book,Settings} from './model';

export const shelfTagOptions=[
  ['shelfShowCustomTags','用户标签'],
  ['shelfShowSourceTags','书源分类'],
  ['shelfShowWordCount','字数']
] as const;
export type ShelfTagSettings=Pick<Settings,typeof shelfTagOptions[number][0]>;

export function shelfTags(book:Pick<Book,'userTags'|'category'|'wordCount'>,settings:ShelfTagSettings={}):string[] {
  const tags=new Set<string>();
  const add=(value:unknown,split=true)=>{
    if(typeof value!=='string')return;
    for(const raw of (split?value.split(/[,，\r\n]+/):[value])){
      const tag=raw.trim();
      if(tag)tags.add(tag);
    }
  };
  if(settings.shelfShowCustomTags!==false)add(book.userTags);
  if(settings.shelfShowSourceTags!==false)add(book.category);
  if(settings.shelfShowWordCount!==false)add(book.wordCount,false);
  return [...tags];
}
