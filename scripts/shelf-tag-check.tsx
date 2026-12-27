import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {Bookshelf,BookshelfSettings} from '../src/Bookshelf';
import {shelfGroupBooks} from '../src/bookshelf-model';
import {DEFAULT_SETTINGS,newBook,type Settings} from '../src/model';
import baseCss from '../src/styles.css?raw';
import classicCss from '../src/legado.css?raw';

export async function checkShelfTagContent(){
  const host=document.createElement('div'),style=document.createElement('style');
  style.textContent=baseCss+'\n'+classicCss;document.head.append(style);document.body.append(host);
  const root=createRoot(host),book={...newBook('公开书','txt',[{title:'正文',content:'公开样本'}]),
    userTags:'收藏,推理',category:'推理\n悬疑',wordCount:'12万字',note:'个人备注'};
  let prefs:Settings={...DEFAULT_SETTINGS},closed=false,actions=0;
  const render=()=>root.render(<>
    <Bookshelf books={[book]} prefs={prefs} open={()=>actions++} detail={()=>actions++} reorder={()=>actions++}/>
    <BookshelfSettings prefs={prefs} close={()=>{closed=true;}} save={next=>{prefs=next;render();}}/>
  </>);
  const ensure=(ok:boolean,reason:string)=>{if(!ok)throw Error('Shelf tags: '+reason);};
  const node=(selector:string)=>host.querySelector<HTMLElement>(selector)!;
  const click=(selector:string)=>flushSync(()=>node(selector).click());
  const labels=()=>Array.from(host.querySelectorAll('.shelf-tags>span'),node=>node.textContent).join('|');
  const open='.shelf-tag-content',picker='.shelf-tag-picker ',confirm=picker+'footer button:last-child';
  try{
    flushSync(render);
    ensure(!labels()&&!node(open),'default');
    click('[aria-label="显示标签"]');
    ensure(labels()==='收藏|推理|悬疑|12万字','display order');
    click(open);
    for(const field of host.querySelectorAll<HTMLElement>('.shelf-tag-picker label,.shelf-tag-picker footer button'))
      ensure(field.offsetWidth>=44&&field.offsetHeight>=44,'touch target');
    click(picker+'[aria-label="用户标签"]');
    flushSync(()=>window.dispatchEvent(new Event('legado-back',{cancelable:true})));
    ensure(!closed&&!node('.shelf-tag-picker')&&labels().startsWith('收藏|')&&document.activeElement===node(open),'back');
    click(open);click(picker+'[aria-label="用户标签"]');click(confirm);
    ensure(labels()==='推理|悬疑|12万字'&&node('#shelf-tag-summary').textContent==='书源分类 · 字数','overlap');
    const target=node('.shelf-tags');
    for(const [type,clientX] of [['pointerdown',120],['pointermove',45],['pointerup',45]] as const)
      target.dispatchEvent(new PointerEvent(type,{clientX,pointerId:1,isPrimary:true,bubbles:true}));
    target.dispatchEvent(new MouseEvent('click',{detail:1,bubbles:true}));
    ensure(!actions,'scroll activation');
    click(open);click(picker+'[aria-label="书源分类"]');click(picker+'[aria-label="字数"]');click(confirm);
    ensure(!node('.shelf-tags')&&node('#shelf-tag-summary').textContent==='未选择显示内容','blank selection');
    for(const term of ['收藏','悬疑','12万字','个人备注'])
      ensure(shelfGroupBooks([book],'全部',[],prefs,term).length===(term==='个人备注'?0:1),'hidden search');
    return {scenario:'shelf-tag-content',passed:true};
  }finally{flushSync(()=>root.unmount());host.remove();style.remove();}
}
