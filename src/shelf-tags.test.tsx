import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {openDB} from 'idb';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {DEFAULT_SETTINGS,newBook,type Book,type Settings} from './model';
import {Bookshelf,BookshelfSettings} from './Bookshelf';
import {shelfTags} from './shelf-tags';
import {generateTagColors,tagColorFromText} from './shelf-tag-colors';
import {shelfGroupBooks} from './bookshelf-model';
import {updatedBook} from './book-update';
import {createBackupArchive,readBackupArchive} from './backup-archive';
import * as storage from './storage';
import App from './App';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const book:Book={...newBook('公开书','online',[{title:'甲',wordCount:'章节数据'}],'作者'),id:'public',
  url:'https://shelf.test/book',sourceUrl:'https://shelf.test',groups:['public-group'],intro:'书籍简介',
  userTags:' Favorites , 共用\r\nFavorites， \n',category:' 共用,科幻, 科幻\n',wordCount:' 120,000 字 ',note:'阅读备注'};
const prefs:Settings={...DEFAULT_SETTINGS,shelfShowTags:true,welcomeShowTime:0,showShelfStatus:true};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(async()=>{
  const db=await openDB('legado-reader');for(const name of Array.from(db.objectStoreNames))await db.clear(name);db.close();
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();});
const node=<T extends HTMLElement=HTMLElement,>(selector:string)=>host.querySelector<T>(selector)!;
const click=async(selector:string)=>act(async()=>node(selector).click());
const shown=()=>Array.from(host.querySelectorAll('.shelf-tags>span'),n=>n.textContent);
const shelf=async(settings:Settings,books=[book])=>act(async()=>root.render(<Bookshelf books={books} prefs={settings} open={vi.fn()} detail={vi.fn()} reorder={vi.fn()}/>));

it('keeps stable unique labels for all eight combinations, including shared tags',()=>{
  const expected=[[],['Favorites','共用'],['共用','科幻'],['Favorites','共用','科幻']];
  for(let mask=0;mask<8;mask++){
    const options={shelfShowCustomTags:!!(mask&1),shelfShowSourceTags:!!(mask&2),shelfShowWordCount:!!(mask&4)};
    expect(shelfTags(book,options)).toEqual([...expected[mask&3],...(mask&4?['120,000 字']:[])]);
  }
  expect(shelfTags({...book,wordCount:'科幻'})).toEqual(expected[3]);
  expect(shelfTags({userTags:' \r\n , ',category:'  ',wordCount:'\t'})).toEqual([]);
  expect(shelfTags({userTags:{},category:42,wordCount:[]} as any)).toEqual([]);
});

it('matches hidden tags in the requested group without indexing notes or individual chapter counts',()=>{
  const other={...book,id:'other',groups:[]};
  for(const settings of [DEFAULT_SETTINGS,{...prefs,shelfShowCustomTags:false,shelfShowSourceTags:false,shelfShowWordCount:false}]){
    for(const query of ['公开书','作者','fAVor','科幻','120,000']){
      expect(shelfGroupBooks([book,other],'public-group',[],settings,query)).toEqual([book]);
    }
    for(const query of ['备注','章节数据'])expect(shelfGroupBooks([book],'全部',[],settings,query)).toEqual([]);
  }
});

