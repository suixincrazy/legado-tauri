import { Modal, IconButton, CoverSettingsContext } from './ui';
import {CoverNetworkContext,useCoverConnection} from './cover-network';
import {ReadingRecords,type ReadingRecordView} from './ReadingRecords';
import {readingRecordBook,type ReadingRecordRow} from './reading-records';
import {MainNavigationBar,MainNavigationSettings,MainPagePicker,startupBook,useMainNavigation} from './MainNavigation';
import {displayNavigationIcons} from './navigation-icon-packs';
import {trackReaderTime} from './reader-time';
import './reading-records.css';
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, MoreVertical, Star, WifiOff } from 'lucide-react';
import { DEFAULT_SETTINGS, VERSION, progress, readingCatalog, type Book, type BookGroup, type Settings, type Source, type SearchResult, type ReadingRecord, type Feed } from './model';
import * as storage from './storage';
import {sameArticle,type FeedArticle} from './rss-favorites';
import {loadRssPage,mergeRssArticles,RSS_ARTICLE_LIMIT,type RssListCursor} from './rss-rule-list';
import {loadRssCategories,type RssCategory} from './rss-categories';
import {RssArticleViews} from './RssFavorites';
import {RssHistory} from './RssHistory';
import {RssSourceManager,RssSourceList} from './RssSourceManager';
import {RssRemoteSearch} from './RssRemoteSearch';
import {RssArticleList} from './RssArticleList';
import {feedGroups,visibleFeeds} from './rss-management';
import type {HistorySource} from './rss-history';
import {importLocalBook,restoreLocalBook} from './local-books';
import { pickFiles, saveFile } from './files';
import { loadOnlineBook, loadChapter } from './sources';
import { BookSearch } from './BookSearch';
import {ReaderToc} from './ReaderToc';
import {withChapterContent} from './chapter-word-count';
import { BookDetails } from './BookDetails';
import { updatedBook } from './book-update';
import { ReaderSettings, ReaderStyleSettings, underlineStyle, underlinedText } from './ReaderSettings';
import { readerScreen } from './reader-screen';
import { ReaderBrightness } from './ReaderBrightness';
import { ReaderProgress } from './ReaderProgress';
import { ReadAloudButton } from './ReadAloudButton';
import { ReaderMenuConfig } from './ReaderMenuConfig';
import { normalizeReaderMenu, type ReaderMenuConfig as MenuConfig, type ReaderMenuKey } from './reader-menu';
import { processReaderContent } from './reader-content';
import {HttpTtsManager} from './HttpTtsManager';
import { TxtTocManager } from './TxtTocManager';
import { DictionaryDialog, DictionaryManager } from './DictManager';
import { ReaderSelection } from './ReaderSelection';
import { ContentEditor } from './ContentEditor';
import { reverseChapter } from './content-processing';
import { ReadAloudPanel, useReadAloud } from './ReadAloud';
import { sentenceStart, speechChunks, speechCommand } from './read-aloud';
import {speechBookQueue} from './speech-book';
import { revealTextPosition, visibleTextPosition, visiblePageTextRange } from './reader-position';
import { bindReaderTouch } from './reader-touch';
import {ReaderSearch,markSearchText} from './ReaderSearch';
import {captureSearchOrigin,resolveSearchAnchor,searchDocument,type ReaderSearchResult,type ReaderSearchOrigin} from './reader-search';
import { legacyTextPosition,toLegacyPosition } from './legacy-position';
import { HighlightEditor, HighlightFonts, HighlightRuleManager, highlightCss } from './Highlights';
import { anchoredHighlight, applyHighlightRules, highlightPresets, highlightSegments, highlightStyle, newHighlightRule, readingParagraphs, scopedHighlightRules, type HighlightRule, type HighlightRange, type HighlightStyle } from './highlight';
import type { BookHighlight, Bookmark } from './model';
import { BookmarkList, BookmarkEditor } from './BookmarkManager';
import { atBookmark, createBookmark, bookmarksOnPage, type DetachedBookmark } from './bookmarks';
import { defaultTxtRules, type TxtTocRule } from './txt-rules';
import { layoutPages, pagination } from './pagination';
import { SourceSettings } from './SourceSettings';
import { SourceManager } from './SourceManager';
import { ExplorePage } from './ExplorePage';
import { Bookshelf, BookshelfSettings, ShelfHeader, useShelfOrientation } from './Bookshelf';
import {ShelfFilterBar,ShelfSearchButton} from './ShelfSearchButton';
import {ShelfGroupMenu} from './ShelfGroupMenu';
import {FastScroller} from './FastScroller';
import { booksForShelfUpdate,effectiveShelfSort,isUserBookGroup,shelfFilterGroups,shelfGroupBooks,shelfGroupIds,shelfLayoutFor } from './bookshelf-model';
import {bindShelfRefresh} from './shelf-refresh';
import {bindMainPageSwipe} from './main-page-swipe';
import {useMainPanel,type Panel} from './use-main-panel';
import { ThemeSettings } from './ThemeSettings';
import { cssColor,contrastText,defaultCover,themeColors,readerColors,readerMode } from './theme-model';
import { sourceGroups } from './source-management';
import { LegadoIcon } from './LegadoIcon';
import { Welcome, WelcomeSettings } from './Welcome';
import { GroupManager, LibraryManager } from './LibraryManager';
import {updateNetworkCovers} from './book-cover-persistence';
import {refreshLibraryCatalogs} from './library-catalog-update';
import {ShelfFolders} from './ShelfFolders';
import { ReplaceManager } from './ReplaceManager';
import {BackupPage} from './BackupSettings';
import {RemoteBooks} from './RemoteBooks';
import {LocalFolderImport} from './LocalFolderImport';
import {LocalZipImport} from './LocalZipImport';
import {FilenameRuleSettings} from './FilenameRuleSettings';
import {FILENAME_RULE_KEY} from './filename-rule-model';
import {automaticBackupTick} from './backup';
import {newerBookProgress,applyBookProgress,uploadBookProgress,uploadLocalBook,downloadLocalBook,type CloudProgress} from './webdav-books';
import {bookUsesReplace,type ReplaceRule} from './replacement';
import { invoke, isTauri } from '@tauri-apps/api/core';

function Empty({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children?: ReactNode }) {
  return <div className="empty"><div className="empty-icon">{icon}</div><h2>{title}</h2><p>{text}</p>{children}</div>;
}

