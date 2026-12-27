import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {LibraryManager} from '../src/LibraryManager';
import {BookDetails} from '../src/BookDetails';
import {DEFAULT_SETTINGS,displayBookCover,newBook,type Book,type BookGroup} from '../src/model';
import {Cover,Modal} from '../src/ui';
import {refreshLibraryCatalogs} from '../src/library-catalog-update';
import {updateNetworkCovers} from '../src/book-cover-persistence';
import {all,remove,saveBook,saveSources} from '../src/storage';
import baseCss from '../src/styles.css?raw';
import classicCss from '../src/legado.css?raw';
import groupCss from '../src/group-cover.css?raw';

const unexpectedGroupEdit=async()=>{throw Error('Unexpected group edit');};

export async function checkLibraryCatalogUpdate(){
  const host=document.createElement('div'),style=document.createElement('style');
  style.textContent=baseCss+'\n'+classicCss;
  document.head.append(style);document.body.append(host);
  const root=createRoot(host);
  const url='https://catalog.test';
  const source={bookSourceUrl:url,bookSourceName:'公开目录',mainJs:`
    function getBookInfo(){return {name:'源书名',author:'源作者',intro:'新简介',tocUrl:'/catalog'}}
    function getChapters(){return [{title:'乙章',url:'/b'},{title:'甲章修订',url:'/a'},{title:'丙章',url:'/c'}]}
    function getContent(){throw Error('Unexpected pre-download')}`};
  const group={id:'fixture-group',name:'公开分组',show:true,enableRefresh:true,onlyUpdateRead:true,order:0};
  const book:Book={...newBook('同名书','online',[{title:'甲章',url:url+'/a',content:'原文'},{title:'乙章',url:url+'/b'}],'可见甲'),
    groups:[group.id],url:url+'/info',sourceUrl:url,offset:.4,bookmarks:[{title:'书签',chapter:1,offset:.7,created:1}],note:'我的备注'};
  const books=[book,{...book,id:book.id+'2',url:url+'/disabled',author:'可见乙',canUpdate:false},
    {...book,id:book.id+'3',url:url+'/hidden',author:'隐藏丙'},
    {...newBook('同名书','txt',[{title:'本地',content:'正文'}],'可见丁'),groups:[group.id]}];
  const ensure=(ok:boolean,message:string)=>{if(!ok)throw Error('Library catalog '+message);};
  const click=(node:HTMLElement)=>flushSync(()=>node.click());
  const button=(text:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===text)!;
  const unexpected=():never=>{throw Error('Unexpected edit');};
  const text=()=>host.querySelector('.library-batch-dialog')?.textContent||'';
  let updates=0;
  try{
    await saveSources([source]);
    for(const item of books)await saveBook(item);
    flushSync(()=>root.render(<Modal title="书架管理" close={unexpected}>
      <LibraryManager books={books} groups={[group]} initialGroup={group.id} sources={[source]}
        prefs={DEFAULT_SETTINGS} saveGroups={unexpectedGroupEdit} savePrefs={unexpected} detail={unexpected}
        save={unexpected} remove={unexpected} updateCatalogs={(picked,signal,progress)=>{
          updates++;return refreshLibraryCatalogs(picked,[source],signal,progress);
        }}/>
    </Modal>));
    click(button('全选'));
    const search=host.querySelector<HTMLInputElement>('[aria-label="搜索书架"]')!;
    const filter=(query:string)=>flushSync(()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(search,query);
      search.dispatchEvent(new Event('input',{bubbles:true}));
    });
    filter('可见乙');
    const trigger=button('更新详情和目录');
    click(trigger);ensure(text().includes('没有可更新的书籍')&&!button('确认更新'),'ineligible');click(button('完成'));
    filter('可见');
    trigger.focus();click(trigger);
    ensure(text().includes('已选 3 本，将更新其中 1 本'),'count');
    for(const field of [trigger,button('确认更新'),button('取消')])
      ensure(field.offsetHeight>=44&&field.offsetWidth>=44,'touch size');
    click(button('取消'));ensure(!updates&&document.activeElement===trigger,'cancel');
    click(trigger);click(button('确认更新'));
    const end=Date.now()+15000;
    while(!button('完成')&&Date.now()<end)await new Promise(resolve=>setTimeout(resolve,20));
    ensure(text().includes('更新 1 本，跳过 2 本，失败 0 本')&&updates===1,'result: '+text().slice(-160));
    const stored=await all<Book>('books'),saved=stored.find(b=>b.id===book.id)!;
    ensure(saved.name===book.name&&saved.author===book.author&&saved.intro==='新简介'&&saved.tocUrl===url+'/catalog','details');
    ensure(saved.chapter===1&&saved.offset===.4&&saved.bookmarks[0].chapter===0&&saved.note===book.note,'position');
    ensure(saved.chapters.length===3&&saved.chapters[1].content==='原文'&&saved.chapters[2].content===undefined,'cache');
    ensure(books.slice(1).every(item=>!stored.find(b=>b.id===item.id)?.intro),'excluded');
    click(button('完成'));
    ensure(document.activeElement===trigger&&search.value==='可见','return');
    filter('');ensure(host.querySelectorAll('.library-check input:checked').length===4,'selection');
    return {scenario:'library-catalog-update',passed:true};
  }finally{
    flushSync(()=>root.unmount());host.remove();style.remove();
    for(const item of books)await remove('books',item.id);
    await saveSources([],[url]);
  }
}