it('uses only ordinary list cards, keeps descriptions, and never renders markup or blank rows',async()=>{
  for(const settings of [DEFAULT_SETTINGS,{...prefs,layout:'compact' as const},{...prefs,layout:'grid' as const}]){
    await shelf(settings);expect(node('.shelf-tags')).toBeNull();expect(node('.book-open').hasAttribute('aria-describedby')).toBe(false);
  }
  const empty={...book,id:'empty',userTags:undefined,category:undefined,wordCount:undefined};
  await shelf({...prefs,shelfShowIntro:true,shelfShowBookType:true,shelfShowLatestChapter:false,shelfProgress:2},[{...book,userTags:'<img src=x>'},empty]);
  expect(shown()).toEqual(['<img src=x>','共用','科幻','120,000 字']);expect(node('.shelf-tags img')).toBeNull();
  expect(host.querySelectorAll('.shelf-tags')).toHaveLength(1);
  expect(node('.book-open').getAttribute('aria-describedby')).toBe(node('.shelf-tags').id+' '+node('.shelf-intro').id);
  expect(node('.shelf-tags').nextElementSibling).toBe(node('.shelf-intro'));
  expect(node('.shelf-latest')).toBeNull();expect(node('.shelf-book-type').textContent).toBe('在线');expect(node('.shelf-progress')).toBeTruthy();
});
it('renders temporary tag choices and commits the three independent switches only on confirmation',async()=>{
  const close=vi.fn(),save=vi.fn();
  await act(async()=>root.render(<BookshelfSettings prefs={prefs} save={save} close={close}/>));
  const master=node<HTMLInputElement>('[aria-label="显示标签"]');expect(master.checked).toBe(true);
  expect(node('#shelf-tag-summary').textContent).toBe('用户标签 · 书源分类 · 字数');
  await click('[aria-label="标签显示内容"]');
  await click('.shelf-tag-picker [aria-label="书源分类"]');
  await act(async()=>{expect(window.dispatchEvent(new Event('legado-back',{cancelable:true}))).toBe(false);});
  expect(node('[aria-label="书架布局"]')).toBeTruthy();expect(node('.shelf-tag-picker')).toBeNull();
  expect(document.activeElement).toBe(node('[aria-label="标签显示内容"]'));
  await click('[aria-label="标签显示内容"]');
  const user=node<HTMLInputElement>('.shelf-tag-picker [aria-label="用户标签"]');
  await act(async()=>user.click());
  expect(save).not.toHaveBeenCalled();
  await click('.shelf-tag-picker footer button:first-of-type');expect(save).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();expect(node('[aria-label="书架布局"]')).toBeTruthy();
  await click('[aria-label="标签显示内容"]');
  await act(async()=>node('.shelf-tag-picker [aria-label="书源分类"]').click());
  await click('.shelf-tag-picker footer button:last-child');
  expect(save).toHaveBeenCalledOnce();expect(save.mock.calls[0][0]).toMatchObject({...prefs,shelfShowCustomTags:true,shelfShowSourceTags:false,shelfShowWordCount:true});
  expect(document.activeElement).toBe(node('[aria-label="标签显示内容"]'));
});

it('generates eight ordered colors from the theme and derives a lighter backing for a manual color',()=>{
  const red=generateTagColors('#ff0000');
  expect(red.map(pair=>pair.text)).toEqual(['#c91d1d','#c99e1d','#73c91d','#1dc948','#1dc9c9','#1d48c9','#731dc9','#c91d9e']);
  expect(red[4].background).toBe('#ddeeee');
  expect(generateTagColors('#ff00ff')[0]).toEqual({text:'#c91dc9',background:'#eeddee'});
  expect(generateTagColors('#888888')).toEqual(red);
  expect(tagColorFromText('#123456')).toEqual({text:'#123456',background:'#dfe6ec'});
  expect(tagColorFromText('#888888').background).toBe('#e6e6e6');
  expect(tagColorFromText('#FF0000').background).toBe('#eedddd');
});

it('cycles visible tags per book after filtering duplicates, and falls back when disabled or empty',async()=>{
  const pairs=[tagColorFromText('#ff0000'),tagColorFromText('#0000ff')];
  const configured={...prefs,shelfCustomTagColors:true,shelfTagColors:pairs};
  const colors=()=>Array.from(host.querySelectorAll<HTMLElement>('.shelf-tags>span'),n=>n.style.color);
  const red='rgb(255, 0, 0)',blue='rgb(0, 0, 255)';
  await shelf({...configured,shelfShowWordCount:false},[book,{...book,id:'second',userTags:'',category:'同名'}]);
  expect(shown()).toEqual(['Favorites','共用','科幻','同名']);
  expect(colors()).toEqual([red,blue,red,red]);
  await shelf({...configured,shelfShowCustomTags:false});
  expect(shown()).toEqual(['共用','科幻','120,000 字']);
  expect(colors()).toEqual([red,blue,red]);
  expect(node('.shelf-tags>span').style.backgroundColor).toBe('rgb(238, 221, 221)');
  for(const options of [{shelfCustomTagColors:false},{shelfTagColors:[]}]){
    await shelf({...configured,...options});
    expect(colors()).toEqual(['','','','']);
    expect(node('.shelf-tags>span').style.backgroundColor).toBe('');
  }
  for(const layout of ['grid','compact'] as const){
    await shelf({...configured,layout});
    expect(shown()).toEqual([]);
  }
});

it('restores the ordered palette with layout settings, while a skipped layout keeps local colors',async()=>{
  const palette=[tagColorFromText('#123456'),tagColorFromText('#224466'),tagColorFromText('#123456')];
  const saved={...prefs,shelfCustomTagColors:true,shelfTagColors:palette};
  const local={...prefs,shelfCustomTagColors:false,shelfTagColors:[tagColorFromText('#555555')]};
  await storage.put('settings','reader',saved);await storage.put('books',book.id,book);
  const archive=await readBackupArchive(await createBackupArchive());
  await storage.put('settings','reader',local);
  await storage.restoreData(archive,['layout']);
  expect(await storage.settings()).toEqual(local);
  await storage.restoreData(archive,['reader','theme']);
  expect(await storage.settings()).toEqual(saved);
  expect(await storage.get('books',book.id)).toEqual(book);
  await storage.restoreData({...archive,settings:{shelfShowTags:true}});
  expect(await storage.settings()).toMatchObject({shelfShowTags:true,shelfCustomTagColors:false,shelfTagColors:[]});
});

