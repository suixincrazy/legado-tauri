import {useCallback,useLayoutEffect,useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import type {Settings} from './model';
import './main-navigation-transition.css';

export type Panel = 'localZip' | 'filenameRule' | 'localFolder' | 'remoteBooks' | 'rssSources' | 'rssFavorites' | 'sources' | 'search' | 'settings' | 'main' | 'mainPages' | 'stats' | 'about' | 'theme' | 'welcome' | 'layout' | 'backup' | 'bookmarks' | 'replace' | 'groups' | 'library' | 'httpTts' | 'txtRules' | 'dictRules' | null;
type Direction='forward'|'back';
type RouteTransition={view?:ViewTransition;pending:boolean;direction:Direction;commit:()=>void};
const isPopup=(panel:Panel)=>panel==='mainPages'||panel==='layout';
const reducedMotion='(prefers-reduced-motion: reduce)';

export function useMainPanel(prefs:Pick<Settings,'themeMode'|'navigationAnimation'>,ready:boolean){
  const [panel,setPanel]=useState<Panel>(null);
  const shown=useRef<Panel>(null),active=useRef<RouteTransition|null>(null);
  const cancel=useCallback(()=>{
    const route=active.current;
    if(!route)return;
    // skipTransition still runs the update callback. Invalidate it before skipping.
    active.current=null;
    route.view?.skipTransition();
    delete document.documentElement.dataset.navigationTransition;
  },[]);
  const navigate=useCallback((next:Panel,direction?:Direction)=>{
    if(!active.current?.pending&&shown.current===next)return;
    cancel();
    const update=()=>{shown.current=next;setPanel(next);};
    if(shown.current===next)return;
    if(!direction||isPopup(shown.current)||isPopup(next)||!ready||prefs.themeMode==='eink'||document.hidden||
      window.matchMedia?.(reducedMotion).matches||typeof document.startViewTransition!=='function'){
      update();
      return;
    }
    const element=document.documentElement;
    const route:RouteTransition={pending:true,direction,commit:()=>{
      if(!route.pending||active.current!==route)return;
      route.pending=false;
      flushSync(update);
    }};
    active.current=route;
    element.dataset.navigationTransition=prefs.navigationAnimation+'-'+direction;
    try{
      route.view=document.startViewTransition(route.commit);
    }catch{
      cancel();
      update();
      return;
    }
    const clear=()=>{
      if(active.current!==route)return;
      active.current=null;
      delete element.dataset.navigationTransition;
    };
    void route.view.ready.catch(()=>{}); // Native snapshots may be skipped, e.g. when the view is hidden.
    void route.view.finished.then(clear,clear);
  },[cancel,ready,prefs.themeMode,prefs.navigationAnimation]);
  useLayoutEffect(()=>{
    const media=window.matchMedia?.(reducedMotion);
    const finish=()=>{active.current?.commit();cancel();};
    // A captured root is not hit-testable. Let a fresh gesture dismiss its snapshot.
    const onInput=()=>{if(active.current&&!active.current.pending)cancel();};
    // WebKit can unload the document during a pending snapshot. Leave disposal to
    // the browser and settle any surviving navigation when the page becomes visible.
    const onVisibility=()=>{if(!document.hidden)finish();};
    const onMotion=()=>{if(media?.matches)finish();};
    const onBack=(event:Event)=>{
      const route=active.current;
      if(!route?.pending||(event.type==='keydown'&&(event as KeyboardEvent).key!=='Escape'))return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if(route.direction==='back')route.commit();
      cancel();
    };
    document.addEventListener('visibilitychange',onVisibility);
    window.addEventListener('pageshow',finish);
    window.addEventListener('pointerdown',onInput,true);
    window.addEventListener('wheel',onInput,true);
    window.addEventListener('legado-back',onBack,true);
    window.addEventListener('keydown',onBack,true);
    media?.addEventListener('change',onMotion);
    return ()=>{
      cancel();
      document.removeEventListener('visibilitychange',onVisibility);
      window.removeEventListener('pageshow',finish);
      window.removeEventListener('pointerdown',onInput,true);
      window.removeEventListener('wheel',onInput,true);
      window.removeEventListener('legado-back',onBack,true);
      window.removeEventListener('keydown',onBack,true);
      media?.removeEventListener('change',onMotion);
    };
  },[cancel]);
  return [panel,navigate] as const;
}