export async function checkLibrarySourceChange(){
  const host=document.createElement('div'),style=document.createElement('style');
  style.textContent=baseCss+'\n'+classicCss;
  document.head.append(style);document.body.append(host);
  const root=createRoot(host);
  const source={bookSourceName:'公开测试',bookSourceUrl:'https://library-change.test',mainJs:`
    function search(){return [{name:'公开书',author:'甲',bookUrl:'/new'}]}
    function getBookInfo(){return {tocUrl:'/toc'}}
    function getChapters(){return [{title:'乙章',url:'/2'},{title:'甲章',url:'/1'}]}`};
  const book={...newBook('公开书','online',[{title:'甲章',content:'旧缓存'},{title:'乙章'}],'甲'),
    sourceUrl:'https://old.test',url:'https://old.test/book',chapter:1,offset:.4,bookmarks:[{title:'标记',chapter:0,offset:.2,created:1}]};
  const books=[book,newBook('本地','txt',[{title:'一',content:'本地正文'}])];
  const ensure=(ok:boolean,message:string)=>{if(!ok)throw Error('Library source change '+message);};
  const click=(node:HTMLElement)=>flushSync(()=>node.click());
  const button=(name:string)=>Array.from(host.querySelectorAll('button')).find(item=>item.textContent===name)!;
  const unexpected=():never=>{throw Error('Unexpected edit');};
  try{
    await saveSources([source]);await saveBook(book);
    flushSync(()=>root.render(<Modal title="书架管理" close={unexpected}>
      <LibraryManager books={books} groups={[]} sources={[source,{...source,bookSourceUrl:'https://disabled.test',enabled:false}]}
        prefs={DEFAULT_SETTINGS} savePrefs={unexpected} saveGroups={unexpectedGroupEdit} detail={unexpected}
        save={async(next,change)=>{await saveBook(next,change);}} remove={unexpected}/>
    </Modal>));
    click(button('全选'));
    const change=button('批量换源');
    change.focus();click(change);
    const rows=host.querySelectorAll<HTMLButtonElement>('.library-source-row');
    ensure(rows.length===1,'enabled sources');
    for(const field of [change,rows[0],...host.querySelectorAll<HTMLElement>('.library-source-picker input')])
      ensure(field.offsetHeight>=44&&field.offsetWidth>=44,'touch size');
    click(rows[0]);
    const end=Date.now()+15000;
    while(!button('返回书架管理')&&Date.now()<end)await new Promise(resolve=>setTimeout(resolve,20));
    ensure(host.textContent!.includes('成功 1 本，跳过 1 本，失败 0 本'),host.textContent!.slice(-240));
    const saved=(await all<Book>('books')).find(b=>b.id===book.id)!;
    ensure(saved.tocUrl===source.bookSourceUrl+'/toc'&&saved.chapters[0].url===source.bookSourceUrl+'/2','relative URLs');
    ensure(saved.sourceUrl===source.bookSourceUrl&&saved.chapter===0&&saved.offset===.4&&saved.bookmarks[0].chapter===1&&!saved.chapters[1].content,'saved progress');
    click(button('返回书架管理'));
    ensure(host.querySelectorAll('.library-check input:checked').length===2&&document.activeElement===change,'return and selection');
    return {scenario:'library-source-change',passed:true};
  }finally{
    flushSync(()=>root.unmount());host.remove();style.remove();
    await remove('books',book.id);await saveSources([],[source.bookSourceUrl]);
  }
}

