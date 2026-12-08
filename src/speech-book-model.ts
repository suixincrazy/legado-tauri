import type {Book,Chapter} from './model';

const stable=(value:unknown)=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
export const speechBookIdentity=(book:Book)=>stable([book.id,book.kind,book.url,book.sourceUrl,book.tocUrl,book.name,book.author,book.variables,book.useReplaceRule,book.reSegment,book.chapters.map(chapter=>[chapter.url,chapter.title,chapter.isVolume,chapter.variables,chapter.keepSameTitle])]);
export const speechChapterIdentity=(chapter:Chapter)=>stable(chapter);
export const speechSessionIdentity=stable;
