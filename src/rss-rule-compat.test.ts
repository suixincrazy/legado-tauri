import 'fake-indexeddb/auto';
import {expect,it,vi} from 'vitest';
import {createRequire} from 'node:module';
vi.mock('./network',()=>({fetchText:vi.fn(async()=>({url:'https://rss.test/list',body:'{"items":[{"title":"Old WebView","url":"/one"}]}',status:200}))}));
it('extracts JSONPath article fields when the host initially lacks Object.hasOwn',async()=>{
  const descriptor=Object.getOwnPropertyDescriptor(Object,'hasOwn')!;
  const userAgent=navigator.userAgent;vi.stubGlobal('navigator',{userAgent});
  delete (Object as any).hasOwn;
  try{
    createRequire(import.meta.url)('core-js/actual/object/has-own');
    const {loadRssPage}=await import('./rss-rule-list');
    const page=await loadRssPage({id:'compat',name:'Compatibility',url:'https://rss.test/list',legacy:{sourceUrl:'https://rss.test/list',ruleArticles:'$.items[*]',ruleTitle:'title',ruleLink:'url'}});
    expect(page.articles[0]).toMatchObject({title:'Old WebView',url:'https://rss.test/one'});
  }finally{Object.defineProperty(Object,'hasOwn',descriptor);vi.unstubAllGlobals();}
});
