import {createRef} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {ExplorePage} from '../src/ExplorePage';
import {FastScroller} from '../src/FastScroller';
import {MainNavigationSettings} from '../src/MainNavigation';
import {DEFAULT_SETTINGS} from '../src/model';
import {clearExploreCache} from '../src/source-explore-cache';
import base from '../src/styles.css?raw';
import classic from '../src/legado.css?raw';
import scrollCss from '../src/fast-scroller.css?raw';

export async function checkDiscoveryFastScroll(){
  const host=document.createElement('div'),style=document.createElement('style');
  style.textContent=base+classic+scrollCss;
  document.head.append(style);document.body.append(host);
  const root=createRoot(host),main=createRef<HTMLElement>();
  const categories=JSON.stringify(Array.from({length:16},(_,i)=>({
    title:'分类 '+i,url:'/example/'+i,style:{layout_flexBasisPercent:1}
  })));
  const sources=Array.from({length:24},(_,i)=>({bookSourceUrl:'https://discovery.test/'+i,
    bookSourceName:'样例 '+i,bookSourceGroup:i===23?'独立':'其他',exploreUrl:categories}));
  let prefs={...DEFAULT_SETTINGS,shelfFastScroller:true},query='',group='';
  const idle=()=>{};
  const render=()=>root.render(<>
    <div className="fast-scroll-frame" style={{height:280}}>
      <main ref={main} className="main-content" id="main-content">
        <ExplorePage sources={sources} query={query} group={group} browse={idle} search={idle}
          login={idle} edit={idle} notify={idle} save={async()=>{}}/>
      </main>
      {prefs.showDiscoveryFastScroller&&<FastScroller container={main} page="发现"/>}
    </div>
    <MainNavigationSettings prefs={prefs} save={next=>{prefs=next;render();}}/>
  </>);
  const rail=()=>host.querySelector<HTMLElement>('[role=scrollbar]');
  const percent=()=>rail()?.getAttribute('aria-valuenow');
  const key=(key:string)=>rail()!.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  const wait=async(test:()=>boolean,step:string)=>{
    for(let i=0;i<160;i++){if(test())return;await new Promise(resolve=>setTimeout(resolve,25));}
    const node=main.current!;
    throw Error('Discovery scroll: '+step+', offset='+node.scrollTop+', content='+node.scrollHeight+
      ', height='+node.clientHeight+', percent='+percent());
  };
  try{
    flushSync(render);
    const node=main.current!;
    const toggle=Array.from(host.querySelectorAll('label')).find(n=>n.textContent==='发现页显示快速滚动条')!;
    const field=toggle.querySelector('input')!;
    if(field.checked||rail()||toggle.offsetHeight<44||node.scrollHeight<=node.clientHeight)throw Error('Discovery default');
    flushSync(()=>field.click());
    await wait(()=>rail()?.getAttribute('aria-label')==='发现快速滚动条'&&rail()!.offsetWidth>=44,'enable');
    key('End');await wait(()=>percent()==='100'&&node.scrollTop>0,'end');
    group='独立';flushSync(render);
    await wait(()=>!rail()&&node.scrollTop===0&&node.querySelectorAll('.explore-heading').length===1,'one source');
    const heading=node.querySelector<HTMLButtonElement>('.explore-heading')!;
    flushSync(()=>heading.click());
    await wait(()=>node.querySelectorAll('.explore-kinds button').length===16&&percent()==='0','expanded categories');
    key('End');await wait(()=>percent()==='100'&&node.scrollTop+node.clientHeight>=node.scrollHeight-1,'category end');
    key('Home');await wait(()=>percent()==='0'&&node.scrollTop===0,'category start');
    flushSync(()=>heading.click());
    await wait(()=>!rail()&&!node.querySelector('.explore-categories'),'collapse');
    group='';query='无匹配';flushSync(render);
    await wait(()=>!rail()&&!!node.querySelector('.legado-empty'),'empty');
    query='';flushSync(render);
    await wait(()=>percent()==='0'&&node.querySelectorAll('.explore-heading').length===24,'restored');
    flushSync(()=>field.click());
    if(rail()||!prefs.shelfFastScroller||prefs.showDiscoveryFastScroller)throw Error('Discovery independent switch');
    return {scenario:'discovery-fast-scroll',passed:true};
  }finally{
    flushSync(()=>root.unmount());host.remove();style.remove();
    await clearExploreCache([sources[23].bookSourceUrl]);
  }
}