export async function checkLibraryCoverPersistence(){
  const host=document.createElement('div'),style=document.createElement('style');
  style.textContent=baseCss+'\n'+classicCss;
  document.head.append(style);document.body.append(host);
  const root=createRoot(host),originalFetch=window.fetch;
  const books=['可见甲','可见乙','隐藏丙'].map((name,order)=>({
    ...newBook(name,'online',[{title:'正文',content:'公开正文'}]),order,offset:.4,cover:'https://covers.example.test/'+order
  }));
  const prefs={...DEFAULT_SETTINGS,shelfSort:'manual' as const,shelfSortDirection:'asc' as const};
  const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMoyV34HwAFXQKCQwXHOAAAAABJRU5ErkJggg==';
  const bytes=Uint8Array.from(atob(png.split(',')[1]),ch=>ch.charCodeAt(0));
  const hits:string[]=[];
  let aborted=false;
  window.fetch=async(url,options)=>{
    hits.push(String(url));
    if(String(url)===books[0].cover)return new Response(bytes,{headers:{'Content-Type':'image/png'}});
    if(String(url)===books[1].cover&&!aborted)return new Promise<Response>((_,reject)=>{
      options?.signal?.addEventListener('abort',()=>{aborted=true;reject(new DOMException('Stopped','AbortError'));},{once:true});
    });
    return new Response(bytes.slice(0,12),{headers:{'Content-Type':'image/png'}});
  };
  const ensure=(ok:boolean,message:string)=>{if(!ok)throw Error('Library cover '+message);};
  const until=async(check:()=>boolean,message:string)=>{
    const end=Date.now()+5000;
    while(!check()&&Date.now()<end)await new Promise(resolve=>setTimeout(resolve,15));
    ensure(check(),message);
  };
  const unexpected=():never=>{throw Error('Unexpected library action');};
  const button=(name:string)=>[...host.querySelectorAll('button')].find(item=>item.textContent===name)!;
  const click=(node:HTMLElement)=>flushSync(()=>node.click());
  const summary=()=>host.querySelector('.library-cover-summary')?.textContent||'';
  try{
    for(const book of books)await saveBook(book);
    flushSync(()=>root.render(<Modal title="书架管理" close={unexpected}>
      <LibraryManager books={books} groups={[]} saveGroups={unexpectedGroupEdit}
        prefs={prefs} savePrefs={unexpected} detail={unexpected} save={unexpected} remove={unexpected}
        updateCovers={(action,selected,signal,progress)=>updateNetworkCovers(action,selected,prefs,signal,progress)}/>
    </Modal>));
    click(button('全选'));
    const search=host.querySelector<HTMLInputElement>('[aria-label="搜索书架"]')!;
    flushSync(()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(search,'可见');
      search.dispatchEvent(new Event('input',{bubbles:true}));
    });
    const save=button('保存网络封面到本地');
    save.focus();click(save);
    await until(()=>hits.length===2&&host.textContent!.includes('2 / 2 · 《可见乙》'),'progress');
    const stop=button('停止');
    for(const field of [save,stop])ensure(field.offsetHeight>=44&&field.offsetWidth>=44,'target size');
    click(stop);
    await until(()=>summary().includes('已停止。保存 1 本'),'stop keeps first cover');
    ensure(aborted&&hits.join()===[books[0].cover,books[1].cover].join(),'filtered stop');
    click(button('完成'));
    ensure(document.activeElement===save&&host.querySelectorAll('.library-check input:checked').length===2,'return');
    click(save);
    await until(()=>summary().includes('保存 1 本，跳过 0 本，失败 1 本'),'partial success');
    ensure(!!host.querySelector('.library-cover-dialog')?.textContent?.includes('可见乙'),'failure summary');
    click(button('完成'));
    const stored=await all<Book>('books'),[first,failed,hidden]=books.map(book=>stored.find(b=>b.id===book.id)!);
    ensure(first.persistedCoverUrl===png&&first.cover===books[0].cover&&first.offset===.4,'preserved book');
    ensure(!failed.persistedCoverUrl&&!hidden.persistedCoverUrl&&hits.length===4,'unmodified others');
    flushSync(()=>root.render(<Cover book={first}/>));
    await until(()=>host.querySelector('img')?.naturalWidth===1,'stored image');
    ensure(host.querySelector('img')?.src===png,'local data');
    return {scenario:'library-cover-persistence',passed:true};
  }finally{
    flushSync(()=>root.unmount());host.remove();style.remove();window.fetch=originalFetch;
    for(const book of books)await remove('books',book.id);
  }
}

