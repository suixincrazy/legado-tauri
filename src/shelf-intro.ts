import DOMPurify from 'dompurify';
import type {Settings} from './model';

export function shelfIntroLines(prefs:Pick<Settings,'shelfIntroLines'>):number {
  const lines=prefs.shelfIntroLines;
  return typeof lines==='number'&&Number.isInteger(lines)&&lines>=0&&lines<=10?lines:3;
}
export function shelfIntroText(intro:unknown):string {
  if(typeof intro!=='string'||!intro.trim())return '';
  const paragraphs=intro.replace(/<br\s*\/?>|<\/(?:p|div|section|li|blockquote|h[1-6])\s*>/gi,'\n');
  const fragment=DOMPurify.sanitize(paragraphs,{ALLOWED_TAGS:[],ALLOWED_ATTR:[],RETURN_DOM_FRAGMENT:true});
  return (fragment.textContent||'').replace(/\r\n?/g,'\n').replace(/[^\S\n]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