it('rejects malformed palettes before restoring any book or setting',async()=>{
  await storage.put('settings','reader',prefs);await storage.put('books',book.id,book);
  const data=await storage.backupData(),pair=tagColorFromText('#ff0000');
  for(const shelfTagColors of [null,'#000000',{},[null],[{}],[pair,{...pair,text:'#fff'}],[{...pair,background:'url(x)'}],[{...pair,text:['#112233']}]]){
    await expect(storage.restoreData({...data,books:[{...book,userTags:'改后'}],settings:{shelfTagColors}})).rejects.toThrow('书架标签颜色损坏');
  }
  expect(await storage.settings()).toEqual(prefs);
  expect(await storage.get('books',book.id)).toEqual(book);
});

it('restores the book tags and optionally restores all four layout preferences from the app ZIP',async()=>{
  const saved={shelfShowTags:true,shelfShowCustomTags:false,shelfShowSourceTags:true,shelfShowWordCount:false};
  const local={shelfShowTags:false,shelfShowCustomTags:true,shelfShowSourceTags:false,shelfShowWordCount:true};
  await storage.put('settings','reader',{...prefs,...saved});await storage.put('books',book.id,book);
  const archive=await readBackupArchive(await createBackupArchive());
  await storage.put('settings','reader',{...prefs,...local});await storage.put('books',book.id,{...book,userTags:'改后'});
  await storage.restore(JSON.stringify(archive),['layout']);
  expect(await storage.settings()).toMatchObject(local);
  expect(await storage.get('books',book.id)).toMatchObject({userTags:book.userTags,note:book.note});
  await storage.restore(JSON.stringify(archive));
  expect(await storage.settings()).toMatchObject(saved);
  expect(await storage.get('books',book.id)).toEqual(book);
});

it('rejects malformed tag settings and user tags before changing stored data',async()=>{
  await storage.put('books',book.id,book);
  const snapshot=await storage.backupData();
  for(const key of ['shelfShowTags','shelfShowCustomTags','shelfShowSourceTags','shelfShowWordCount','shelfCustomTagColors']){
    await expect(storage.restore(JSON.stringify({...snapshot,books:[],settings:{[key]:1}}))).rejects.toThrow('书架标签设置损坏');
  }
  await expect(storage.restore(JSON.stringify({...snapshot,books:[{...book,userTags:['a']}]}))).rejects.toThrow('用户标签损坏');
  expect(await storage.get('books',book.id)).toEqual(book);
});

it('keeps the newest custom tags through a catalog race and updates only source metadata on switching',async()=>{
  const latest={...book,userTags:'new edit'};
  await storage.put('books',book.id,latest);
  const fresh={...book,userTags:'incoming',category:'new',wordCount:'new count'};
  expect(await storage.saveShelfCatalog(book,fresh)).toBe(true);
  const saved=(await storage.get<Book>('books',book.id))!;
  expect(saved).toMatchObject({userTags:'new edit',category:'new',wordCount:'new count',note:book.note});
  const missing={...fresh,category:undefined,wordCount:undefined};
  expect(shelfTags(updatedBook(saved,missing))).toEqual(['new edit','new','new count']);
  expect(shelfTags(updatedBook(saved,{...missing,sourceUrl:'https://new.test'}))).toEqual(['new edit']);
});

it('filters the real group list by hidden tags without matching unrelated books or notes',async()=>{
  await storage.put('settings','reader',{...prefs,shelfShowTags:false,shelfGroupStyle:'folder'});
  await storage.put('settings','bookGroups',[{id:'public-group',name:'公开分组',show:true,enableRefresh:true,order:0}]);
  await storage.put('books',book.id,book);
  await storage.put('books','other',{...book,id:'other',name:'另一本书',category:'都市',note:'科幻'});
  await act(async()=>root.render(<App/>));
  await vi.waitFor(async()=>{await act(async()=>{await storage.settings();});expect(node('[aria-label="筛选书架"]')).toBeTruthy();});
  await click('[data-shelf-group="public-group"]');
  expect(host.querySelectorAll('.bookshelf .book')).toHaveLength(2);
  const search=node<HTMLInputElement>('[aria-label="筛选书架"]');
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(search,'科幻');search.dispatchEvent(new Event('input',{bubbles:true}));});
  expect(host.querySelectorAll('.bookshelf .book')).toHaveLength(1);
  expect(node('[data-book-id="public"]')).toBeTruthy();expect(node('.shelf-tags')).toBeNull();
});