export async function checkLibraryCoverRestore(source=false){
  const host=document.createElement('div'),style=document.createElement('style');
  style.textContent=baseCss+'\n'+classicCss;
  document.head.append(style);document.body.append(host);
  const root=createRoot(host),custom='https://covers.example.test/custom.png';
  const local='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMoyV34HwAFXQKCQwXHOAAAAABJRU5ErkJggg==';
  const books:Book[]=['可见甲','可见乙','隐藏丙'].map((name,index)=>{
    const cover='https://covers.example.test/'+index;
    return {...newBook(name,'online',[{title:'正文',content:'公开正文'}]),cover,offset:.4,
      persistedCoverUrl:index===1?undefined:local,legacy:{coverUrl:cover,customCoverUrl:custom}};
  });
  if(source){
    books[1]={...books[1],cover:custom,sourceCoverUrl:'',legacy:undefined};
    books.push({...newBook('可见丁','online',[{title:'正文'}]),cover:'https://covers.example.test/plain'});
  }
  const ensure=(ok:boolean,message:string)=>{if(!ok)throw Error('Library cover restore '+message);};
  const click=(node:HTMLElement)=>flushSync(()=>node.click());
  const button=(name:string)=>[...host.querySelectorAll('button')].find(item=>item.textContent===name)!;
  const unexpected=():never=>{throw Error('Unexpected library action');};
  const read=async()=>{const rows=await all<Book>('books');return books.map(b=>rows.find(item=>item.id===b.id)!);};
  const render=(rows:Book[])=>root.render(<Modal title="书架管理" close={unexpected}>
    <LibraryManager books={rows} groups={[]} saveGroups={unexpectedGroupEdit}
      prefs={DEFAULT_SETTINGS} savePrefs={unexpected} detail={unexpected} save={unexpected} remove={unexpected}
      updateCovers={async(action,selected,signal,progress)=>{
        const result=await updateNetworkCovers(action,selected,DEFAULT_SETTINGS,signal,progress);
        render(await read());return result;
      }}/>
  </Modal>);
  try{
    for(const book of books)await saveBook(book);
    flushSync(()=>render(books));click(button('全选'));
    const search=host.querySelector<HTMLInputElement>('[aria-label="搜索书架"]')!;
    flushSync(()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(search,'可见');
      search.dispatchEvent(new Event('input',{bubbles:true}));
    });
    const restore=button(source?'恢复书源封面':'恢复网络封面');
    restore.focus();click(restore);
    ensure(host.textContent!.includes(source?'所选 3 本书中，有 2 本使用了自定义封面或本地副本':'所选 2 本书中，有 1 本保存了本地副本'),'selection count');
    if(source)ensure(host.textContent!.includes('1 本没有书源原图，将显示默认封面'),'missing source warning');
    for(const field of [restore,button('取消'),button('确认恢复')])ensure(field.offsetWidth>=44&&field.offsetHeight>=44,'touch size');
    click(button('取消'));
    const cancelled=await read();
    ensure(document.activeElement===restore&&cancelled[0].persistedCoverUrl===local&&displayBookCover(cancelled[1])===custom,'cancel');
    click(restore);click(button('确认恢复'));
    const end=Date.now()+5000;
    while(!host.querySelector('.library-cover-summary')&&Date.now()<end)await new Promise(resolve=>setTimeout(resolve,15));
    ensure(host.textContent!.includes(source?'恢复 2 本，跳过 1 本，失败 0 本':'恢复 1 本，跳过 1 本，失败 0 本'),'summary');
    click(button('完成'));
    ensure(search.value==='可见'&&host.querySelectorAll('.library-check input:checked').length===(source?3:2)&&document.activeElement===restore,'return');
    const [first,plain,hidden,untouched]=await read();
    ensure(!first.persistedCoverUrl&&first.offset===.4&&displayBookCover(first)===(source?books[0].cover:custom),'restored cover');
    if(source)ensure(!first.legacy?.customCoverUrl&&!displayBookCover(plain)&&!plain.persistedCoverUrl
      &&displayBookCover(untouched)===books[3].cover&&hidden.legacy?.customCoverUrl===custom,'default and unchanged covers');
    ensure(!plain.persistedCoverUrl&&hidden.persistedCoverUrl===local,'hidden copy');
    click(restore);
    ensure(!!button('完成')&&!button('确认恢复'),'nothing to restore');
    return {scenario:source?'library-source-cover-restore':'library-cover-restore',passed:true};
  }finally{
    flushSync(()=>root.unmount());host.remove();style.remove();
    for(const book of books)await remove('books',book.id);
  }
}

