import 'fake-indexeddb/auto';
import {expect,it} from 'vitest';
import type {Source} from './model';
import {sourceCheckKeyword,sourceDebugInput} from './source-keyword';
import {parseDebugInput} from './source-debug';

const source:Source={bookSourceUrl:'https://example.com',bookSourceName:'Public'};
it.each([undefined,'',' ','\t\n','https://example.com/book','http words','发现::/explore','++/toc','--/chapter','a++b','a--b'])('uses the fallback for an invalid check keyword %j',value=>{
  const configured:Source={...source,ruleSearch:value===undefined?{}:{checkKeyWord:value}};
  expect(sourceCheckKeyword(configured,'Fallback')).toBe('Fallback');
  expect(sourceCheckKeyword(configured,'')).toBe('');
});
it.each(['Public','我的','  公共词  ','HTTP word','Http word'])('keeps the upstream case-sensitive keyword and original spacing %j',value=>{
  expect(sourceCheckKeyword({...source,ruleSearch:{checkKeyWord:value}},'Fallback')).toBe(value);
});
it.each([
  [' ','我的','search','我的'],['  Public  ','  Public  ','search','Public'],
  ['https://example.com/book?a=::','https://example.com/book?a=::','info','https://example.com/book?a=::'],
  ['发现::/explore','发现::/explore','explore','/explore'],['++/toc','++/toc','toc','/toc'],['--/chapter','--/chapter','content','/chapter'],
])('keeps configured debug entry %j', (value,expected,phase,input)=>{
  const configured:Source={...source,ruleSearch:value===undefined?{}:{checkKeyWord:value}};
  expect(sourceDebugInput(configured)).toBe(expected);
  expect(parseDebugInput(sourceDebugInput(configured))).toEqual({phase,value:input});
});
