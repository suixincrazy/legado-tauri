import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {BookSearch} from '../src/BookSearch';
import {newBook,type Book,type ReadingRecord,type Source} from '../src/model';
import {defaultSearchOptions} from '../src/search-model';
import {all,backupData,clearReadingRecords,editBookReadingRecords,put,remove,removeBooks,restoreData} from '../src/storage';
import fixture from './fixtures/search-indicators.json';

export async function checkSearchIndicators(){
 const original=await backupData(),fetchBefore=window.fetch;
 const host=document.createElement('div'),toolbar=document.createElement('div');toolbar.id='public-indicator-toolbar';document.body.append(host,toolbar);const root=createRoot(host);
 const sources:Source[]=Object.keys(fixture.results).map(name=>({bookSourceUrl:'https://example.com/'+name,bookSourceName:name,searchUrl:'https://example.com/public/'+name,ruleSearch:{bookList:'$[*]',name:'$.name',author:'$.author',bookUrl:'$.url'}}));
 const books:Book[]=fixture.books.map(book=>({...newBook(book.name,'online',[],book.author),...book,url:book.url?'https://example.com'+book.url:undefined}));
 const records:ReadingRecord[]=fixture.records.map(record=>({started:1,seconds:10,chapter:'',...record}));
 const ordered=(value:any):any=>Array.isArray(value)?value.map(ordered):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,ordered(value[k])])):value;
 const same=(actual:unknown,expected:unknown)=>{if(JSON.stringify(ordered(actual))!==JSON.stringify(ordered(expected)))throw Error('Public indicator mismatch '+JSON.stringify({actual,expected}));};
 const ready=async(check:()=>boolean)=>{const end=Date.now()+6000;while(!check()){if(Date.now()>end)throw Error('Public indicator check did not settle: '+host.textContent);await new Promise(resolve=>setTimeout(resolve,10));}};
 const click=(label:string)=>{const button=[...host.querySelectorAll<HTMLButtonElement>('button'),...toolbar.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent===label);if(!button)throw Error('Missing indicator control '+label);flushSync(()=>button.click());};
 const statuses=()=>Object.fromEntries([...host.querySelectorAll('.original-search-result')].map(row=>[row.querySelector('h3>span')?.textContent,row.querySelector('[role="img"]')?.getAttribute('aria-label')||null]));
 const render=async()=>{const books=await all<Book>('books'),records=await all<ReadingRecord>('records');flushSync(()=>root.render(<BookSearch sources={sources} books={books} records={records} prefill="Public" toolbarId={toolbar.id} manage={()=>{}} choose={()=>{}} open={()=>{}} notify={()=>{}}/>));await ready(()=>!!toolbar.querySelector('form'));};
 const expected={'Shelf Public':'已在书架','Alias Public':'已在书架','Blank Public':'已在书架','Read Public':'有阅读记录','Old Public':'有阅读记录','Edited Public':'有阅读记录','Different Public':null,'Unseen Public':null};
 window.fetch=async input=>{const name=new URL(String(input)).pathname.split('/').at(-1)!;return new Response(JSON.stringify(fixture.results[name as keyof typeof fixture.results].map(row=>({...row,url:'https://example.com/'+name+'/'+row.id}))),{status:200});};
 try{
  for(const book of books)await put('books',book.id,book);for(const record of records)await put('records',record.id,record);
  await put('settings','searchOptions',defaultSearchOptions);await render();click('开始搜索');await ready(()=>Object.keys(statuses()).length===8&&!host.querySelector('[aria-label="停止搜索"]'));same(statuses(),expected);
  const saved=await backupData();await removeBooks(['shelf']);await render();same(statuses()['Shelf Public'],'有阅读记录');
  await editBookReadingRecords(JSON.stringify(['Read Public','Writer']),{name:'Unseen Public',author:'Writer'});await render();same(statuses()['Read Public'],null);same(statuses()['Unseen Public'],'有阅读记录');
  await clearReadingRecords();await render();same(Object.values(statuses()).filter(value=>value==='有阅读记录'),[]);same(statuses()['Alias Public'],'已在书架');
  await restoreData(saved);await render();same(statuses(),expected);const restored=await backupData();restored.created=saved.created;same(restored,saved);
  click('搜索菜单');const toggle=[...host.querySelectorAll('label')].find(n=>n.textContent==='标记已读书籍')!.querySelector('input')!;flushSync(()=>toggle.click());click('关闭搜索菜单');same(Object.values(statuses()).filter(value=>value==='有阅读记录'),[]);same(Object.values(statuses()).filter(value=>value==='已在书架').length,3);
  await ready(()=>!host.querySelector('[aria-label="有阅读记录"]'));flushSync(()=>root.render(<span/>));await render();click('开始搜索');await ready(()=>Object.keys(statuses()).length===8&&!host.querySelector('[aria-label="停止搜索"]'));same(Object.values(statuses()).filter(value=>value==='有阅读记录'),[]);
  const changed=await backupData();same(changed.managerPreferences.searchOptions,{...defaultSearchOptions,markRead:false});changed.created=saved.created;changed.managerPreferences.searchOptions=saved.managerPreferences.searchOptions;same(changed,saved);
  return {scenario:'search-indicators',passed:true};
 }finally{
  flushSync(()=>root.unmount());host.remove();toolbar.remove();window.fetch=fetchBefore;
  for(const book of books)await remove('books',book.id);for(const record of records)await remove('records',record.id);
  for(const source of sources)await remove('sourceState',source.bookSourceUrl);for(const key of ['searchOptions','searchHistory'])if(original.managerPreferences[key]===undefined)await remove('settings',key);
  await restoreData(original);
 }
}