export async function checkLibraryGroupManager(){
  const host=document.createElement('div'),style=document.createElement('style');
  style.textContent=[baseCss,classicCss,groupCss].join('\n');
  document.head.append(style);document.body.append(host);
  const root=createRoot(host);
  const books=['甲','乙'].map(name=>({...newBook(name,'txt',[]),groups:['group-a']}));
  let groups:BookGroup[]=['a','b'].map((key,order)=>({id:'group-'+key,name:'分组'+key,order,show:true,enableRefresh:true}));
  const ensure=(ok:boolean,message:string)=>{if(!ok)throw Error('Library group manager '+message);};
  const click=(node:HTMLElement)=>flushSync(()=>node.click());
  const unexpected=():never=>{throw Error('Unexpected book change');};
  const render=()=>root.render(<Modal title="书架管理" close={unexpected}>
    <LibraryManager books={books} groups={groups} initialGroup="group-a" prefs={DEFAULT_SETTINGS} savePrefs={unexpected}
      saveGroups={async next=>{groups=next;render();}} detail={unexpected} save={unexpected} remove={unexpected}/>
  </Modal>);
  try{
    flushSync(render);
    const manage=host.querySelector<HTMLButtonElement>('.library-filter button')!;
    const filter=host.querySelector<HTMLSelectElement>('[aria-label="分组筛选"]')!;
    const checkbox=host.querySelector<HTMLInputElement>('.library-check input')!;
    click(checkbox);
    const target=host.querySelector<HTMLSelectElement>('[aria-label="书籍分组"]')!;
    flushSync(()=>{target.value='group-b';target.dispatchEvent(new Event('change',{bubbles:true}));});
    manage.focus();click(manage);
    const dialog=host.querySelector<HTMLElement>('[role="dialog"][aria-label="分组管理"]')!;
    const edit=dialog.querySelector<HTMLButtonElement>('[aria-label="编辑分组 分组a"]')!;
    click(edit);
    const name=dialog.querySelector<HTMLInputElement>('[aria-label="分组名称"]')!;
    const submit=dialog.querySelector<HTMLButtonElement>('.group-editor-actions button:last-child')!;
    for(const field of [manage,filter,edit,name,submit])ensure(field.offsetWidth>=44&&field.offsetHeight>=44,'touch size '+field.tagName+' '+field.offsetWidth+'x'+field.offsetHeight);
    flushSync(()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(name,'改名分组');
      name.dispatchEvent(new Event('input',{bubbles:true}));
    });
    click(submit);
    const end=Date.now()+3000;
    while(submit.disabled&&Date.now()<end)await new Promise(resolve=>setTimeout(resolve,10));
    ensure(!submit.disabled&&groups[0].name==='改名分组','rename');
    click(dialog.querySelector<HTMLButtonElement>('[aria-label="关闭"]')!);
    ensure(!host.contains(dialog)&&filter.value==='group-a'&&filter.selectedOptions[0].textContent==='改名分组','return and filter');
    ensure(checkbox.checked&&target.value==='group-b'&&document.activeElement===manage,'selection, target and focus');
    return {scenario:'library-group-manager',passed:true};
  }finally{flushSync(()=>root.unmount());host.remove();style.remove();}
}

