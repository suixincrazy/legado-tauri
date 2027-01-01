import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {Bookshelf} from './Bookshelf';
import {shelfTimeAgo} from './bookshelf-model';
import {DEFAULT_SETTINGS,newBook,type Book,type Settings} from './model';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const now=Date.UTC(2027,0,1);
const book={...newBook('示例','online',[{title:'甲'},{title:'乙'}],'作者'),id:'sample',latestChapterTime:now-31_000,hasNewChapters:true};
const prefs={...DEFAULT_SETTINGS,shelfUpdateTime:true};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
beforeEach(()=>{
  vi.useFakeTimers({toFake:['Date','setInterval','clearInterval']});vi.setSystemTime(now);
  vi.spyOn(document,'hidden','get').mockReturnValue(false);
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{
  await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.useRealTimers();
});
const labels=()=>Array.from(host.querySelectorAll('time'),el=>el.textContent);
const render=(books:Book[],settings:Settings=prefs,foreground=true)=>act(async()=>{
  root.render(<Bookshelf books={books} prefs={settings} foreground={foreground} open={vi.fn()} detail={vi.fn()} reorder={vi.fn()}/>);
});

it('floors elapsed and future intervals on both sides of each unit boundary',()=>{
  expect(shelfTimeAgo(now,now)).toBe('0秒后');
  for(const [seconds,before,after] of [
    [1,'0秒','1秒'],[60,'59秒','1分钟'],[3600,'59分钟','1小时'],[86400,'23小时','1天'],
    [604800,'6天','1周'],[2628000,'4周','1月'],[31536000,'11月','1年'],
  ] as const){
    for(const sign of [-1,1]){
      const end=sign<0?'前':'后',time=now+sign*seconds*1000;
      expect(shelfTimeAgo(time-sign,now)).toBe(before+end);
      expect(shelfTimeAgo(time,now)).toBe(after+end);
    }
  }
});

it('omits local, untimed, invalid, grid and disabled labels without leaving a timer',async()=>{
  const untimed:Book[]=[{...book,id:'txt',kind:'txt'},{...book,id:'epub',kind:'epub'},
    ...[undefined,null,0,-1,NaN,Infinity,1.5,8.65e15,'123'].map((value,i)=>({...book,id:String(i),latestChapterTime:value as number}))];
  await render(untimed);expect(labels()).toEqual([]);expect(vi.getTimerCount()).toBe(0);
  await render([...untimed,book]);expect(labels()).toEqual(['31秒前']);
  for(const settings of [DEFAULT_SETTINGS,{...prefs,layout:'grid' as const},{...prefs,shelfUpdateTime:'false' as any}]){
    await render([book],settings);
    expect(labels()).toEqual([]);expect(vi.getTimerCount()).toBe(0);
    expect(host.querySelector('.book-open')?.getAttribute('aria-describedby')).toBe(host.querySelector('.shelf-unread')?.id);
  }
});

it.each(['list','compact'] as const)('labels %s independently of badges and the last chapter title',async layout=>{
  await render([book],{...prefs,layout,shelfShowLatestChapter:false});
  const time=host.querySelector('time')!,badge=host.querySelector('.shelf-unread')!;
  expect(time.dateTime).toBe(new Date(book.latestChapterTime).toISOString());
  expect(time.getAttribute('aria-label')).toBe('上次更新：31秒前');
  expect(host.querySelector('.book-open')?.getAttribute('aria-describedby')).toBe(badge.id+' '+time.id);
  expect(host.querySelector('.shelf-latest')).toBeNull();
  await render([{...book,finished:true,latestChapterTime:now+120_000}],{...prefs,layout,shelfUnread:false});
  expect(labels()).toEqual(['2分钟后']);expect(host.querySelector('.shelf-unread')).toBeNull();
  expect(host.querySelector('.book-open')?.getAttribute('aria-describedby')).toBe(time.id);
});

it('uses one 30-second clock, pauses off screen and resumes immediately without duplicate timers',async()=>{
  const books=[book,{...book,id:'other',latestChapterTime:now-5_000}];
  const advance=(ms:number)=>act(async()=>{vi.advanceTimersByTime(ms);});
  const visible=(value:boolean)=>act(async()=>{
    vi.spyOn(document,'hidden','get').mockReturnValue(!value);
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await render(books);
  expect(vi.getTimerCount()).toBe(1);
  await advance(29_999);expect(labels()).toEqual(['31秒前','5秒前']);
  await advance(1);expect(labels()).toEqual(['1分钟前','35秒前']);
  await visible(false);expect(vi.getTimerCount()).toBe(0);
  await advance(120_000);expect(labels()).toEqual(['1分钟前','35秒前']);
  await visible(true);expect(labels()).toEqual(['3分钟前','2分钟前']);
  await act(async()=>{window.dispatchEvent(new Event('pagehide'));});
  expect(vi.getTimerCount()).toBe(0);await advance(60_000);
  await act(async()=>{window.dispatchEvent(new Event('pageshow'));});
  await visible(true);expect(vi.getTimerCount()).toBe(1);expect(labels()).toEqual(['4分钟前','3分钟前']);
  await render(books,prefs,false);expect(vi.getTimerCount()).toBe(0);
  await advance(60_000);await visible(true);expect(vi.getTimerCount()).toBe(0);
  await render(books);expect(labels()).toEqual(['5分钟前','4分钟前']);
  await act(async()=>root.render(null));await visible(true);expect(vi.getTimerCount()).toBe(0);
});