export default function App() {
  const [books, setBooks] = useState<Book[]>([]); const [sources, setSources] = useState<Source[]>([]);
  const [prefs, setPrefs] = useState<Settings>(DEFAULT_SETTINGS); const [records, setRecords] = useState<ReadingRecord[]>([]);
  const [bookGroups, setBookGroups] = useState<BookGroup[]>([]);
  const [detachedBookmarks,setDetachedBookmarks]=useState<DetachedBookmark[]>([]);
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [reader, setReader] = useState<string | null>(null);
  const [previewBook, setPreviewBook] = useState<Book|null>(null);
  const [pendingCloud,setPendingCloud]=useState<{book:Book;progress:CloudProgress}|null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [folderGroup,setFolderGroup]=useState('全部');
  const [menu, setMenu] = useState(false); const [toast, setToast] = useState(''); const [busy, setBusy] = useState('');
  const [ready, setReady] = useState(false); const [shelfQuery, setFilter] = useState('');
  const [shelfRemaining,setShelfRemaining]=useState(0);
  const [panel,navigatePanel]=useMainPanel(prefs,ready);
  const openPanel=(next:NonNullable<Panel>)=>navigatePanel(next,'forward');
  const [shelfFiltering,setShelfFiltering]=useState(false);
  const [filterGroup,setFilterGroup]=useState<string|null>(null);
  const groupMenuDismiss=useRef<HTMLButtonElement>(null);
  const shelfSearchButton=useRef<HTMLButtonElement>(null);
  const filter=(shelfFiltering||prefs.showShelfStatus&&books.length>0)?shelfQuery:'';
  const closeShelfFilter=()=>{
    setFilter('');setFilterGroup(null);setShelfFiltering(false);
    shelfSearchButton.current?.focus({preventScroll:true});
  };
  const toggleShelfFilter=()=>{
    if(shelfFiltering)closeShelfFilter();
    else {setFilter(filter);setShelfFiltering(true);}
  };
  const {tab,tabs,setTab}=useMainNavigation(prefs,ready);
  const coverConnection=useCoverConnection(ready&&prefs.coverConfig?.onlyWifi===true);
  const [exploreUrl, setExploreUrl] = useState<string | undefined>();
  const folderReadReturn=useRef<{groupId:string;bookId:string;scroll:number;horizontalScroll:number}|null>(null);
  const recordReturn=useRef<ReadingRecordView|undefined>(undefined);
  const [searchPrefill,setSearchPrefill]=useState('');
  const [searchTarget, setSearchTarget] = useState<Source | null>(null);
  const searchFromShelf=()=>{
    setSearchTarget(null);setExploreUrl(undefined);setSearchPrefill(filter.trim());openPanel('search');
  };
  const [sourceSettings, setSourceSettings] = useState<Source | null>(null);
  const [sourceSearch, setSourceSearch] = useState<Source | null>(null);
  const [exploreQuery,setExploreQuery]=useState(''),[exploreGroup,setExploreGroup]=useState(''),[exploreGroupsOpen,setExploreGroupsOpen]=useState(false);
  const [editSource,setEditSource]=useState<Source|null>(null);
  const [rssAdd, setRssAdd] = useState(false),[rssGroup,setRssGroup]=useState('all');
  const feedRequest=useRef(0),[feedLoading,setFeedLoading]=useState(false);
  const feedController=useRef<AbortController|null>(null);
  const [feedNext,setFeedNext]=useState<RssListCursor|null>(null),[feedNotice,setFeedNotice]=useState(''),[feedError,setFeedError]=useState('');
  const [feedRetry,setFeedRetry]=useState<{url:string;add:boolean;next:boolean;category?:string}|null>(null);
  const [feedCategories,setFeedCategories]=useState<{sourceUrl:string;items:RssCategory[];selected:string}|null>(null);
  const [rssSearchSource,setRssSearchSource]=useState<string|null>(null);
  const [feedUrl, setFeedUrl] = useState(''); const [feedArticles, setFeedArticles] = useState<FeedArticle[]>([]);
  const [activeArticle, setActiveArticle] = useState<FeedArticle | null>(null);
  const [historyScope,setHistoryScope]=useState<HistorySource|null>(null),[historyRevision,setHistoryRevision]=useState(0);
  const historyReturn=useRef<{article:FeedArticle|null;panel:Panel}>({article:null,panel:null});
  const [loadedFeed,setLoadedFeed]=useState<HistorySource|null>(null);
  const notify = useCallback((text: string) => setToast(text), []);
  const refresh = useCallback(async () => {
    // Resolve the saved tab only against the complete shelf, including groups hidden when empty.
    const [b,s,p,r,f,groups,marks]=await Promise.all([
      storage.all<Book>('books'),storage.all<Source>('sources'),storage.settings(),
      storage.all<ReadingRecord>('records'),storage.all<Feed>('feeds'),
      storage.preference<BookGroup[]>('bookGroups',[]),storage.preference<DetachedBookmark[]>('detachedBookmarks',[]),
    ]);
    setBooks(b);setSources(s);setPrefs(p);setRecords(r);setFeeds(f);setBookGroups(groups);setDetachedBookmarks(marks);
  }, []);
  useEffect(() => { refresh().then(() => setReady(true)).catch(error => notify(String(error))); }, [refresh, notify]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 5000); return () => clearTimeout(timer); }, [toast]);
  useEffect(()=>{
    if(!ready||prefs.themeMode!=='system')return;
    const media=matchMedia('(prefers-color-scheme: dark)');
    const update=()=>{setPrefs(old=>{if(old.dark===media.matches)return old;const next={...old,dark:media.matches};storage.put('settings','reader',next).catch(error=>notify(String(error)));return next;});};
    update();media.addEventListener('change',update);return()=>media.removeEventListener('change',update);
  },[ready,prefs.themeMode,notify]);
  useEffect(() => {
    const root=document.documentElement,theme=themeColors(prefs);
    root.dataset.theme = prefs.dark ? 'dark' : 'light';root.dataset.eink=String(prefs.themeMode==='eink');
    root.style.setProperty('--capsule-bg',cssColor(theme.bottomBackground).slice(0,7));
    root.style.setProperty('--capsule-ink',contrastText(theme.bottomBackground));
    for(const [key,value] of Object.entries({'--primary':cssColor(theme.primaryColor),'--accent':cssColor(theme.accentColor),'--bg':cssColor(theme.backgroundColor),'--surface':cssColor(theme.backgroundColor),'--bottom':cssColor(theme.bottomBackground),'--toolbar-text':contrastText(theme.primaryColor),'--bar-shadow':prefs.barElevation===false?'none':'0 2px 4px #0003','--theme-image':theme.backgroundImgPath&&/^(data:image\/|https?:)/.test(theme.backgroundImgPath)?`url(${JSON.stringify(theme.backgroundImgPath)})`:'none','--theme-blur':`${theme.backgroundImgBlur||0}px`,'--nav-label-color':contrastText(theme.transparentNavBar?theme.backgroundColor:theme.bottomBackground),'--nav-background':theme.transparentNavBar?'transparent':cssColor(theme.bottomBackground)}))root.style.setProperty(key,value);
    if (isTauri() && /Android/i.test(navigator.userAgent)) invoke('java_bridge', { payload: JSON.stringify({ operation: 'systemUi', dark: prefs.dark,primaryColor:theme.primaryColor,bottomBackground:theme.bottomBackground,lightStatusBar:contrastText(theme.primaryColor)==='#212121' }) }).catch(error => notify(String(error)));
  }, [prefs.dark,prefs.themeMode,prefs.themeDay,prefs.themeNight,prefs.barElevation,notify]);
  useEffect(()=>{const data=prefs.coverConfig?.fontData;if(!data)return;let alive=true;const face=new FontFace('LegadoCover',`url(${JSON.stringify(data)})`);face.load().then(font=>{if(alive)(document.fonts as FontFaceSet&{add:(font:FontFace)=>void}).add(font);}).catch(error=>notify(String(error)));return()=>{alive=false;document.fonts.delete(face);};},[prefs.coverConfig?.fontData,notify]);

  useEffect(() => {
    const back = (event: Event) => {
      const buttons = document.querySelectorAll<HTMLButtonElement>('.scrim [aria-label="关闭"]');
      const button = buttons[buttons.length - 1] || document.querySelector<HTMLButtonElement>('.reader-toolbar > button:first-of-type') || groupMenuDismiss.current;
      if (button) button.click();
      else if (menu) setMenu(false);
      else if (tab !== '书架') setTab('书架');
      else if (shelfFiltering) closeShelfFilter();
      else if (prefs.shelfGroupStyle==='folder'&&folderGroup!=='全部'&&shelfGroupIds(bookGroups,prefs,books).includes(folderGroup)) returnToFolders();
      else return;
      event.preventDefault();
    };
    window.addEventListener('legado-back', back);
    return () => window.removeEventListener('legado-back', back);
  }, [menu,tab,folderGroup,bookGroups,prefs,books,shelfFiltering]);
  useEffect(()=>{
    if(!ready)return;
    const tick=()=>void automaticBackupTick(notify,()=>notify('WebDAV 中发现较新的备份，可在“备份与恢复”中选择恢复')).catch(error=>notify(String(error)));
    tick();const timer=setInterval(tick,60000);document.addEventListener('visibilitychange',tick);
    return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',tick);};
  },[ready,notify]);
  const task = async (label: string, action: () => Promise<void>) => { setBusy(label); try { await action(); } catch (error) { notify(error instanceof Error ? error.message : String(error)); } finally { setBusy(''); } };
  const saveBook = useCallback(async (book: Book,change?:import('./library-source-change').SourceChange) => { const saved=await storage.saveBook(book,change);book=saved.book;setDetachedBookmarks(saved.detached);setBooks(old => { const index = old.findIndex(b => b.id === book.id); return index < 0 ? [...old, book] : old.map(b => b.id === book.id ? book : b); }); }, []);
  useEffect(()=>{const loaded=(event:Event)=>{const book=(event as CustomEvent<{book:Book}>).detail.book;setBooks(old=>old.map(row=>row.id===book.id?book:row));};window.addEventListener('legado-speech-chapter',loaded);window.addEventListener('legado-speech-position',loaded);return()=>{window.removeEventListener('legado-speech-chapter',loaded);window.removeEventListener('legado-speech-position',loaded);};},[]);
  const savePrefs = (next: Settings) => { setPrefs(next); storage.put('settings', 'reader', next).catch(error => notify(String(error))); };
  const savePacks = async (navigationIconPacks:Settings['navigationIconPacks']) => {
    await storage.put('settings','reader',{...prefs,navigationIconPacks});
    setPrefs(current=>({...current,navigationIconPacks}));
  };
  const localImport = () => task('正在导入书籍', async () => {
    const files = await pickFiles(['txt', 'epub'], true); let imported = 0; const errors: string[] = [];
    const rules=await storage.preference<TxtTocRule[]>('txtTocRules',defaultTxtRules);
    const filenameRule=await storage.preference(FILENAME_RULE_KEY,'');
    for (const file of files) { try { const book=await importLocalBook(file.bytes,file.name,rules,undefined,{filenameRule,onWarning:warning=>errors.push(`${file.name}：${warning}`)});await saveBook(book);imported++;try{await uploadLocalBook(file.name,file.bytes);}catch(error){errors.push(`${file.name} 已导入，WebDAV 上传失败：${error}`);} } catch (e) { errors.push(`${file.name}: ${String(e)}`); } }
    if (files.length) notify(`已导入 ${imported} 本${errors.length ? `；${errors.join('；')}` : ''}`); setMenu(false);
  });
  const confirmProgress=async(book:Book,signal?:AbortSignal)=>{
    try{
      const progress=await newerBookProgress(book,false,signal);
      if(signal?.aborted)return false;
      if(progress){setPendingCloud({book,progress});return false;}
    }catch(error){
      if(signal?.aborted)return false;
      notify(`检查云端进度失败：${error}`);
    }
    return true;
  };
  const resumeOnLaunch=useEffectEvent(()=>{
    if(prefs.startRecentReading!==true)return;
    const book=startupBook(books,sources);
    if(!book)return;
    const controller=new AbortController(),{signal}=controller;
    // A slow progress check must not replace a page the user has already opened.
    const events=['pointerdown','click','keydown','legado-back','pagehide'];
    const cancel=()=>{
      for(const event of events)window.removeEventListener(event,cancel,true);
      controller.abort();
    };
    for(const event of events)window.addEventListener(event,cancel,true);
    const resume=async()=>{
      const speech=await speechCommand('status');
      if(signal.aborted||speech.bookId&&speech.bookId!==book.id&&['playing','loading','paused'].includes(speech.state))return;
      if(await confirmProgress(book,signal)&&!signal.aborted)setReader(book.id);
    };
    void resume().catch(error=>{if(!signal.aborted)notify(String(error));}).finally(cancel);
    return cancel;
  });
  useEffect(()=>{if(ready)return resumeOnLaunch();},[ready]);
  const openBook = async (book: Book, mark?:Bookmark,fromFolder?:string) => { folderReadReturn.current=fromFolder?{groupId:fromFolder,bookId:book.id,scroll:shelfMain.current?.scrollTop||0,horizontalScroll:Array.from(shelfMain.current?.querySelectorAll<HTMLElement>('.shelf-folder-row')||[]).find(row=>row.querySelector<HTMLElement>('[data-shelf-group]')?.dataset.shelfGroup===fromFolder)?.querySelector('.shelf-folder-books')?.scrollLeft||0}:null;await task('正在打开书籍',async()=>{
    const speech=await speechCommand('status');if(speech.bookId&&speech.bookId!==book.id)await speechCommand('stop');
    if(!book.chapters.length){
      if(book.kind==='online'){
        const source=sources.find(item=>item.bookSourceUrl===book.sourceUrl);if(!source||!book.url)throw new Error('请先恢复对应书源');
        const fresh=await loadOnlineBook({name:book.name,author:book.author,url:book.url,sourceUrl:source.bookSourceUrl,sourceName:source.bookSourceName},source);
        book={...book,chapters:fresh.chapters,tocUrl:fresh.tocUrl,latestChapterTime:book.latestChapterTime||fresh.latestChapterTime,
          chapter:Math.min(book.legacyPosition?.chapter||0,Math.max(0,fresh.chapters.length-1))};
      }else{
        let file;try{file=await downloadLocalBook(book);}catch(error){notify(`WebDAV 本地书恢复失败：${error}`);}
        if(!file)file=(await pickFiles(['txt','epub']))[0];if(!file)return;
        book=await restoreLocalBook(book,file,await storage.preference<TxtTocRule[]>('txtTocRules',defaultTxtRules));
      }
    }
    if(mark)book=atBookmark(book,mark,prefs);
    else if(!await confirmProgress(book))return;
    await saveBook({ ...book, lastRead: Date.now() }); setReader(book.id); setDetail(null); setPreviewBook(null);navigatePanel(null);setSourceSearch(null);
  }); };
  const openRecord=async(row:Pick<ReadingRecordRow,'name'|'author'>,view:ReadingRecordView)=>{
    const shelf=await storage.all<Book>('books'),book=readingRecordBook(row,shelf);
    setBooks(shelf);recordReturn.current=view;
    if(book){await openBook(book);return;}
    setSearchTarget(null);setExploreUrl(undefined);setSearchPrefill(row.name);openPanel('search');
  };
  const addResult = (result: SearchResult) => task('正在读取目录', async () => {
    const existing = books.find(b => b.url === result.url && b.sourceUrl === result.sourceUrl);
    if (existing) { setPreviewBook(null);setDetail(existing.id); return; }
    const source = sources.find(s => s.bookSourceUrl === result.sourceUrl); if (!source) throw new Error('找不到书源');
    const book = await loadOnlineBook(result, source);setPreviewBook(book);setDetail(null);
  });
  const updateBooks = () => {
    if(shelfRemaining||busy)return;
    return task('正在更新目录', async () => {
      // Limit the displayed list first so skipped books do not pull later titles into this update.
      const candidates=prefs.shelfUpdateLimit>0?visible.slice(0,prefs.shelfUpdateLimit):visible;
      const queue=booksForShelfUpdate(candidates,activeShelfGroup).flatMap(book=>{
        const source=sources.find(s=>s.bookSourceUrl===book.sourceUrl);
        return source&&book.url?[{book,source,url:book.url}]:[];
      });
      let updated=0;
      const errors:string[]=[];
      setShelfRemaining(queue.length);
      for(const [i,{book,source,url}] of queue.entries()){
        try{
          const fresh=await loadOnlineBook({name:book.name,author:book.author,url,variables:book.variables,
            sourceUrl:source.bookSourceUrl,sourceName:source.bookSourceName},source);
          if(await storage.saveShelfCatalog(book,fresh))updated++;
        }catch(error){errors.push(`${book.name}：${String(error)}`);}
        finally{setShelfRemaining(queue.length-i-1);}
      }
      if(updated)await refresh();
      notify(`已更新 ${updated} 本${errors.length ? `；${errors.join('；')}` : ''}`);
    });
  };
  function stopFeed(){++feedRequest.current;if(feedController.current){feedController.current.abort();feedController.current=null;setFeedNotice('加载已停止');}setFeedLoading(false);}
  function clearLoadedFeed(){stopFeed();setFeedArticles([]);setLoadedFeed(null);setFeedNext(null);setFeedNotice('');setFeedError('');setFeedRetry(null);setFeedCategories(null);}
  function chooseRssGroup(group:string){clearLoadedFeed();setRssGroup(group);}
  function openRssManager(){stopFeed();setMenu(false);openPanel('rssSources');}
  useEffect(()=>{if(tab!=='订阅'||panel||activeArticle||historyScope)stopFeed();},[tab,panel,activeArticle,historyScope]);
  useEffect(()=>()=>{++feedRequest.current;feedController.current?.abort();},[]);
  const enabledFeedGroups=useMemo(()=>feedGroups(visibleFeeds(feeds)),[feeds]);
  const currentRssGroup=rssGroup.startsWith('group:')&&!enabledFeedGroups.includes(rssGroup.slice(6))?'all':rssGroup;
  useEffect(()=>{if(rssGroup!==currentRssGroup)setRssGroup(currentRssGroup);},[rssGroup,currentRssGroup]);
  const loadedVisible=!!loadedFeed&&visibleFeeds(feeds,currentRssGroup).some(feed=>feed.url===loadedFeed.sourceUrl);
  async function loadFeed(url:string,add=false,next=false,category?:string){
    if(next&&(!feedNext||feedController.current))return;
    feedController.current?.abort();const controller=new AbortController();feedController.current=controller;
    const request=++feedRequest.current;setFeedLoading(true);setFeedError('');setFeedNotice('');setFeedRetry({url,add,next,category});
    if(!next){setFeedArticles([]);setLoadedFeed(null);setFeedNext(null);}
    if(feedCategories?.sourceUrl!==url)setFeedCategories(null);
    try{
      const feed=feeds.find(row=>row.url===url);
      const source=feed||{id:url,url,name:''};
      let selected=category;
      if(!next&&!category){
        const items=await loadRssCategories(source,controller.signal);
        if(request!==feedRequest.current)return;
        selected=feedCategories?.sourceUrl===url&&items.some(row=>row.url===feedCategories.selected)?feedCategories.selected:items[0].url;
        setFeedCategories(source.legacy?.sortUrl?{sourceUrl:url,items,selected}:null);
      }else if(category){
        if(feedCategories?.sourceUrl!==url||!feedCategories.items.some(row=>row.url===category))throw new Error('分类已失效，请刷新分类');
        setFeedCategories({...feedCategories,selected:category});
      }
      if(!next)setFeedRetry({url,add,next,category:source.legacy?.sortUrl?selected:undefined});
      const result=await loadRssPage(source,next?feedNext:null,controller.signal,selected);
      if(request!==feedRequest.current)return;
      const {sourceName}=result;
      if(add){
        if(!feed){await storage.put('feeds',url,{id:url,url,name:sourceName});await refresh();}
        if(request!==feedRequest.current)return;
        setFeedUrl('');setRssAdd(false);setRssGroup('all');
      }
      const articles=mergeRssArticles(next?feedArticles:[],result.articles),limit=articles.length>=RSS_ARTICLE_LIMIT;
      setFeedArticles(articles);setLoadedFeed({sourceUrl:url,sourceName});setFeedNext(limit?null:result.next);setFeedRetry(null);
      setFeedNotice(limit?`已达到 ${RSS_ARTICLE_LIMIT} 篇文章上限`:result.notice||(!articles.length?'订阅没有文章':''));
    }catch(error){if(request===feedRequest.current)setFeedError(error instanceof Error?error.message:String(error));}
    finally{if(request===feedRequest.current){feedController.current=null;setFeedLoading(false);}}
  }
  function openArticle(article:FeedArticle|null){
    setActiveArticle(article);
    if(article&&prefs.rssHistoryEnabled!==false)void storage.recordRssRead(article).then(()=>setHistoryRevision(value=>value+1)).catch(error=>notify('历史保存失败：'+error));
  }
  function articleBodyLoaded(article:FeedArticle){
    setActiveArticle(current=>current&&sameArticle(current,article)?{...current,body:article.body,bodyHtml:article.bodyHtml}:current);
    setFeedArticles(rows=>rows.map(row=>sameArticle(row,article)?{...row,body:article.body,bodyHtml:article.bodyHtml}:row));
    if(historyReturn.current.article&&sameArticle(historyReturn.current.article,article))historyReturn.current.article={...historyReturn.current.article,body:article.body,bodyHtml:article.bodyHtml};
    setHistoryRevision(value=>value+1);
  }
  function showHistory({sourceUrl='',sourceName=''}:Partial<HistorySource>={}){
    if(!historyScope)historyReturn.current={article:activeArticle,panel};
    setActiveArticle(null);navigatePanel(null);setMenu(false);setHistoryScope({sourceUrl,sourceName});
  }
  function closeHistory(){setHistoryScope(null);navigatePanel(historyReturn.current.panel);setActiveArticle(historyReturn.current.article);historyReturn.current={article:null,panel:null};}
  const selectedBook = books.find(b => b.id === detail) || previewBook;
  const readingBook = books.find(b => b.id === reader);
  const allGroup=bookGroups.find(g=>g.id==='legado-group--1');
  const shelfGroups=shelfGroupIds(bookGroups,prefs,books);
  const showGroupMenu=prefs.shelfGroupStyle==='tabs'&&prefs.shelfShowGroupMenu;
  const extraGroups=showGroupMenu&&shelfFiltering?shelfFilterGroups(bookGroups,shelfGroups,books,prefs.shelfHideEmptyGroups===true):[];
  // A search-only group does not replace the visible tab we return to.
  const temporaryGroup=filterGroup!==null&&extraGroups.includes(filterGroup)?filterGroup:null;
  useEffect(()=>{if(!temporaryGroup&&filterGroup!==null)setFilterGroup(null);},[temporaryGroup,filterGroup]);
  const folders=prefs.shelfGroupStyle==='folder';
  const folderRoot=folders&&(folderGroup==='全部'||!shelfGroups.includes(folderGroup));
  const selectedTab=shelfGroups.includes(prefs.shelfSelectedGroupId)?prefs.shelfSelectedGroupId:shelfGroups[0];
  const currentTabGroup=folders?(folderRoot?'全部':folderGroup):selectedTab;
  useEffect(()=>{
    if(folderGroup!=='全部'&&(!folders||folderRoot))setFolderGroup('全部');
  },[folderGroup,folders,folderRoot]);
  useEffect(()=>{
    if(ready&&!folders&&selectedTab!==prefs.shelfSelectedGroupId){
      savePrefs({...prefs,shelfSelectedGroupId:selectedTab});
    }
  },[ready,folders,selectedTab,prefs.shelfSelectedGroupId]);
  const currentGroup=temporaryGroup??currentTabGroup;
  const groupName=(id:string)=>(id==='全部'?allGroup:bookGroups.find(g=>g.id===id))?.name||id;
  const activeShelfGroup=currentGroup==='全部'?allGroup:bookGroups.find(g=>g.id===currentGroup);
  const groupSort=effectiveShelfSort(activeShelfGroup,prefs.shelfSort);
  const orientation=useShelfOrientation();
  const {layout,columns,listColumns}=shelfLayoutFor(prefs,orientation);
  const shelfPrefs={...prefs,layout,shelfColumns:columns,shelfListColumns:listColumns};
  const visible=shelfGroupBooks(books,currentGroup,bookGroups,prefs,filter);
  const shelfMain=useRef<HTMLElement>(null);
  const shelfTabs=useRef<HTMLDivElement>(null);
  function chooseShelfGroup(id:string){
    if(currentGroup!==id&&shelfMain.current)shelfMain.current.scrollTop=0;
    if(extraGroups.includes(id)){setFilterGroup(id);return;}
    setFilterGroup(null);
    if(folders)setFolderGroup(id);
    else if(ready&&shelfGroups.includes(id))savePrefs({...prefs,shelfSelectedGroupId:id});
  }
  const fastScroll=tab==='书架'&&prefs.shelfFastScroller===true?'书架':
    tab==='发现'&&prefs.showDiscoveryFastScroller===true?'发现':null;
  const folderOrigin=useRef<{id:string;scroll:number}|null>(null),folderFocus=useRef(false);
  function openFolder(id:string){folderOrigin.current={id,scroll:shelfMain.current?.scrollTop||0};setFolderGroup(id);if(shelfMain.current)shelfMain.current.scrollTop=0;}
  function returnToFolders(){folderFocus.current=true;setFolderGroup('全部');}
  useEffect(()=>{
    if(!folderRoot||tab!=='书架'||!folderFocus.current)return;
    folderFocus.current=false;const origin=folderOrigin.current,main=shelfMain.current;
    if(origin&&main){main.scrollTop=origin.scroll;Array.from(main.querySelectorAll<HTMLButtonElement>('[data-shelf-group]')).find(button=>button.dataset.shelfGroup===origin.id)?.focus({preventScroll:true});}
  },[folderRoot,tab]);
  useEffect(()=>{
    if(tab!=='书架'||panel||menu||reader||detail||previewBook)return;
    const key=(event:KeyboardEvent)=>{
      if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||event.keyCode===229)return;
      if(groupMenuDismiss.current){event.preventDefault();groupMenuDismiss.current.click();return;}
      if(!shelfFiltering&&(prefs.shelfGroupStyle!=='folder'||folderRoot))return;
      event.preventDefault();
      if(shelfFiltering)closeShelfFilter();else returnToFolders();
    };
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
  },[prefs.shelfGroupStyle,folderRoot,tab,panel,menu,reader,detail,previewBook,shelfFiltering]);
  const refreshFromTouch=useEffectEvent(updateBooks);
  const swipeDirection=useRef<-1|0|1>(0);
  const swipeBlocked=!ready||!!(panel||menu||busy||selectedBook||readingBook||pendingCloud||activeArticle||historyScope||
    sourceSettings||sourceSearch||tab==='订阅'&&rssSearchSource||tab==='发现'&&exploreGroupsOpen);
  const swipePage=useEffectEvent((direction:-1|1)=>{
    // The shelf consumes a swipe only when the adjacent group is visible.
    const sibling=tab==='书架'&&!folderRoot?shelfGroups[shelfGroups.indexOf(currentTabGroup)+direction]:undefined;
    const next=tabs[tabs.indexOf(tab)+direction];
    if(sibling!==undefined&&!(prefs.shelfGroupStyle==='folder'&&sibling==='全部'))chooseShelfGroup(sibling);
    else if(next!==undefined)setTab(next);
    else return;
    swipeDirection.current=direction;
  });
  const mainFrame=fastScroll==='发现'?'discovery':'main';
  useEffect(()=>{
    const main=shelfMain.current;
    if(!main||swipeBlocked)return;
    const enabled=()=>!main.closest('.app')?.querySelector('.welcome-screen,.source-popup,[aria-modal="true"]');
    const offSwipe=bindMainPageSwipe(main,enabled,swipePage);
    const offRefresh=tab==='书架'&&activeShelfGroup?.enableRefresh!==false?bindShelfRefresh(main,refreshFromTouch):undefined;
    return ()=>{offSwipe();offRefresh?.();};
  },[mainFrame,tab,currentGroup,swipeBlocked,activeShelfGroup?.enableRefresh]);
  useLayoutEffect(()=>{
    const strip=shelfTabs.current;
    if(!strip)return;
    const reveal=()=>strip.querySelector('[aria-selected="true"]')?.scrollIntoView?.({inline:'nearest',block:'nearest'});
    reveal();
    if(typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(reveal);
    observer.observe(strip);
    return ()=>observer.disconnect();
  },[tab,folders,currentTabGroup,bookGroups]);
  useLayoutEffect(()=>{
    const main=shelfMain.current,direction=swipeDirection.current;
    swipeDirection.current=0;
    if(!main||!direction)return;
    main.scrollTop=0;
    if(prefs.themeMode==='eink'||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
    const slide=main.animate?.([{transform:'translateX('+(direction*32)+'px)'},{transform:'translateX(0)'}],{duration:160,easing:'ease-out'});
    return ()=>slide?.cancel();
  },[tab,currentGroup,showGroupMenu,prefs.shelfGroupStyle,prefs.themeMode]);
  const assignableGroups=bookGroups.filter(isUserBookGroup);
  const reorderBooks=(from:string,to:string)=>task('保存排序',async()=>{if(groupSort!=='manual'||from===to)return;const list=[...visible],index=list.findIndex(book=>book.id===from),target=list.findIndex(book=>book.id===to);if(index<0||target<0||!!list[index].pinned!==!!list[target].pinned)return;const [moved]=list.splice(index,1);list.splice(target,0,moved);const changed=await storage.saveShelfOrder(list.map(b=>b.id),prefs.shelfSortDirection);setBooks(old=>old.map(b=>changed.has(b.id)?{...b,order:changed.get(b.id)}:b));});

  const closeReader=async()=>{
    await refresh();setReader(null);if(recordReturn.current){navigatePanel('stats');setSearchPrefill('');setEditSource(null);}
    const origin=folderReadReturn.current;folderReadReturn.current=null;
    if(origin)requestAnimationFrame(()=>{
      const main=shelfMain.current;if(!main)return;main.scrollTop=origin.scroll;
      const book=Array.from(main.querySelectorAll<HTMLButtonElement>('[data-folder-book]')).find(button=>button.dataset.folderBook===origin.bookId&&button.dataset.folderId===origin.groupId);
      const group=Array.from(main.querySelectorAll<HTMLButtonElement>('[data-shelf-group]')).find(button=>button.dataset.shelfGroup===origin.groupId);
      const row=group?.closest('.shelf-folder-row')?.querySelector('.shelf-folder-books');if(row)row.scrollLeft=origin.horizontalScroll;
      (book||group)?.focus({preventScroll:true});
    });
  };
  const saveGroups = async (next:BookGroup[],removed?:string) => {
    await storage.saveBookGroups(next,removed);
    setBookGroups(next);
    if(removed){
      setBooks(rows=>rows.map(book=>book.groups?.includes(removed)?{...book,groups:book.groups.filter(id=>id!==removed)}:book));
    }
  };
  const closePanel = useCallback(() => {navigatePanel(recordReturn.current?'stats':null,'back');setSearchPrefill('');setEditSource(null);}, [navigatePanel]);
  const showBottomNavigation=prefs.showBottomNavigation!==false;
  const floating=showBottomNavigation&&prefs.floatingBottomBar===true;
  const updateCount=tab==='书架'&&prefs.shelfShowWaitUpCount&&shelfRemaining>0&&
    <span className="shelf-update-count" role="status" aria-label={`目录更新还剩 ${shelfRemaining} 本`}>({shelfRemaining})</span>;
  return <CoverNetworkContext.Provider value={{onlyWifi:prefs.coverConfig?.onlyWifi===true,connection:coverConnection}}><CoverSettingsContext.Provider value={{...defaultCover,...prefs.coverConfig,night:prefs.dark}}><div className={!showBottomNavigation?'app main-nav-hidden':floating?'app main-nav-floating':'app'}>
    <Welcome ready={ready} prefs={prefs} error={ready ? '' : toast} />
    <header className="toolbar">
      {!showBottomNavigation&&<button type="button" className="icon-button main-page-trigger" aria-label="切换主页面"
        title="切换主页面" aria-haspopup="dialog" onClick={event=>{
          event.currentTarget.focus({preventScroll:true});setMenu(false);setExploreGroupsOpen(false);navigatePanel('mainPages');
        }}><LegadoIcon name="ic_menu"/></button>}
      {tab === '书架' && prefs.shelfGroupStyle==='tabs' ?
        <div ref={shelfTabs} className="shelf-tabs" role="tablist" aria-label="书架分组">{shelfGroups.map(name =>
          <button key={name} role="tab" aria-selected={currentTabGroup===name} className={currentTabGroup===name?'selected':''}
            onClick={()=>chooseShelfGroup(name)}>{groupName(name)}</button>)}</div>
        : tab==='发现'?<label className="source-toolbar-search explore-toolbar-search"><input aria-label="搜索发现" placeholder="搜索" value={exploreQuery} onChange={e=>setExploreQuery(e.target.value)}/></label>:<h1 className={tab==='书架'&&prefs.shelfGroupStyle==='folder'?'shelf-folder-title':undefined}>{tab==='书架'&&currentGroup!=='全部'?<button className="shelf-folder-back" aria-label="返回书架文件夹" onClick={returnToFolders}><ArrowLeft size={22}/><span>{groupName(currentGroup)}</span></button>:tab}{updateCount}</h1>}
      {prefs.shelfGroupStyle==='tabs'&&updateCount}
      <div className="toolbar-actions">{tab==='订阅'&&<IconButton label="文章收藏" onClick={()=>{setMenu(false);openPanel('rssFavorites');}}><Star/></IconButton>}
        {tab==='书架'&&showGroupMenu&&<ShelfGroupMenu groups={shelfGroups} extraGroups={extraGroups}
          current={currentGroup} groupName={groupName} choose={chooseShelfGroup} dismissRef={groupMenuDismiss}/>}
        {tab==='书架'&&<ShelfSearchButton ref={shelfSearchButton} searchFirst={prefs.shelfSearchFirst!==false}
          filtering={shelfFiltering} onSearch={searchFromShelf} onToggleFilter={toggleShelfFilter}/>}
        <IconButton label={tab==='发现'?'发现分组':'更多选项'} onClick={() => tab==='发现'?setExploreGroupsOpen(!exploreGroupsOpen):setMenu(!menu)}><LegadoIcon name={tab==='发现'?'ic_groups':'ic_more_vert'} /></IconButton>{tab==='发现'&&<IconButton label="书源管理" onClick={()=>{setEditSource(null);openPanel('sources');}}><LegadoIcon name="ic_settings"/></IconButton>}</div>{tab==='发现'&&exploreGroupsOpen&&<><button className="source-panel-dismiss" aria-label="关闭发现分组" onClick={()=>setExploreGroupsOpen(false)}/><div className="source-popup">{['',...new Set(sources.flatMap(sourceGroups))].map(name=><button key={name} onClick={()=>{setExploreGroup(name);setExploreGroupsOpen(false);}}>{name||'全部'}</button>)}</div></>}
      {menu && <><button className="menu-dismiss" aria-label="关闭菜单" onClick={() => setMenu(false)} /><div className="overflow-menu">{tab === '书架' ? <><button disabled={!!shelfRemaining||!!busy} onClick={() => { setMenu(false); updateBooks(); }}>更新目录</button><button onClick={localImport}>添加本地</button><button onClick={() => { openPanel('localFolder'); setMenu(false); }}>本地目录导入</button><button onClick={() => { openPanel('localZip'); setMenu(false); }}>本地 ZIP 导入</button><button onClick={() => { openPanel('filenameRule'); setMenu(false); }}>文件名解析规则</button><button onClick={() => { openPanel('remoteBooks'); setMenu(false); }}>远程书籍</button><button onClick={() => { openPanel('library'); setMenu(false); }}>书架管理</button><button onClick={() => { openPanel('groups'); setMenu(false); }}>分组管理</button><button onClick={() => { navigatePanel('layout'); setMenu(false); }}>书架布局</button><button onClick={() => { openPanel('backup'); setMenu(false); }}>导出书架 / 导入书架</button></> : tab === '订阅' ? <><button onClick={() => { setRssAdd(true); setMenu(false); }}>添加订阅</button><button onClick={openRssManager}>订阅源管理</button><button onClick={()=>showHistory()}>阅读历史</button></> : <><button onClick={() => { openPanel('sources'); setMenu(false); }}>书源管理</button><button onClick={() => { openPanel('theme'); setMenu(false); }}>主题设置</button></>}</div></>}
    </header>
    {tab==='书架'&&shelfFiltering&&<ShelfFilterBar value={filter} onChange={setFilter} onSearch={searchFromShelf} onClose={closeShelfFilter}
      group={temporaryGroup===null?undefined:groupName(temporaryGroup)}/>}
    {tab==='书架'&&(prefs.shelfShowRecentReading||prefs.showShelfStatus)&&
      <ShelfHeader books={books} prefs={prefs} filter={filter} setFilter={setFilter} filtering={shelfFiltering} open={openBook} detail={book=>setDetail(book.id)}/>}
    <div key={mainFrame} className={fastScroll?'fast-scroll-frame':'main-slot'}>
    <main ref={shelfMain} id="main-content" className="main-content" aria-label={showBottomNavigation?undefined:tab}>
      {tab === '书架' && <>
        {folderRoot&&<ShelfFolders books={books} groups={bookGroups} prefs={prefs} orientation={orientation} filter={filter} open={openFolder} read={(book,id)=>void openBook(book,undefined,id)}/>}
        {visible.length ? <Bookshelf key={currentGroup} books={visible} prefs={shelfPrefs} sort={groupSort}
          foreground={!panel&&!readingBook&&!selectedBook} open={openBook} detail={book=>setDetail(book.id)} reorder={reorderBooks}/> : <div className="legado-empty">{filter?'没有匹配的书籍':currentGroup!=='全部'?'此分组暂无书籍':'书架还空着，先去搜索书籍或从发现里添加吧!'}</div>}
      </>}
      {tab === '发现' && <ExplorePage sources={sources} query={exploreQuery} group={exploreGroup} browse={(source,url)=>{setSearchTarget(source);setExploreUrl(url);openPanel('search');}} login={setSourceSettings} search={source=>{setSearchTarget(source);setExploreUrl(undefined);openPanel('search');}} edit={source=>{setEditSource(source);openPanel('sources');}} save={async source=>{await storage.saveSources([source]);await refresh();}} notify={notify}/>}
      {tab === '订阅' && <div className="rss-page">{rssAdd && <form className="input-row" onSubmit={e => { e.preventDefault(); void loadFeed(feedUrl, true); }}><input required type="url" aria-label="订阅地址" placeholder="输入 RSS / Atom 地址" value={feedUrl} onChange={e => setFeedUrl(e.target.value)} /><button className="primary" disabled={!!busy||feedLoading}>添加</button><button type="button" onClick={() => {stopFeed();setRssAdd(false);}}>取消</button></form>}
        <RssSourceList feeds={feeds} group={currentRssGroup} groups={enabledFeedGroups} choose={chooseRssGroup} open={loadFeed} search={url=>{stopFeed();setRssSearchSource(url);}} busy={!!busy}/>
        {feedLoading&&<div className="favorite-controls"><span role="status">正在获取订阅</span><button className="outlined" onClick={stopFeed}>停止加载</button></div>}
        {feedError&&<p className="page-pad" role="alert">{feedError}</p>}
        {feedNotice&&<p className="page-pad" role="status">{feedNotice}</p>}
        {!feedLoading&&feedRetry&&<div className="favorite-controls"><button className="outlined" onClick={()=>void loadFeed(feedRetry.url,feedRetry.add,feedRetry.next,feedRetry.category)}>重新加载{feedRetry.next?'下一页':''}</button></div>}
        {feedCategories&&<div className="rss-category-controls"><label>文章分类<select aria-label="文章分类" value={feedCategories.selected} onChange={e=>void loadFeed(feedCategories.sourceUrl,false,false,e.target.value)}>{feedCategories.items.map((row,index)=><option key={row.url} value={row.url}>{row.name}{feedCategories.items.filter(v=>v.name===row.name).length>1?`（${index+1}）`:''}</option>)}</select></label><button className="outlined" onClick={()=>void loadFeed(feedCategories.sourceUrl)}>刷新分类</button></div>}
        {loadedVisible&&loadedFeed&&<div className="favorite-controls"><strong>{loadedFeed.sourceName}</strong><span>{feedArticles.length} 篇文章</span><button onClick={()=>showHistory(loadedFeed)}>本来源历史</button></div>}
        {loadedVisible&&<RssArticleList articles={feedArticles} feed={feeds.find(feed=>feed.url===loadedFeed?.sourceUrl)} open={openArticle}/>}
        {loadedVisible&&loadedFeed&&feedNext&&!feedRetry&&<div className="favorite-controls"><button className="outlined" disabled={feedLoading} onClick={()=>void loadFeed(loadedFeed.sourceUrl,false,true)}>加载下一页</button></div>}
      </div>}
      {tab === '我的' && <div className="my-page preference-list">
        <button className="setting-row" onClick={() => openPanel('sources')}><LegadoIcon name="ic_cfg_source" /><span>书源管理<small>新建、编辑、导入、导出书源</small></span></button>
        <button className="setting-row" onClick={() => openPanel('txtRules')}><LegadoIcon name="ic_cfg_source" /><span>TXT目录规则<small>配置TXT目录规则</small></span></button>
        <button className="setting-row" onClick={() => openPanel('replace')}><LegadoIcon name="ic_cfg_replace" /><span>净化替换<small>替换正文和标题内容</small></span></button>
        <button className="setting-row" onClick={() => openPanel('dictRules')}><LegadoIcon name="ic_translate"/><span>词典规则<small>配置词典规则</small></span></button>
        <button className="setting-row" onClick={()=>openPanel('httpTts')}><LegadoIcon name="ic_volume_up"/><span>HTTP朗读规则<small>查看与管理订阅定义</small></span></button>
        <label className="setting-row"><LegadoIcon name="ic_cfg_theme"/><span>主题模式</span><select aria-label="主题模式" value={prefs.themeMode||(prefs.dark?'night':'day')} onChange={e=>{const mode=e.target.value as Settings['themeMode'];savePrefs({...prefs,themeMode:mode,dark:mode==='night'||(mode==='system'&&matchMedia('(prefers-color-scheme: dark)').matches)});}}><option value="system">跟随系统</option><option value="day">白天</option><option value="night">夜间</option><option value="eink">墨水屏</option></select></label>
        <h3 className="preference-category">设置</h3>
        <button className="setting-row" onClick={() => openPanel('backup')}><LegadoIcon name="ic_cfg_backup" /><span>备份与恢复<small>备份和恢复本地书库</small></span></button>
        <button className="setting-row" onClick={() => openPanel('theme')}><LegadoIcon name="ic_cfg_theme" /><span>主题设置<small>主题颜色、导航栏、底栏图集、启动界面样式</small></span></button>
        <button className="setting-row" onClick={() => openPanel('main')}><LegadoIcon name="ic_cfg_other" /><span>主界面设置<small>底栏顺序、图标与标签，显示入口、快速滚动条与启动设置</small></span></button>
        <button className="setting-row" onClick={() => openPanel('settings')}><LegadoIcon name="ic_cfg_other" /><span>阅读设置<small>字体、排版与翻页</small></span></button>
        <h3 className="preference-category">其他</h3>
        <button className="setting-row" onClick={() => openPanel('bookmarks')}><LegadoIcon name="ic_bookmark" /><span>书签<small>所有书签</small></span></button>
        <button className="setting-row" onClick={() => openPanel('stats')}><LegadoIcon name="ic_history" /><span>阅读记录<small>记录阅读时长</small></span></button>
        <button className="setting-row" onClick={()=>openPanel('localFolder')}><LegadoIcon name="ic_folder_outline" /><span>文件管理<small>扫描目录并导入本地书籍</small></span></button>
        <button className="setting-row" onClick={()=>openPanel('localZip')}><LegadoIcon name="ic_folder_outline" /><span>本地 ZIP 导入<small>选择压缩包内的 TXT 与文字 EPUB</small></span></button>
        <button className="setting-row" onClick={() => openPanel('about')}><LegadoIcon name="ic_cfg_about" /><span>关于</span></button>
      </div>}
    </main>
    {fastScroll&&<FastScroller page={fastScroll} container={shelfMain}/>}
    </div>
    {showBottomNavigation&&<MainNavigationBar tabs={tabs} tab={tab} floating={floating} labels={prefs.navigationLabels} icons={displayNavigationIcons(prefs)} onSelect={name=>{setTab(name);setMenu(false);}}/>}
    {panel==='mainPages'&&<MainPagePicker tabs={tabs} tab={tab} close={()=>navigatePanel(null)}
      onSelect={name=>{setTab(name);navigatePanel(null);}}/>}
    {panel === 'groups' && <Modal title="分组管理" bodyClassName="group-manager-body" close={closePanel}><GroupManager groups={bookGroups} save={saveGroups}/></Modal>}
    {panel === 'library' && <Modal title="书架管理" close={closePanel} bodyClassName="library-body">
      <LibraryManager books={books} sources={sources} groups={bookGroups} saveGroups={saveGroups} prefs={prefs} savePrefs={savePrefs} detail={setDetail} initialGroup={currentGroup} save={saveBook}
        remove={async ids => { await storage.removeBooks(ids); await refresh(); }}
        updateCatalogs={async(selected,signal,onProgress)=>{
          const result=await refreshLibraryCatalogs(selected,sources,signal,onProgress);
          await refresh();
          return result;
        }}
        updateCovers={async(action,selected,signal,onProgress)=>{
          const result=await updateNetworkCovers(action,selected,prefs,signal,onProgress);
          if(result.changed||result.skipped)await refresh();
          return result;
        }}/>
    </Modal>}
    {panel === 'replace' && <Modal title="净化替换" close={closePanel}><ReplaceManager notify={notify} /></Modal>}
    {panel === 'txtRules' && <Modal title="TXT目录规则" close={closePanel} toolbarId="txt-rule-toolbar"><TxtTocManager notify={notify}/></Modal>}
    {panel === 'httpTts' && <HttpTtsManager close={closePanel} notify={notify}/>}
    {panel === 'dictRules' && <DictionaryManager close={closePanel} notify={notify}/>}
    {panel === 'theme' && <Modal title="主题设置" close={closePanel}><ThemeSettings prefs={prefs} save={savePrefs} savePacks={savePacks} welcome={()=>openPanel('welcome')} notify={notify}/></Modal>}
    {panel === 'welcome' && <Modal title="启动界面样式" close={() => navigatePanel('theme','back')}><WelcomeSettings prefs={prefs} save={savePrefs} notify={notify} /></Modal>}
    {panel === 'layout' && <BookshelfSettings prefs={prefs} orientation={orientation} save={savePrefs} close={closePanel}/>}
    {panel === 'backup' && <BackupPage close={closePanel} notify={notify} refresh={refresh}/>}
    {panel === 'filenameRule' && <FilenameRuleSettings close={closePanel} notify={notify}/>}
    {panel === 'localFolder' && <LocalFolderImport books={books} close={closePanel} refresh={refresh} notify={notify}/>}
    {panel === 'localZip' && <LocalZipImport books={books} close={closePanel} refresh={refresh} notify={notify}/>}
    {panel === 'remoteBooks' && <RemoteBooks books={books} close={closePanel} refresh={refresh} notify={notify}/>}
    {panel === 'bookmarks' && <Modal title="书签" close={closePanel}><BookmarkList books={books} detached={detachedBookmarks} saveGlobal={async(record,change)=>{await storage.editLibraryBookmark(record,change);await refresh();}} save={saveBook} jump={openBook} notify={notify}/></Modal>}
    {panel === 'sources' && <Modal title="书源管理" close={closePanel} wide toolbarId="source-toolbar"><SourceManager initialEditor={editSource} sources={sources} books={books} refresh={refresh} notify={notify} login={setSourceSettings} search={setSourceSearch} /></Modal>}
    {panel === 'search' && <Modal title="搜索" close={closePanel} wide toolbarId="search-toolbar"><BookSearch sources={sources} books={books} records={records} onAdded={()=>void refresh()} target={searchTarget} exploreUrl={exploreUrl} prefill={searchTarget?'':searchPrefill} manage={()=>openPanel('sources')} choose={addResult} open={book=>{if(!recordReturn.current)navigatePanel(null);void openBook(book);}} notify={notify}/></Modal>}
    {sourceSearch && <Modal title="搜索" close={() => setSourceSearch(null)} wide toolbarId="source-search-toolbar"><BookSearch sources={sources} books={books} records={records} onAdded={()=>void refresh()} target={sourceSearch} toolbarId="source-search-toolbar" manage={() => setSourceSearch(null)} choose={addResult} open={openBook} notify={notify} /></Modal>}
    {panel === 'settings' && <Modal title="阅读设置" close={closePanel}><ReaderSettings prefs={prefs} save={savePrefs} /></Modal>}
    {panel === 'main' && <Modal title="主界面设置" bodyClassName="main-navigation-body" close={closePanel}><MainNavigationSettings prefs={prefs} save={savePrefs}/></Modal>}
    {panel === 'stats' && <ReadingRecords removeSelected={async keys=>{const result=await storage.deleteSelectedReadingRecords(keys);setBooks(result.books);setRecords(result.records);return result.count;}} editBook={async(key,display)=>{const result=await storage.editBookReadingRecords(key,display);setBooks(result.books);setRecords(result.records);return result;}} open={openRecord} returnView={recordReturn.current} records={records} books={books} prefs={prefs} save={savePrefs} clear={async()=>{const count=await storage.clearReadingRecords();setRecords([]);return count;}} removeBook={async key=>{const result=await storage.deleteBookReadingRecords(key);setBooks(result.books);setRecords(result.records);return result.count;}} close={()=>{recordReturn.current=undefined;closePanel();}}/>}
    {panel === 'about' && <Modal title="关于阅读" close={closePanel}><div className="about"><img className="about-icon" src="/legado/app-icon.svg" alt="阅读" /><h2>阅读</h2><p>{VERSION}</p><p>基于 Tauri 的独立阅读应用，界面与资源移植自 Legado。</p><p>书库保存在本机，建议定期导出备份。</p><a href="https://github.com/suixincrazy/legado-tauri" target="_blank" rel="noreferrer">项目源码</a><p className="subtle">GPL-3.0-or-later · 致谢 LegadoTeam/legado 与 HapeLee/legado-with-MD3</p></div></Modal>}
    {selectedBook && <BookDetails records={records} prefs={prefs} setRecording={async enabled=>{const current=await storage.setBookReadingRecord(selectedBook.id,enabled);setBooks(books=>books.map(book=>book.id===current.id?current:book));}} key={selectedBook.id} book={selectedBook} sources={sources} groups={assignableGroups} inShelf={books.some(book=>book.id===selectedBook.id)} notify={notify} login={setSourceSettings} close={() => {setDetail(null);setPreviewBook(null);}} save={async book=>{if(books.some(item=>item.id===book.id))await saveBook(book);else setPreviewBook(book);}} add={()=>task("正在加入书架",async()=>{await saveBook(selectedBook);setDetail(selectedBook.id);setPreviewBook(null);})} open={() => openBook(selectedBook)} remove={() => task('删除书籍', async () => { await storage.removeBooks([selectedBook.id]); setDetail(null);setPreviewBook(null); const [b,r,d]=await Promise.all([storage.all<Book>('books'),storage.all<ReadingRecord>('records'),storage.preference<DetachedBookmark[]>('detachedBookmarks',[])]); setBooks(b);setRecords(r);setDetachedBookmarks(d); })} cache={() => task('正在缓存章节', async () => { const source = sources.find(s => s.bookSourceUrl === selectedBook.sourceUrl); if (!source) throw new Error('书源不存在'); const book = { ...selectedBook, chapters: selectedBook.chapters.map(c => ({ ...c })) }; await saveBook(book);setDetail(book.id);setPreviewBook(null);let count = 0; for (const chapter of book.chapters) { if (chapter.content === undefined) { Object.assign(chapter,withChapterContent(chapter,await loadChapter(chapter, source, book),(await storage.settings()).tocCountWords)); count++; await saveBook({ ...book, chapters: [...book.chapters] }); setBusy(`已缓存 ${count} 章`); } } notify('全部章节已缓存'); })} />}
    {sourceSettings && <Modal title={`书源设置 · ${sourceSettings.bookSourceName}`} close={() => setSourceSettings(null)}><SourceSettings source={sourceSettings} done={() => setSourceSettings(null)} notify={notify} /></Modal>}
    {panel==='rssSources'&&<RssSourceManager feeds={feeds} changed={async ids=>{if(feeds.some(f=>ids.includes(f.id)&&(f.url===loadedFeed?.sourceUrl||f.url===feedCategories?.sourceUrl)))clearLoadedFeed();await refresh();}} close={closePanel} notify={notify}/>}
    {rssSearchSource&&tab==='订阅'&&!panel&&<RssRemoteSearch feeds={feeds} initialSourceUrl={rssSearchSource} close={()=>setRssSearchSource(null)} open={openArticle} paused={!!activeArticle||!!historyScope} bodyUpdate={activeArticle}/>}
    {historyScope&&<RssHistory scope={historyScope} select={setHistoryScope} revision={historyRevision} enabled={prefs.rssHistoryEnabled!==false} toggle={rssHistoryEnabled=>savePrefs({...prefs,rssHistoryEnabled})} open={openArticle} close={closeHistory} notify={notify}/>}
    {(panel==='rssFavorites'||activeArticle)&&<RssArticleViews feeds={feeds} bodyLoaded={articleBodyLoaded} fromHistory={!!historyScope} list={panel==='rssFavorites'} article={activeArticle} open={openArticle} closeList={closePanel} notify={notify} history={()=>activeArticle&&showHistory(activeArticle)}/>}
    {readingBook && <Reader backLabel={recordReturn.current?'返回阅读记录':`返回${tab}`} book={readingBook} sources={sources} source={sources.find(s => s.bookSourceUrl === readingBook.sourceUrl)} prefs={prefs} savePrefs={savePrefs} saveCountWords={async value=>{const next={...await storage.settings(),tocCountWords:value};await storage.put('settings','reader',next);setPrefs(next);}} saveUseReplace={async value=>{const next={...await storage.settings(),tocUiUseReplace:value};await storage.put('settings','reader',next);setPrefs(next);}} save={saveBook} close={()=>void closeReader().catch(error=>notify(String(error)))} notify={notify} />}
    {pendingCloud&&<Modal title="发现云端阅读进度" close={()=>setPendingCloud(null)} page={false} centered><p>{pendingCloud.book.name} · {pendingCloud.progress.durChapterTitle||`第 ${pendingCloud.progress.durChapterIndex+1} 章`}</p><div className="source-actions">{[false,true].map(apply=><button key={String(apply)} onClick={()=>task('打开书籍',async()=>{const book=apply?applyBookProgress(pendingCloud.book,pendingCloud.progress):pendingCloud.book;await storage.put('settings','webdavProgressSynced:'+book.id,pendingCloud.progress.durChapterTime);await saveBook({...book,lastRead:Date.now()});setPendingCloud(null);setReader(book.id);setDetail(null);setPreviewBook(null);navigatePanel(null);})}>{apply?'同步云端进度':'保留本地进度'}</button>)}</div></Modal>}
    {busy && <div className="busy" role="status"><span className="spinner" />{busy}</div>}{toast && <div className="toast" role="alert" onClick={() => setToast('')}>{toast}</div>}
  </div></CoverSettingsContext.Provider></CoverNetworkContext.Provider>;
}

function Reader({ book, source, sources, prefs, savePrefs, saveCountWords, saveUseReplace, save, close, notify,backLabel }: { backLabel:string;book: Book; source?: Source; sources:Source[]; prefs: Settings; savePrefs: (prefs: Settings) => void; saveCountWords:(value:boolean)=>Promise<void>; saveUseReplace:(value:boolean)=>Promise<void>; save: (book: Book) => Promise<void>; close: () => void; notify: (text: string) => void }) {
  const [controls, setControls] = useState(true); const [drawer, setDrawer] = useState<'toc' | 'bookmarks' | 'settings' | 'style' | 'search' | 'highlights' | null>(null);
  const [replaceOpen,setReplaceOpen]=useState(false),[readerDialog,setReaderDialog]=useState<'change'|'cache'|'txtRules'|null>(null),[cacheFrom,setCacheFrom]=useState(''),[cacheTo,setCacheTo]=useState('');
  const cacheCancelled=useRef(false);
  const [menuConfig,setMenuConfig]=useState(()=>normalizeReaderMenu(null)),[menuConfigOpen,setMenuConfigOpen]=useState(false),[moreMenu,setMoreMenu]=useState(false);
  useEffect(()=>{storage.preference('readerMenuConfig',null).then(value=>setMenuConfig(normalizeReaderMenu(value))).catch(error=>notify(String(error)));},[notify]);
  const saveMenuConfig=(value:MenuConfig)=>{setMenuConfig(value);void storage.put('settings','readerMenuConfig',value).catch(error=>notify(String(error)));};
  const [autoPage, setAutoPage] = useState(false), [contentQuery, setContentQuery] = useState(''), [reverseToc,setReverseToc] = useState(false);
  const [searchOrigin,setSearchOrigin]=useState<ReaderSearchOrigin>({chapter:book.chapter,position:0});
  const [searchHit,setSearchHit]=useState<ReaderSearchResult|null>(null),findRequest=useRef<ReaderSearchResult|null>(null);
  const [content, setContent] = useState(''); const [error, setError] = useState(''); const [loading, setLoading] = useState(false);
  const [displayTitle, setDisplayTitle] = useState('');
  const [dictWord,setDictWord]=useState('');
  const [newMark,setNewMark]=useState<Bookmark|null>(null);
  const [deletePageMarks,setDeletePageMarks]=useState<Bookmark[]|null>(null),[pageMarked,setPageMarked]=useState(false);
  const bookmarkPending=useRef(false),touchSlop=useRef(8*(window.devicePixelRatio||1));
  const [contentEditor,setContentEditor]=useState(false),[effectiveRules,setEffectiveRules]=useState<ReplaceRule[]>([]),[sameTitleRemoved,setSameTitleRemoved]=useState(false),[readerExtra,setReaderExtra]=useState<'pageAnim'|'effective'|null>(null),[readerBusy,setReaderBusy]=useState('');
  const [highlightRules,setHighlightRules]=useState<HighlightRule[]>([]),[ruleRanges,setRuleRanges]=useState<HighlightRange[]>([]),[highlightManager,setHighlightManager]=useState(false),[initialHighlightRule,setInitialHighlightRule]=useState<HighlightRule|undefined>(),[activeHighlight,setActiveHighlight]=useState<number|null>(null),[readMenu,setReadMenu]=useState(false);
  const renderedTitle=displayTitle||book.chapters[book.chapter]?.title||'',titleLength=renderedTitle.length+1,paragraphs=readingParagraphs(content,titleLength),renderedText=renderedTitle+'\n'+paragraphs.map(item=>item.text).join('\n');
  const searchRange=useMemo(()=>searchHit&&searchHit.bookId===book.id&&searchHit.chapter===book.chapter&&(!searchHit.chapterUrl||searchHit.chapterUrl===book.chapters[book.chapter]?.url)?resolveSearchAnchor(searchHit.anchor,renderedText,titleLength,prefs.titleAlign==='hidden'):null,[searchHit,book.id,book.chapter,book.chapters,renderedText,titleLength,prefs.titleAlign]);
  useEffect(()=>{storage.preference<HighlightRule[]>('highlightRules',[]).then(setHighlightRules).catch(error=>notify(String(error)));},[highlightManager,notify]);
  useEffect(()=>{let alive=true;applyHighlightRules(renderedText,scopedHighlightRules(highlightRules,book),titleLength).then(ranges=>{if(alive)setRuleRanges(ranges);}).catch(error=>{if(alive){setRuleRanges([]);notify(String(error));}});return()=>{alive=false;};},[renderedText,highlightRules,book.name,book.sourceUrl,titleLength,notify]);
  useEffect(()=>{if(!readMenu)return;const back=(event:Event)=>{event.preventDefault();event.stopImmediatePropagation();setReadMenu(false);};window.addEventListener('legado-back',back,true);return()=>window.removeEventListener('legado-back',back,true);},[readMenu]);
  const aloud=useReadAloud(notify);const [aloudOpen,setAloudOpen]=useState(false);
  const [pageInfo, setPageInfo] = useState({ current: 1, total: 1 });
  const viewport = useRef<HTMLDivElement>(null); const bookRef = useRef(book); bookRef.current = book;
  useEffect(()=>{const loaded=(event:Event)=>{const next=(event as CustomEvent<{book:Book}>).detail.book;if(next.id===bookRef.current.id)bookRef.current=next;};window.addEventListener('legado-speech-chapter',loaded);return()=>window.removeEventListener('legado-speech-chapter',loaded);},[]);
  const offset = useRef(book.offset); const prefsRef = useRef(prefs); prefsRef.current = prefs;
  const restorePending = useRef(true); const stopReadingTime=useRef<(()=>void)|null>(null);
  const pendingPosition=useRef<{chapter:number;position:number}|null>(null);
  const [retry, setRetry] = useState(0); const chapter = book.chapters[book.chapter];
  const catalog=readingCatalog(book);
  const swiped = useRef(false);
  const positionRef=useRef({title:renderedTitle,paragraphs,prefs,content});positionRef.current={title:renderedTitle,paragraphs,prefs,content};
  const readingProgress=useCallback((current:Book)=>{
    const next={...current,lastRead:Date.now()};
    // Text can already be visible while a resize is still restoring the precise position.
    if(positionRef.current.content)delete next.hasNewChapters;
    return next;
  },[]);
  const persist = useCallback(async () => {
    if(bookmarkPending.current)return bookRef.current;
    const speech=await speechCommand('status');if(speech.bookId===bookRef.current.id&&speech.queueId&&['playing','loading'].includes(speech.state))return bookRef.current;
    const current=bookRef.current,view=positionRef.current;
    const next=readingProgress(current);
    next.offset=offset.current;
    if(viewport.current&&!restorePending.current){
      next.syncPosition={chapter:current.chapter,position:toLegacyPosition(visibleTextPosition(viewport.current),view.title,view.paragraphs,view.prefs.textIndent,view.prefs.titleAlign!=='hidden')};
    }
    await save(next);bookRef.current=next;return next;
  }, [save,readingProgress]);
  const [cloudProgress,setCloudProgress]=useState<CloudProgress|null>(null);
  useEffect(()=>{
    const check=()=>{if(!document.hidden)void newerBookProgress(bookRef.current,true).then(setCloudProgress).catch(error=>notify(`检查云端进度失败：${error}`));};
    const leave=()=>{if(document.hidden)void persist().then(uploadBookProgress).catch(error=>notify(`上传阅读进度失败：${error}`));else check();};
    document.addEventListener('visibilitychange',leave);window.addEventListener('online',check);
    return()=>{document.removeEventListener('visibilitychange',leave);window.removeEventListener('online',check);};
  },[persist,notify]);
  useEffect(()=>{
    const apply=()=>readerScreen(document.hidden?undefined:prefsRef.current).then(slop=>{if(slop)touchSlop.current=slop;}).catch(error=>notify(String(error)));
    void apply();document.addEventListener('visibilitychange',apply);
    return()=>{document.removeEventListener('visibilitychange',apply);void readerScreen().catch(error=>notify(String(error)));};
  },[prefs.keepScreenOn,prefs.brightness,prefs.screenOrientation,prefs.showBrightnessView,notify]);
  useEffect(()=>{
    if(!prefs.fontData)return;
    let alive=true;const face=new FontFace('LegadoReadFont',`url(${JSON.stringify(prefs.fontData)})`);
    face.load().then(font=>{if(alive){document.fonts.add(font);setRetry(value=>value+1);}}).catch(error=>notify(`字体加载失败：${error}`));
    return()=>{alive=false;document.fonts.delete(face);};
  },[prefs.fontData,notify]);
  useEffect(() => {
    let alive = true; const selected = bookRef.current; const selectedChapter = selected.chapters[selected.chapter];
    setError(''); setContent(''); setLoading(true); restorePending.current = true; offset.current = selected.offset;
    const load = async () => {
      if (!selectedChapter) throw new Error('此书没有章节');
      if (selectedChapter.content !== undefined) return selectedChapter.content;
      if (!source) throw new Error('该章节尚未缓存，请恢复对应书源');
      const text = await loadChapter(selectedChapter, source, selected);
      if (alive) { const current = bookRef.current; await save({ ...current, chapters: current.chapters.map((c, i) => i === selected.chapter ? withChapterContent(c,text,prefsRef.current.tocCountWords) : c) }); }
      return text;
    };
    load().then(async text => {
      const result=await processReaderContent(text,selected,selectedChapter,await storage.preference<ReplaceRule[]>('replaceRules', []),prefs.chineseConversion,prefs.replaceEnableDefault);
      if(alive&&findRequest.current?.bookId===selected.id&&findRequest.current.chapter===selected.chapter){
        const hit=findRequest.current,doc=searchDocument(result.title||selectedChapter.title,result.content),range=resolveSearchAnchor(hit.anchor,doc.text,doc.titleLength,prefs.titleAlign==='hidden');
        findRequest.current=null;
        if(range&&(!hit.chapterUrl||selectedChapter.url===hit.chapterUrl)){pendingPosition.current={chapter:hit.chapter,position:range.start};setSearchHit(hit);}
        else{setSearchHit(null);notify('正文已变化，无法确定匹配位置，请重新搜索');}
      }
      if (alive) { setContent(result.content);setDisplayTitle(result.title);setSameTitleRemoved(result.sameTitleRemoved);setEffectiveRules(result.effectiveRules);if(result.failedRules.length)notify(`净化规则执行失败，已跳过 ${result.failedRules.length} 条`); }
    }).catch(e => { if (alive) setError(e instanceof Error ? e.message : String(e)); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [book.id, book.chapter, retry, source, save, prefs.chineseConversion,prefs.replaceEnableDefault,book.useReplaceRule,book.reSegment]);
  useEffect(() => {
    if (!content) return;
    const node = viewport.current; if (!node) return;
    const restore = () => {
      const article=node.querySelector<HTMLElement>('.chapter-body');if(!article)return;
      layoutPages(node,article,prefs.pageMode==='pages');
      const legacy=legacyTextPosition(bookRef.current,renderedTitle,paragraphs);
      if(legacy!==null&&!pendingPosition.current)pendingPosition.current={chapter:book.chapter,position:legacy};
      if(pendingPosition.current?.chapter===book.chapter&&revealTextPosition(node,pendingPosition.current.position,prefs.pageMode==='pages')){
        pendingPosition.current=null;
        if(prefs.pageMode==='pages'){const info=pagination(node,node.querySelector('.chapter-body')!);setPageInfo(info);offset.current=(info.current-1)/Math.max(1,info.total-1);}
        else offset.current=node.scrollTop/Math.max(1,node.scrollHeight-node.clientHeight);
        if(legacy!==null){const restored={...bookRef.current,offset:offset.current,legacyPosition:undefined};bookRef.current=restored;void save(restored).catch(error=>notify(String(error)));}
      }
      else if (prefs.pageMode === 'pages') { const { total, stride } = pagination(node, node.querySelector('.chapter-body')!); node.scrollLeft = Math.round(offset.current * (total - 1)) * stride; setPageInfo(pagination(node, node.querySelector('.chapter-body')!)); }
      else {node.scrollTop=offset.current*Math.max(0,node.scrollHeight-node.clientHeight);setPageInfo({current:Math.floor(node.scrollTop/Math.max(1,node.clientHeight))+1,total:Math.max(1,Math.ceil(node.scrollHeight/Math.max(1,node.clientHeight)))});}
      restorePending.current = false;
    };
    restorePending.current = true; let frame = requestAnimationFrame(restore); const observer = new ResizeObserver(() => { restorePending.current = true; cancelAnimationFrame(frame); frame=requestAnimationFrame(restore); }); observer.observe(node);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  }, [content, displayTitle, prefs.fontSize, prefs.lineHeight, prefs.paragraphSpace, prefs.font, prefs.pageMode, prefs.twoPage,prefs.letterSpacing,prefs.titleSize,prefs.titleAlign,prefs.readerPaddingTop,prefs.readerPaddingBottom,prefs.readerPaddingLeft,prefs.readerPaddingRight,prefs.fontData,prefs.readBold,prefs.readThin,
    prefs.underlineMode,prefs.underlineWidth,prefs.underlineDistance,prefs.underlineBodyEnabled,prefs.underlineTitleEnabled]);
  useEffect(() => {
    const stop=trackReaderTime(bookRef.current,chapter?.title||'',prefs.readingRecordEnabled!==false,
      record=>{void storage.put('records',record.id,record).catch(e=>notify(String(e)));},
      ()=>{void persist().catch(e=>notify(String(e)));});
    stopReadingTime.current=stop;
    return ()=>{stop();stopReadingTime.current=null;};
  }, [book.id, book.chapter, book.name, book.readingRecordEnabled, chapter?.title, prefs.readingRecordEnabled, persist, notify]);
  const navigate = useCallback(async (index: number, position = 0,hit?:ReaderSearchResult) => {
    const current = bookRef.current;
    if (index < 0 || index >= current.chapters.length) { notify(index < 0 ? '已经是第一章' : '已经是最后一章'); return; }
    const speech=await speechCommand('status');if(speech.bookId===current.id&&speech.queueId)await speechCommand('stop');
    findRequest.current=hit??null;setSearchHit(null);
    offset.current = position;
    await save(readingProgress({...current,chapter:index,offset:position,legacyPosition:undefined})); if (index === current.chapter) setRetry(value => value + 1); setDrawer(null);
  }, [save, notify, readingProgress]);
  const openReaderSearch=(query?:string,position?:number)=>{
    setSearchOrigin(captureSearchOrigin(book.chapter,position??(viewport.current?visibleTextPosition(viewport.current):0),renderedText,titleLength));
    if(query!==undefined)setContentQuery(query);setDrawer('search');
  };
  const jumpSearch=async(hit:ReaderSearchResult)=>{
    const target=book.chapters[hit.chapter];if(hit.bookId!==book.id||target?.content===undefined||(hit.chapterUrl&&hit.chapterUrl!==target.url))throw new Error('章节已变化，请重新搜索');
    const doc=hit.chapter===book.chapter?{text:renderedText,titleLength}:await (async()=>{const processed=await processReaderContent(target.content!,book,target,await storage.preference<ReplaceRule[]>('replaceRules',[]),prefs.chineseConversion,prefs.replaceEnableDefault);return searchDocument(processed.title||target.title,processed.content);})();
    const range=resolveSearchAnchor(hit.anchor,doc.text,doc.titleLength,prefs.titleAlign==='hidden');if(!range)throw new Error('该匹配在当前阅读正文中无法确定位置，请调整替换选项后重搜');
    if(hit.chapter===book.chapter){
      const node=viewport.current;if(!node||!revealTextPosition(node,range.start,prefs.pageMode==='pages'))throw new Error('当前版式无法显示该匹配，请重新搜索');
      restorePending.current=false;onScroll();setSearchHit(hit);setControls(false);setDrawer(null);return;
    }
    pendingPosition.current=null;await navigate(hit.chapter,0,hit);setControls(false);
  };
  const jumpHighlight=async(mark:BookHighlight)=>{
    const index=mark.chapterUrl?book.chapters.findIndex(chapter=>chapter.url===mark.chapterUrl):mark.chapterIndex;
    const target=index>=0?index:mark.chapterIndex;
    pendingPosition.current={chapter:target,position:target===book.chapter?anchoredHighlight(renderedText,mark,titleLength)?.start??mark.chapterPos:mark.chapterPos};
    await navigate(target);
  };
  const turn = useCallback((direction: number) => {
    const node = viewport.current; if (!node) return;
    if (!node.querySelector('.chapter-body')) return;
    const order=readingCatalog(bookRef.current);
    if (prefsRef.current.pageMode === 'pages') {
      const { stride, current, total } = pagination(node, node.querySelector('.chapter-body')!);
      const next = (current - 1 + direction) * stride;
      if (current + direction > total) { navigate(order.at(order.chapter + 1)); return; }
      if (next < -2) { navigate(order.at(order.chapter - 1), 1); return; }
      const animation=prefsRef.current.pageAnimation;
      if(animation==='cover'||animation==='simulation'){const snapshot=node.cloneNode(true) as HTMLElement; snapshot.removeAttribute('id');snapshot.setAttribute('aria-hidden','true');snapshot.className+=' page-turn-snapshot';snapshot.style.cssText=`position:absolute;inset:0;pointer-events:none;margin:0;z-index:1;background:${getComputedStyle(node.closest('.reader')!).backgroundColor}`;snapshot.scrollLeft=node.scrollLeft;node.style.position='relative';node.parentElement?.appendChild(snapshot);snapshot.style.top=`${node.offsetTop}px`;snapshot.style.height=`${node.clientHeight}px`;snapshot.style.left=`${node.offsetLeft}px`;snapshot.style.width=`${node.clientWidth}px`;snapshot.scrollLeft=node.scrollLeft;node.scrollTo({left:next,behavior:'auto'});const effect=snapshot.animate(animation==='cover'?[{transform:'translateX(0)'},{transform:`translateX(${-direction*100}%)`}]:[{transform:'perspective(1600px) rotateY(0)',transformOrigin:direction>0?'left':'right',filter:'brightness(1)'},{transform:`perspective(1600px) rotateY(${direction>0?-90:90}deg)`,transformOrigin:direction>0?'left':'right',filter:'brightness(.65)'}],{duration:300,easing:'ease-out'});effect.onfinish=()=>snapshot.remove();}else node.scrollTo({left:next,behavior:animation==='slide'?'smooth':'auto'});
    } else {
      if (direction > 0 && node.scrollTop + node.clientHeight >= node.scrollHeight - 3) { navigate(order.at(order.chapter + 1)); return; }
      if (direction < 0 && node.scrollTop <= 1) { navigate(order.at(order.chapter - 1), 1); return; }
      node.scrollBy({ top: direction * node.clientHeight * 0.85, behavior: 'smooth' });
    }
  }, [navigate]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (drawer || document.querySelector('.reader [role=dialog]') || (event.target instanceof Element && event.target.matches('input,textarea,select'))) return; if (['ArrowRight', 'PageDown', 'ArrowDown', ' '].includes(event.key)) { event.preventDefault(); turn(1); } if (['ArrowLeft', 'PageUp', 'ArrowUp'].includes(event.key)) { event.preventDefault(); turn(-1); } if (event.key === 'Escape') { void persist().then(current=>{stopReadingTime.current?.();close();void uploadBookProgress(current).catch(error=>notify(`上传阅读进度失败：${error}`));}).catch(error=>notify(String(error))); } };
    document.addEventListener('keydown', key); let last = 0;
    const gamepad = setInterval(() => { if (document.hidden || drawer || document.querySelector('.reader [role=dialog]') || !navigator.getGamepads) return; const pad = Array.from(navigator.getGamepads()).find(Boolean); if (!pad || Date.now() - last < 350) return; if (pad.buttons[13]?.pressed || pad.buttons[15]?.pressed || pad.axes[1] > 0.6) { turn(1); last = Date.now(); } else if (pad.buttons[12]?.pressed || pad.buttons[14]?.pressed || pad.axes[1] < -0.6) { turn(-1); last = Date.now(); } }, 80);
    return () => { document.removeEventListener('keydown', key); clearInterval(gamepad); };
  }, [turn, drawer, persist, close]);
  useEffect(() => {
    if (newMark || deletePageMarks || !autoPage || drawer || replaceOpen || readerDialog || menuConfigOpen || loading || dictWord || highlightManager || activeHighlight!==null || contentEditor || readerExtra || aloudOpen) return;
    const timer=setInterval(()=>{if (!document.hidden) turn(1);},Math.max(2,prefs.autoPageSeconds)*1000);
    return ()=>clearInterval(timer);
  },[newMark,deletePageMarks,autoPage,drawer,replaceOpen,readerDialog,menuConfigOpen,loading,prefs.autoPageSeconds,turn,dictWord,highlightManager,activeHighlight,contentEditor,readerExtra,aloudOpen]);
  const onScroll = () => { if (restorePending.current) return; const node = viewport.current; if (!node) return; if (prefs.pageMode === 'pages') { const info = pagination(node, node.querySelector('.chapter-body')!); offset.current = (info.current - 1) / Math.max(1, info.total - 1); setPageInfo(info); } else {offset.current=node.scrollTop/Math.max(1,node.scrollHeight-node.clientHeight);setPageInfo({current:Math.floor(node.scrollTop/Math.max(1,node.clientHeight))+1,total:Math.max(1,Math.ceil(node.scrollHeight/Math.max(1,node.clientHeight)))});} offset.current = Math.max(0, Math.min(1, offset.current)); };
  const seekPage=(page:number)=>{const node=viewport.current,article=node?.querySelector<HTMLElement>('.chapter-body');if(!node||!article)return;restorePending.current=false;if(prefs.pageMode==='pages'){const info=pagination(node,article);node.scrollLeft=Math.min(info.total-1,Math.max(0,page))*info.stride;}else node.scrollTop=page*node.clientHeight;onScroll();void persist().catch(error=>notify(String(error)));};
  useEffect(()=>{
    const follow=(event:Event)=>{const {book:next,position}=(event as CustomEvent<{book:Book;position:number}>).detail;if(next.id!==bookRef.current.id)return;
      const same=next.chapter===bookRef.current.chapter;bookRef.current=next;
      if(same&&viewport.current&&!loading){revealTextPosition(viewport.current,position,prefsRef.current.pageMode==='pages');onScroll();}
      else pendingPosition.current={chapter:next.chapter,position};
    };
    window.addEventListener('legado-speech-position',follow);return()=>window.removeEventListener('legado-speech-position',follow);
  },[loading]);
  const startSpeech = async(start?:number,end?:number) => {
    setAloudOpen(true);setControls(false);
    if(start===undefined){start=viewport.current?visibleTextPosition(viewport.current):0;if(aloud.settings.readAloudStart==='sentence')start=sentenceStart(renderedText,start);}
    if(loading||error){notify('请等待当前正文加载完成后朗读');return;}
    if(end!==undefined)return aloud.start(book.id,book.name,speechChunks(renderedText,book.chapter,chapter.title,start,end));
    try{const queue=await speechBookQueue(bookRef.current,renderedText,start);return aloud.start(book.id,book.name,queue.chunks,queue);}catch(error){notify(String(error));}
  };
  const addBookmark = (start?:number,text?:string) => {
    if(loading||error||!chapter)return;
    const position=start??(viewport.current?visibleTextPosition(viewport.current):0);
    const excerpt=text??renderedText.slice(position,(viewport.current?visibleTextPosition(viewport.current,true):position)+1).trim();
    setNewMark(createBookmark(bookRef.current,offset.current,position,excerpt,renderedTitle,paragraphs,prefs));
  };
  const storePageMarks=async(next:Book,message:string)=>{
    try{await save(next);bookRef.current=next;notify(message);}catch(error){notify(String(error));}
    finally{bookmarkPending.current=false;setDeletePageMarks(null);}
  };
  const togglePageBookmark=()=>{
    const node=viewport.current;if(!node||bookmarkPending.current||loading||error||restorePending.current)return;
    const range=visiblePageTextRange(node);if(!range){notify('当前页没有可添加书签的正文');return;}
    const current=bookRef.current,marks=bookmarksOnPage(current,range,renderedTitle,paragraphs,prefs);
    bookmarkPending.current=true;
    if(marks.length>1){setDeletePageMarks(marks);return;}
    const next={...current,bookmarks:marks.length?current.bookmarks.filter(mark=>mark.created!==marks[0].created):
      [...current.bookmarks,createBookmark(current,offset.current,range.start,renderedText.slice(range.start,range.end).trim(),renderedTitle,paragraphs,prefs)]};
    void storePageMarks(next,marks.length?'书签已删除':'书签已添加');
  };
  const pullAllowed=!!prefs.pullToToggleBookmark&&!autoPage&&!loading&&!error&&!newMark&&!deletePageMarks&&!drawer&&!dictWord&&!highlightManager&&!aloudOpen&&!contentEditor&&!readerExtra&&!readerDialog&&!replaceOpen&&!menuConfigOpen&&!readMenu&&!cloudProgress&&activeHighlight===null;
  const pullRef=useRef({allowed:pullAllowed,toggle:togglePageBookmark,turn});
  pullRef.current={allowed:pullAllowed,toggle:togglePageBookmark,turn};
  useEffect(()=>{
    const node=viewport.current;if(!node)return;
    return bindReaderTouch(node,{paged:prefs.pageMode==='pages',distance:prefs.pullBookmarkDistance,slop:()=>touchSlop.current,
      canPull:()=>pullRef.current.allowed&&!bookmarkPending.current&&!restorePending.current,selected:()=>!!window.getSelection()?.toString(),
      toggle:()=>pullRef.current.toggle(),turn:direction=>pullRef.current.turn(direction),suppressClick:value=>{swiped.current=value;}});
  },[book.id,book.chapter,prefs.pageMode,prefs.pullBookmarkDistance,pullAllowed,content]);
  useEffect(()=>{
    const node=viewport.current;if(!node)return;
    let frame=0;
    const update=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
      const range=!loading&&!error&&prefs.pullToToggleBookmark&&prefs.pageMode==='pages'&&book.bookmarks.some(m=>m.chapter===book.chapter&&m.chapterPos!==undefined)?visiblePageTextRange(node):null;
      setPageMarked(!!range&&bookmarksOnPage(book,range,renderedTitle,paragraphs,prefs).length>0);
    });};
    update();node.addEventListener('scroll',update);const observer=new ResizeObserver(update);observer.observe(node);
    return()=>{cancelAnimationFrame(frame);node.removeEventListener('scroll',update);observer.disconnect();};
  },[book.id,book.chapter,book.bookmarks,content,displayTitle,prefs,loading,error]);
  const jumpBookmark=async(_book:Book,mark:Bookmark)=>{
    findRequest.current=null;setSearchHit(null);
    const next=atBookmark(bookRef.current,mark,prefs);pendingPosition.current=null;offset.current=next.offset;
    await save(readingProgress(next));if(next.chapter===book.chapter)setRetry(value=>value+1);setDrawer(null);
  };
  const saveChapter=async(next:typeof chapter)=>{const current=bookRef.current;if(current.kind==='online'&&next.content!==undefined&&next.content!==current.chapters[book.chapter]?.content)next=withChapterContent(next,next.content,prefsRef.current.tocCountWords);await save({...current,chapters:current.chapters.map((item,index)=>index===book.chapter?next:item)});setRetry(value=>value+1);};
  const readerAction=async(label:string,action:()=>Promise<void>)=>{setReadMenu(false);setReaderBusy(label);try{await action();}catch(error){notify(String(error));}finally{setReaderBusy('');}};
  const resetContent=async()=>{if(book.kind==='online'){if(!source)throw new Error('对应书源不存在');return loadChapter({...chapter,content:undefined},source,book);}return chapter.originalContent??chapter.content??'';};
  const refreshContent=()=>readerAction('正在刷新正文',async()=>{const text=await resetContent();await saveChapter({...withChapterContent(chapter,text,book.kind==='online'&&prefsRef.current.tocCountWords),originalContent:undefined,reversedOriginal:undefined});});
  const resetEditor=async()=>{const text=await resetContent(),next={...withChapterContent(chapter,text,book.kind==='online'&&prefsRef.current.tocCountWords),originalContent:undefined,reversedOriginal:undefined};await saveChapter(next);return (await processReaderContent(text,bookRef.current,next,await storage.preference<ReplaceRule[]>('replaceRules',[]),prefs.chineseConversion,prefs.replaceEnableDefault)).content;};
  const toggleSameTitle=()=>readerAction('正在更新正文',async()=>{if(!sameTitleRemoved&&!chapter.keepSameTitle){notify('未找到可移除的重复标题');return;}await saveChapter({...chapter,keepSameTitle:!chapter.keepSameTitle});});
  const updateCatalog=()=>readerAction('正在更新目录',async()=>{if(!source||!book.url)throw new Error('对应书源不存在');const fresh=await loadOnlineBook({name:book.name,author:book.author,url:book.url,variables:book.variables,sourceUrl:source.bookSourceUrl,sourceName:source.bookSourceName},source);await save(updatedBook(bookRef.current,fresh));setRetry(value=>value+1);});
  const changeSource=(result:SearchResult)=>readerAction('正在换源',async()=>{const nextSource=sources.find(item=>item.bookSourceUrl===result.sourceUrl);if(!nextSource)throw new Error('对应书源不存在');const fresh=await loadOnlineBook(result,nextSource);await save(updatedBook(bookRef.current,fresh));setReaderDialog(null);setRetry(value=>value+1);});
  const cacheChapters=()=>readerAction('正在缓存',async()=>{if(!source)throw new Error('对应书源不存在');const from=Number(cacheFrom||1),to=Number(cacheTo||book.chapters.length);if(!Number.isInteger(from)||!Number.isInteger(to)||from<1||to<from||to>book.chapters.length)throw new Error('请输入有效的起止章节');setReaderDialog(null);cacheCancelled.current=false;let count=0;for(let index=from-1;index<to&&!cacheCancelled.current;index++){const current=bookRef.current,item=current.chapters[index];if(item.isVolume||item.content!==undefined)continue;const text=await loadChapter(item,source,current);const latest=bookRef.current;if(latest.sourceUrl!==source.bookSourceUrl||latest.chapters[index]?.url!==item.url)break;await save({...latest,chapters:latest.chapters.map((chapter,i)=>i===index?withChapterContent(chapter,text,prefsRef.current.tocCountWords):chapter)});setReaderBusy(`已缓存 ${++count} 章`);}notify(cacheCancelled.current?'已停止缓存':'缓存完成');});
  useEffect(()=>()=>{cacheCancelled.current=true;},[]);
  const exit = async () => { const current=await persist(); stopReadingTime.current?.();close();void uploadBookProgress(current).catch(error=>notify(`上传阅读进度失败：${error}`)); };
  const colors=readerColors(prefs),night=readerMode(prefs)==='night';
  const style = { '--read-font-size': `${prefs.fontSize}px`, '--read-line-height': prefs.lineHeight, '--paragraph-gap': `${prefs.paragraphSpace}em`, '--read-weight': prefs.readBold ? 700 : prefs.readThin ? 300 : 400, '--read-indent':`${prefs.textIndent}em`, '--read-letter-spacing':`${prefs.letterSpacing}em`, '--read-pad-top':`${prefs.readerPaddingTop}px`, '--read-pad-bottom':`${prefs.readerPaddingBottom}px`, '--read-pad-left':`${prefs.readerPaddingLeft}px`, '--read-pad-right':`${prefs.readerPaddingRight}px`, '--read-title-align':prefs.titleAlign, '--read-title-size':`${prefs.titleSize}px`, '--read-font':prefs.fontData?'LegadoReadFont':prefs.font==='serif'?'serif':'sans-serif', backgroundImage:colors.readerBackground?`url(${JSON.stringify(colors.readerBackground)})`:undefined,backgroundColor:colors.readerBackgroundColor||undefined,color:colors.readerTextColor||undefined } as CSSProperties;
  const saveTocExpanded=async(tocExpanded:boolean)=>{const next={...bookRef.current,tocExpanded};await save(next);bookRef.current=next;};
  const currentHighlights=(book.highlights||[]).filter(mark=>mark.chapterUrl&&chapter?.url?mark.chapterUrl===chapter.url:mark.chapterIndex===book.chapter);
  const ranges=[...ruleRanges,...currentHighlights.map(mark=>anchoredHighlight(renderedText,mark,titleLength)).filter((range):range is HighlightRange=>!!range)];
  const highlighted=(text:string,start:number)=>highlightSegments(text,start,ranges).map(segment=><span key={segment.start} style={highlightCss(segment.style)} data-highlight={segment.matches.length?true:undefined} onClick={event=>{if(!segment.matches.length||getSelection()?.toString())return;event.stopPropagation();const manual=[...segment.matches].reverse().find(range=>range.time!==undefined);if(manual)setActiveHighlight(manual.time!);else{const rule=highlightRules.find(rule=>rule.uuid===segment.matches[0].ruleUuid);if(rule){setInitialHighlightRule(rule);setHighlightManager(true);}}}}>{searchRange?markSearchText(segment.text,segment.start,searchRange):segment.text}</span>);
  const saveHighlight=async(mark:BookHighlight)=>{const current=bookRef.current;await save({...current,highlights:[...(current.highlights||[]).filter(item=>item.time!==mark.time),mark]});await storage.put('settings','highlightLastStyle',highlightStyle(mark.style));};
  const addHighlight=async(start:number,end:number)=>{try{const style=await storage.preference<HighlightStyle>('highlightLastStyle',highlightPresets[0]),mark:BookHighlight={time:Date.now(),bookUrl:book.url||book.id,chapterUrl:chapter?.url||'',bookName:book.name,bookAuthor:book.author,chapterIndex:book.chapter,chapterPos:start,chapterPosEnd:end,layoutTitleLength:titleLength,chapterName:chapter?.title||'',bookText:renderedText.slice(start,end),style:JSON.stringify(style),note:''};await saveHighlight(mark);setActiveHighlight(mark.time);}catch(error){notify(String(error));}};
  const editingHighlight=(book.highlights||[]).find(mark=>mark.time===activeHighlight);
  const menuActions:Partial<Record<ReaderMenuKey,{title:string;run:()=>void;checked?:boolean;disabled?:boolean}>>={
    bookmark:{title:'添加书签',run:()=>void addBookmark()},highlightRule:{title:'高亮规则',run:()=>{setInitialHighlightRule(undefined);setHighlightManager(true);}},editContent:{title:'编辑正文',run:()=>setContentEditor(true),disabled:loading||!!error},pageAnim:{title:'翻页动画',run:()=>setReaderExtra('pageAnim')},
    ...(book.kind==='online'?{reverseContent:{title:'反转正文',checked:chapter.reversedOriginal!==undefined,run:()=>void readerAction('正在反转正文',()=>saveChapter(reverseChapter(chapter)))},updateToc:{title:'更新目录',disabled:!!readerBusy,run:()=>void updateCatalog()}}:{}),
    reSegment:{title:'重新分段',checked:!!book.reSegment,run:()=>void readerAction('正在重新分段',async()=>{await save({...bookRef.current,reSegment:!book.reSegment});})},
    replace:{title:'替换管理',checked:bookUsesReplace(book,prefs.replaceEnableDefault),run:()=>void readerAction('正在更新正文',async()=>{await save({...bookRef.current,useReplaceRule:!bookUsesReplace(book,prefs.replaceEnableDefault)});})},sameTitleRemoved:{title:'去除重复标题',checked:sameTitleRemoved,run:()=>void toggleSameTitle()},effectiveReplaces:{title:'起效的替换',run:()=>setReaderExtra('effective')}
  };
  return <section className={`reader ${controls?'reader-menu-visible':'reader-menu-hidden'} ${prefs.readerTheme} ${prefs.font} ${prefs.pageMode} ${prefs.twoPage ? 'two-page' : ''} ${prefs.pullToToggleBookmark?'pull-bookmarks':''}`} style={style} aria-label={`正在阅读 ${book.name}`}>
    {newMark&&<BookmarkEditor mark={newMark} chapterName={newMark.chapterName||newMark.title} text={newMark.bookText||''} close={()=>setNewMark(null)} notify={notify} commit={async(bookText,content)=>{await save({...bookRef.current,bookmarks:[...bookRef.current.bookmarks,{...newMark,bookText,content}]});notify('书签已添加');}}/>}
    {deletePageMarks&&<Modal title="书签" page={false} centered close={()=>{setDeletePageMarks(null);bookmarkPending.current=false;}}><p>当前页有 {deletePageMarks.length} 条书签，是否全部删除？</p><div className="source-actions"><button onClick={()=>{setDeletePageMarks(null);bookmarkPending.current=false;}}>取消</button><button onClick={()=>{const marks=deletePageMarks;setDeletePageMarks(null);void storePageMarks({...bookRef.current,bookmarks:bookRef.current.bookmarks.filter(mark=>!marks.some(item=>item.created===mark.created))},'本页书签已删除');}}>删除</button></div></Modal>}
    {cloudProgress&&<Modal title="发现云端阅读进度" close={()=>setCloudProgress(null)} page={false} centered><p>{cloudProgress.durChapterTitle||`第 ${cloudProgress.durChapterIndex+1} 章`}</p><div className="source-actions"><button onClick={()=>{void storage.put('settings','webdavProgressSynced:'+book.id,cloudProgress.durChapterTime);setCloudProgress(null);}}>保留本地进度</button><button onClick={()=>void(async()=>{const next=applyBookProgress(bookRef.current,cloudProgress);await storage.put('settings','webdavProgressSynced:'+book.id,cloudProgress.durChapterTime);offset.current=next.offset;await save(next);setCloudProgress(null);setRetry(value=>value+1);})().catch(error=>notify(String(error)))}>同步云端进度</button></div></Modal>}
    <header className={`reader-toolbar ${controls ? '' : 'hidden-controls'}`}><IconButton label={backLabel} onClick={exit}><ArrowLeft /></IconButton><span>{book.name}</span>{book.kind==='online'?<><IconButton label="换源" onClick={()=>setReaderDialog('change')}><LegadoIcon name="ic_exchange"/></IconButton><IconButton label="刷新正文" onClick={()=>void refreshContent()} disabled={!!readerBusy}><LegadoIcon name="ic_refresh_black_24dp"/></IconButton><IconButton label="离线缓存" onClick={()=>{setCacheFrom(String(book.chapter+1));setCacheTo(String(book.chapters.length));setReaderDialog('cache');}}><LegadoIcon name="ic_download_line"/></IconButton></>:book.kind==='txt'&&<IconButton label="TXT目录规则" onClick={()=>setReaderDialog('txtRules')}><LegadoIcon name="ic_exchange"/></IconButton>}<IconButton label="阅读菜单" onClick={() => {setMoreMenu(false);setReadMenu(!readMenu);}}><LegadoIcon name="ic_more_vert"/></IconButton></header>
    <div hidden={!prefs.showHeader} className="reader-running-title" data-bookmarked={pageMarked||undefined}><span>{book.name}</span><span>{chapter?.title}</span></div>
    {pageMarked&&<span role="img" aria-label="本页已有书签" className={`reader-page-bookmark ${prefs.showHeader?'':'without-header'}`}><LegadoIcon name={prefs.showHeader?'ic_bookmark_filled':'ic_bookmark_long'} size={prefs.showHeader?32:20}/></span>}
    <div ref={viewport} className="reader-viewport" onScroll={onScroll} onClick={event => { if (swiped.current) { swiped.current = false; return; } if (window.getSelection()?.toString()) return; const rect = event.currentTarget.getBoundingClientRect(); const fraction = (event.clientX - rect.left) / rect.width; if (prefs.pageMode === 'pages' && (fraction < 0.23 || fraction > 0.77)) turn(fraction < 0.23 ? -1 : 1); else setControls(value => !value); }}>
      {loading ? <div className="reader-message" role="status">正在加载章节…</div> : error ? <div className="reader-message"><WifiOff /><p role="alert">{error}</p><button className="outlined" onClick={e => { e.stopPropagation(); setRetry(retry + 1); }}>重试</button></div> : <article className="chapter-body" style={underlineStyle(prefs)}><h1 data-text-start={0} hidden={prefs.titleAlign==='hidden'}>{underlinedText(prefs,'title',highlighted(renderedTitle,0))}</h1>{paragraphs.map(item => <p data-text-start={item.start} key={item.start}>{underlinedText(prefs,'body',highlighted(item.text,item.start))}</p>)}<div className="chapter-end">{book.chapter === book.chapters.length - 1 ? '全书完' : '本章完'}</div></article>}
    </div>
    <ReaderSelection viewport={viewport} book={book} read={(start,end)=>void startSpeech(start,end)}
      continuous={prefs.selectionReadFromHere===true} toggleContinuous={()=>{
        const selectionReadFromHere=prefs.selectionReadFromHere!==true;
        savePrefs({...prefs,selectionReadFromHere});
        notify(selectionReadFromHere?'已切换为从选区开始连续朗读':'已切换为只朗读选中文字');
      }}
      enabled={!newMark&&!drawer&&!dictWord&&!highlightManager&&!aloudOpen&&!contentEditor&&!readerExtra&&!readerDialog&&!replaceOpen&&!menuConfigOpen&&activeHighlight===null} bookmark={(start,text)=>addBookmark(start,text)} notify={notify} dictionary={setDictWord} highlight={addHighlight} search={(text,position)=>openReaderSearch(text,position)} replaced={()=>setRetry(value=>value+1)}/>
    <HighlightFonts styles={ranges.map(range=>range.style)}/>
    {readMenu&&<><button className="source-panel-dismiss" aria-label="关闭阅读菜单" onClick={()=>setReadMenu(false)}/><div className="source-popup reader-overflow">{(moreMenu?menuConfig.more:menuConfig.primary).map(key=>menuActions[key]?<button key={key} role={menuActions[key].checked!==undefined?'menuitemcheckbox':undefined} aria-checked={menuActions[key].checked} disabled={menuActions[key].disabled} onClick={()=>{setReadMenu(false);menuActions[key]?.run();}}>{menuActions[key].title}{menuActions[key].checked!==undefined&&<input type="checkbox" checked={menuActions[key].checked} readOnly tabIndex={-1}/>}</button>:null)}{!moreMenu&&menuConfig.more.some(key=>menuActions[key])&&<button onClick={()=>setMoreMenu(true)}>更多</button>}{!moreMenu&&<button onClick={()=>{setReadMenu(false);setMenuConfigOpen(true);}}>全部功能</button>}</div></>}
    {menuConfigOpen&&<ReaderMenuConfig config={menuConfig} available={['bookmark','highlightRule','editContent','pageAnim','reverseContent','replace','sameTitleRemoved','reSegment','updateToc','effectiveReplaces']} save={saveMenuConfig} close={()=>setMenuConfigOpen(false)}/>}
    {contentEditor&&<ContentEditor book={book} content={content} displayTitle={displayTitle} notify={notify} save={saveChapter} reset={resetEditor} close={()=>setContentEditor(false)}/>}
    {readerExtra&&<Modal page={false} centered title={readerExtra==='pageAnim'?'翻页动画':'起效的替换'} close={()=>setReaderExtra(null)}>{readerExtra==='pageAnim'?<div className="preference-list">{([['cover','覆盖'],['slide','滑动'],['simulation','仿真'],['scroll','滚动'],['none','无']] as const).map(([value,label])=><label className="setting-row" key={value}><span>{label}</span><input type="radio" name="page-animation" checked={value==='scroll'?prefs.pageMode==='scroll':prefs.pageMode==='pages'&&prefs.pageAnimation===value} onChange={()=>{savePrefs({...prefs,pageMode:value==='scroll'?'scroll':'pages',pageAnimation:value==='scroll'?prefs.pageAnimation:value});setReaderExtra(null);}}/></label>)}</div>:<>{effectiveRules.map(rule=><div className="effective-rule" key={rule.id}><strong>{rule.name}</strong><p>{rule.pattern}</p><small>{rule.replacement||'替换为空'}</small></div>)}{!effectiveRules.length&&<div className="legado-empty">没有生效的替换规则</div>}</>}</Modal>}
    {readerDialog==='change'&&<Modal title="换源" toolbarId="reader-change-toolbar" close={()=>setReaderDialog(null)}><BookSearch sources={sources} books={[]} canAdd={false} initialQuery={book.name} toolbarId="reader-change-toolbar" manage={()=>setReaderDialog(null)} choose={result=>void changeSource(result)} open={()=>{}} notify={notify}/></Modal>}
    {readerDialog==='txtRules'&&<Modal title="TXT目录规则" toolbarId="txt-rule-toolbar" close={()=>setReaderDialog(null)}><TxtTocManager notify={notify} book={{...book,offset:offset.current}} saveBook={save} done={()=>{setReaderDialog(null);setRetry(value=>value+1);}}/></Modal>}
    {readerDialog==='cache'&&<Modal page={false} centered title="离线缓存" close={()=>setReaderDialog(null)}><div className="chapter-cache-range"><span>章节</span><input aria-label="缓存开始章节" type="number" min={1} max={book.chapters.length} value={cacheFrom} onChange={event=>setCacheFrom(event.target.value)}/><span>至</span><input aria-label="缓存结束章节" type="number" min={1} max={book.chapters.length} value={cacheTo} onChange={event=>setCacheTo(event.target.value)}/></div><div className="dialog-actions"><button onClick={()=>setReaderDialog(null)}>取消</button><button disabled={!!readerBusy} onClick={()=>void cacheChapters()}>确定</button></div></Modal>}
    {readerBusy&&<div className="busy" role="status"><span className="spinner"/>{readerBusy}{readerBusy.includes('缓存')&&<button className="cache-cancel" onClick={()=>{cacheCancelled.current=true;}}>停止</button>}</div>}
    {highlightManager&&<HighlightRuleManager initial={initialHighlightRule} close={()=>{setHighlightManager(false);setInitialHighlightRule(undefined);}} notify={notify}/>}
    {editingHighlight&&<HighlightEditor mark={editingHighlight} save={saveHighlight} remove={async()=>{await save({...bookRef.current,highlights:(bookRef.current.highlights||[]).filter(mark=>mark.time!==editingHighlight.time)});}} close={()=>setActiveHighlight(null)} createRule={mark=>{setActiveHighlight(null);setInitialHighlightRule(newHighlightRule(mark.bookText,book.name,highlightStyle(mark.style)));setHighlightManager(true);}} notify={notify}/>}
    {dictWord&&<DictionaryDialog word={dictWord} close={()=>setDictWord('')} notify={notify}/>}
    <div hidden={!prefs.showFooter} className="reader-footer"><span>{catalog.chapter + 1} / {catalog.total} 章</span><button aria-label="显示阅读菜单" onClick={() => setControls(!controls)}>{prefs.pageMode === 'pages' ? `${pageInfo.current} / ${pageInfo.total} 页` : '轻点正文显示菜单'}</button><span>{Math.round((catalog.chapter + offset.current) / catalog.total * 100)}%</span></div>
    {controls&&prefs.showBrightnessView!==false&&<ReaderBrightness prefs={prefs} save={savePrefs}/>}
    {replaceOpen&&<Modal title="替换净化" close={()=>{setReplaceOpen(false);setRetry(value=>value+1);}}><ReplaceManager notify={notify}/></Modal>}
    <div className={`reader-controls ${controls ? '' : 'hidden-controls'}`}><div className="reader-floating"><button aria-label="正文搜索" onClick={()=>openReaderSearch()}><LegadoIcon name="ic_search"/></button><button aria-label="自动阅读" aria-pressed={autoPage} onClick={()=>setAutoPage(!autoPage)}><LegadoIcon name={autoPage?"ic_auto_page_stop":"ic_auto_page"}/></button><button aria-label="替换净化" onClick={()=>setReplaceOpen(true)}><LegadoIcon name="ic_find_replace"/></button><button aria-label="夜间模式" onClick={()=>savePrefs({...prefs,readerTheme:night?'paper':'night',dark:!night,themeMode:night?'day':'night'})}><LegadoIcon name={night?"ic_daytime":"ic_brightness"}/></button></div><div className="reader-menu-background"><ReaderProgress chapter={catalog.chapter} chapters={catalog.total} page={pageInfo.current-1} pages={pageInfo.total} behavior={prefs.progressBarBehavior||'page'} loading={loading} turnChapter={index=>void navigate(catalog.at(index))} seekPage={seekPage}/><div className="reader-actions"><button onClick={() => setDrawer('toc')}><LegadoIcon name="ic_toc" size={20}/>目录</button><ReadAloudButton active={aloud.state.bookId===book.id&&['playing','paused','loading'].includes(aloud.state.state)} open={()=>{setAloudOpen(true);setControls(false);}} start={()=>void startSpeech()}/><button onClick={()=>setDrawer('style')}><LegadoIcon name="ic_interface_setting" size={20}/>界面</button><button onClick={()=>setDrawer('settings')}><LegadoIcon name="ic_settings" size={20}/>设置</button></div></div></div>
    {aloudOpen&&<ReadAloudPanel controller={aloud} bookId={book.id} start={()=>startSpeech()} close={()=>setAloudOpen(false)} toc={()=>{setAloudOpen(false);setDrawer('toc');}} menu={()=>{setAloudOpen(false);setControls(true);}} background={exit} navigate={direction=>void navigate(catalog.at(catalog.chapter+direction))} notify={notify}/>}
    {drawer && <Modal page={drawer !== 'settings' && drawer !== 'style'} title={drawer === 'toc' || drawer === 'bookmarks' || drawer === 'highlights' ? book.name : drawer === 'search' ? '正文搜索' : drawer==='style'?'界面':'阅读设置'} close={() => setDrawer(null)} wide={drawer === 'toc'} bodyClassName={drawer==='toc'?'reader-toc-body':drawer==='style'?'reader-style-body':undefined}>{drawer === 'style' ? <ReaderStyleSettings prefs={prefs} save={savePrefs} notify={notify}/> : drawer === 'settings' ? <ReaderSettings prefs={prefs} save={savePrefs} configureMenu={()=>{setDrawer(null);setMenuConfigOpen(true);}} /> : drawer === 'search' ? <ReaderSearch book={book} prefs={prefs} origin={searchOrigin} query={contentQuery} setQuery={setContentQuery} jump={jumpSearch}/> : <><nav className="toc-tabs"><button className={drawer==='toc'?'selected':''} onClick={()=>setDrawer('toc')}>目录</button><button className={drawer==='bookmarks'?'selected':''} onClick={()=>setDrawer('bookmarks')}>书签</button><button className={drawer==='highlights'?'selected':''} onClick={()=>setDrawer('highlights')}>高亮</button></nav>{drawer === 'toc' ? <ReaderToc key={book.id} book={book} reverse={reverseToc} setReverse={setReverseToc} saveExpanded={saveTocExpanded} countWords={prefs.tocCountWords} saveCountWords={saveCountWords} useReplace={prefs.tocUiUseReplace} saveUseReplace={saveUseReplace} replaceDefault={prefs.replaceEnableDefault} conversion={prefs.chineseConversion} jump={navigate} notify={notify}/> : drawer === 'highlights' ? <>{(book.highlights||[]).map(mark=><div className="bookmark-row highlight-record" key={mark.time}><button onClick={()=>{setDrawer(null);setActiveHighlight(mark.time);}}><span>{mark.bookText}<small>{mark.chapterName}{mark.note?' · '+mark.note:''}</small></span></button><button className="text-button" onClick={()=>void jumpHighlight(mark)}>跳转</button></div>)}{!book.highlights?.length&&<div className="legado-empty">没有高亮</div>}</> : <BookmarkList books={[book]} single={book} save={save} jump={jumpBookmark} notify={notify}/>}</>}</Modal>}
  </section>;
}