export async function checkLibraryInterval(){
  const host=document.createElement('div'),style=document.createElement('style');
  style.textContent=baseCss+'\n'+classicCss;
  document.head.append(style);document.body.append(host);
  const root=createRoot(host);
  const books=['z','b','h','d','a','f'].map(key=>({...newBook('同名','txt',[{title:'正文',content:key}],(key==='h'?'其他':'可见')+key),added:1,offset:0.4}));
  const saved:string[]=[];
  const ensure=(ok:boolean,message:string)=>{if(!ok)throw Error('Library interval '+message);};
  const checkboxes=()=>[...host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
  const checked=()=>checkboxes().map(b=>Number(b.checked)).join('');
  const click=(node:HTMLElement)=>flushSync(()=>node.click());
  const button=(name:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===name)!;
  const filter=(value:string)=>flushSync(()=>{
    const input=host.querySelector<HTMLInputElement>('[aria-label="搜索书架"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  });
  const save=async(book:Book)=>{await saveBook(book);saved.push(book.id);};
  const render=()=>flushSync(()=>root.render(<Modal title="书架管理" close={()=>{}}><LibraryManager books={books} groups={[]} saveGroups={unexpectedGroupEdit} prefs={DEFAULT_SETTINGS} detail={()=>{throw Error('Unexpected details');}} savePrefs={()=>{throw Error('Unexpected preference change');}} save={save} remove={async()=>{throw Error('Unexpected deletion');}}/></Modal>));
  try{
    for(const book of books)await saveBook(book);
    render();
    const fill=button('选中所选区间');
    ensure(fill.disabled,'empty selection');
    click(checkboxes()[2]);filter('可见');
    ensure(checked()==='00000'&&fill.disabled,'hidden selection');
    click(checkboxes()[3]);ensure(fill.disabled,'one endpoint');
    click(checkboxes()[1]);click(fill);
    ensure(checked()==='01110'&&saved.length===0,'visible endpoints');
    const body=host.querySelector<HTMLElement>('.modal-body')!;
    ensure(body.scrollWidth<=body.clientWidth+1&&fill.offsetWidth>=44&&fill.offsetHeight>=44,'layout');
    click(button('删除'));
    ensure(host.querySelector('.center-dialog p')?.textContent?.includes('3 本书')===true,'delete count');
    click(button('取消'));
    click(button('标为已读'));
    const end=Date.now()+5000;
    while(saved.length!==3&&Date.now()<end)await new Promise(resolve=>setTimeout(resolve,10));
    ensure(saved.join() === [books[1],books[3],books[4]].map(b=>b.id).join(),'batch scope');
    filter('');ensure(checked()==='011110','restored checks');
    const stored=await all<Book>('books');
    books.forEach((book,index)=>{
      const row=stored.find(item=>item.id===book.id);
      ensure(row?.offset===book.offset&&row.finished===[1,3,4].includes(index),'stored state '+index);
    });
    return {scenario:'library-interval',passed:true};
  }finally{
    flushSync(()=>root.unmount());host.remove();style.remove();
    for(const book of books)await remove('books',book.id);
  }
}

export async function checkLibraryTitleDetail(){
  const host=document.createElement('div'),style=document.createElement('style');
  style.textContent=baseCss+'\n'+classicCss;
  document.head.append(style);document.body.append(host);
  const root=createRoot(host);
  const books=['甲','乙','丙'].map((author,index)=>({...newBook('同名','txt',[{title:'正文',content:author}],author),added:1,order:index,offset:0.4}));
  const ensure=(ok:boolean,message:string)=>{if(!ok)throw Error('Library title '+message);};
  const unexpected=():never=>{throw Error('Unexpected book change');};
  let prefs=DEFAULT_SETTINGS,selected:Book|undefined;
  const render=()=>root.render(<>
    <Modal title="书架管理" close={unexpected}><LibraryManager books={books} groups={[]} saveGroups={unexpectedGroupEdit} prefs={prefs} save={unexpected} remove={unexpected}
      savePrefs={next=>{prefs=next;render();}} detail={id=>{selected=books.find(book=>book.id===id);render();}}/></Modal>
    {selected&&<BookDetails book={selected} prefs={prefs} records={[]} sources={[]} groups={[]} inShelf close={()=>{selected=undefined;render();}}
      save={unexpected} setRecording={unexpected} open={unexpected} add={unexpected} remove={unexpected} cache={unexpected} login={unexpected} notify={unexpected}/>}
  </>);
  const click=(element:HTMLElement)=>flushSync(()=>element.click());
  const titles=()=>host.querySelectorAll<HTMLElement>('.library-title');
  const checked=()=>[...host.querySelectorAll<HTMLInputElement>('.library-manage-row input')].map(b=>Number(b.checked)).join('');
  try{
    flushSync(render);
    const toggle=host.querySelector<HTMLElement>('.library-title-setting')!;
    for(const field of [toggle,titles()[1],host.querySelector<HTMLElement>('.library-check')!,host.querySelector<HTMLElement>('.library-summary')!]){
      ensure(field.offsetWidth>=44&&field.offsetHeight>=44,'target '+field.className+' '+field.offsetWidth+'x'+field.offsetHeight);
    }
    click(host.querySelector<HTMLElement>('.library-summary')!);
    click(titles()[1]);
    const page=host.querySelector<HTMLElement>('[aria-label="书籍详情"]');
    ensure(page?.querySelector('.detail-metadata p')?.textContent==='乙','same title author');
    ensure(checked()==='100','open keeps selection');
    click(page!.querySelector<HTMLElement>('[aria-label="关闭"]')!);
    ensure(!host.contains(page)&&checked()==='100','return selection');
    click(toggle);click(titles()[1]);
    ensure(toggle.getAttribute('aria-checked')==='false'&&checked()==='110'&&!host.querySelector('.book-detail-page'),'select when disabled');
    click(toggle);click(titles()[2]);
    ensure(host.querySelector('.detail-metadata p')?.textContent==='丙','re-enable author');
    ensure(checked()==='110','re-enable keeps selection');
    return {scenario:'library-title-detail',passed:true};
  }finally{flushSync(()=>root.unmount());host.remove();style.remove();}
}

export async function checkLibraryGroupFilter(){
  const host=document.createElement('div'),style=document.createElement('style');
  style.textContent=baseCss+'\n'+classicCss;
  document.head.append(style);document.body.append(host);
  const root=createRoot(host);
  const groups:BookGroup[]=[
    {id:'group-a',name:'甲组',order:0,show:true,enableRefresh:true},
    {id:'group-b',name:'乙组',order:1,show:true,enableRefresh:true,bookSort:3}
  ];
  const books=['z','b','h','d','a','f'].map((key,index)=>({...newBook('同名','txt',[{title:'正文',content:key}],(key==='h'?'其他':'可见')+key),added:1,order:-index,canUpdate:true,groups:[index%2===0?'group-a':'group-b']}));
  const saved:string[]=[];
  const ensure=(ok:boolean,message:string)=>{if(!ok)throw Error('Library group filter '+message);};
  const click=(node:HTMLElement)=>flushSync(()=>node.click());
  const select=()=>host.querySelector<HTMLSelectElement>('[aria-label="分组筛选"]')!;
  const rows=()=>[...host.querySelectorAll<HTMLElement>('.library-manage-row')];
  const boxes=()=>[...host.querySelectorAll<HTMLInputElement>('.library-manage-row input')];
  const button=(name:string)=>[...host.querySelectorAll('button')].find(b=>b.textContent===name)!;
  const choose=(id:string)=>flushSync(()=>{Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value')!.set!.call(select(),id);select().dispatchEvent(new Event('change',{bubbles:true}));});
  const save=async(book:Book)=>{await saveBook(book);saved.push(book.id);};
  try{
    for(const book of books)await saveBook(book);
    flushSync(()=>root.render(<Modal title="书架管理" close={()=>{}}><LibraryManager books={books} groups={groups} saveGroups={unexpectedGroupEdit} prefs={DEFAULT_SETTINGS} detail={()=>{throw Error('Unexpected details');}} savePrefs={()=>{throw Error('Unexpected preference change');}} initialGroup="group-a" save={save} remove={async()=>{throw Error('Unexpected deletion');}}/></Modal>));
    const field=select();
    ensure(field.value==='group-a','initial group: '+field.value);
    ensure(boxes().length===3,'initial book count: '+boxes().length);
    ensure(field.offsetHeight>=44&&field.offsetWidth>=44,'filter size: '+field.offsetWidth+'x'+field.offsetHeight);
    click(boxes()[0]);choose('group-b');
    ensure(host.textContent.includes('已选 0 / 3 本')&&rows().map(row=>row.querySelector('small')?.textContent?.split(' · ')[0]).join(',')==='可见f,可见d,可见b','group sort and hidden selection');
    click(boxes()[0]);click(boxes()[2]);click(button('选中所选区间'));
    ensure(boxes().every(box=>box.checked)&&saved.length===0,'range remains in group');
    click(button('禁止更新'));
    const end=Date.now()+5000;
    while(saved.length!==3&&Date.now()<end)await new Promise(resolve=>setTimeout(resolve,10));
    ensure(saved.join()===[5,3,1].map(i=>books[i].id).join(),'batch scope and sort order');
    const stored=await all<Book>('books');
    books.forEach((book,index)=>ensure(stored.find(b=>b.id===book.id)?.canUpdate===(index%2===0),'stored update flag '+index));
    choose('group-a');
    ensure(host.textContent.includes('已选 1 / 3 本')&&boxes().map(box=>Number(box.checked)).join('')==='100'&&rows()[0].textContent.includes('可见z'),'restored selection');
    return {scenario:'library-group-filter',passed:true};
  }finally{
    flushSync(()=>root.unmount());host.remove();style.remove();
    for(const book of books)await remove('books',book.id);
  }
}
