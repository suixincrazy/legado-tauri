export const VERSION = 'legado_app_3.27010207';
export function createId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export type Chapter = { title: string; url?: string; content?: string; wordCount?:string|null; variables?: Record<string, unknown>; isVolume?: boolean; isVip?: boolean; isPay?: boolean; index?: number; originalContent?:string; reversedOriginal?:string; keepSameTitle?:boolean };
export type Bookmark = { chapter: number; offset: number; title: string; created: number; chapterName?:string; chapterPos?:number; bookText?:string; content?:string; positionLayout?:{indent:number;titleVisible:boolean} };
export type BookHighlight = {time:number;bookUrl:string;chapterUrl:string;bookName:string;bookAuthor:string;chapterIndex:number;chapterPos:number;chapterPosEnd:number;layoutTitleLength:number;chapterName:string;bookText:string;style:string;note:string};
export type Book = {
  id: string; name: string; author: string; intro?: string; cover?: string; sourceCoverUrl?: string; persistedCoverUrl?: string;
  kind: 'txt' | 'epub' | 'online'; sourceUrl?: string; url?: string; tocUrl?: string; variables?: Record<string, unknown>;
  chapters: Chapter[]; chapter: number; offset: number; added: number; lastRead: number;
  finished: boolean; note: string; userTags?:string; bookmarks: Bookmark[];
  groups?: string[]; canUpdate?: boolean; pinned?:boolean;readingRecordEnabled?:boolean;
  rawText?: string; txtTocRuleId?: number; order?:number; latestChapterTime?:number; hasNewChapters?:boolean;
  highlights?:BookHighlight[];
  useReplaceRule?:boolean;reSegment?:boolean;tocExpanded?:boolean;
  legacyPosition?:{chapter:number;position:number;titleVisible:boolean;indent:number};
  syncPosition?:{chapter:number;position:number};
  legacy?:{totalChapterNum?:number;readConfig?:unknown;[key:string]:unknown};
  localFileName?:string;originalFile?:import('./local-book-file').OriginalBookFile;category?:string;wordCount?:string;
  localOrigin?:{directory:string;path:string[];modified:number};
  archiveOrigin?:import('./local-zip-model').ArchiveOrigin;
};
type BookCovers=Pick<Book,'cover'|'sourceCoverUrl'|'persistedCoverUrl'|'legacy'|'sourceUrl'>;
export function originalBookCover(book:BookCovers):string|undefined {
  if(book.sourceCoverUrl!==undefined)return book.cover;
  const custom=book.legacy?.customCoverUrl;
  if(typeof custom==='string'&&/^https?:\/\//i.test(custom)&&(book.cover===undefined||book.cover===book.legacy?.coverUrl))return custom;
  return book.cover;
}
export function displayBookCover(book:BookCovers):string|undefined {
  return book.persistedCoverUrl || originalBookCover(book);
}
// Only an edited cover needs a separate source. An empty string means there was no original.
export function bookSourceCover(book:BookCovers):string|undefined {
  if(book.sourceCoverUrl!==undefined)return book.sourceCoverUrl;
  const {coverUrl,customCoverUrl,origin}=book.legacy||{};
  if(origin&&book.sourceUrl&&origin!==book.sourceUrl)return book.cover;
  if(typeof coverUrl==='string'&&/^(https?:\/\/|data:image\/)/i.test(coverUrl))return coverUrl;
  // An old embedded image can be the only surviving copy of an archived original.
  if(customCoverUrl&&(book.cover===customCoverUrl||(!coverUrl&&book.cover?.startsWith('data:image/'))))return '';
  return book.cover;
}
export function hasCoverOverrides(book:BookCovers):boolean {
  return !!(book.persistedCoverUrl||book.legacy?.persistedCoverUrl||book.legacy?.customCoverUrl)
    ||book.sourceCoverUrl!==undefined||(book.cover!==undefined&&book.cover!==bookSourceCover(book));
}
export function withEditedCover(book:Book,cover:string):Book {
  const source=bookSourceCover(book)??'';
  const updated={...book,cover};
  if(cover===source)delete updated.sourceCoverUrl;
  else updated.sourceCoverUrl=source;
  delete updated.persistedCoverUrl;
  if(book.legacy){
    updated.legacy={...book.legacy};
    if(updated.legacy.coverUrl!==source)delete updated.legacy.coverUrl;
    delete updated.legacy.customCoverUrl;
    delete updated.legacy.persistedCoverUrl;
  }
  return updated;
}
export type BookGroup = { id: string; name: string; order: number; show: boolean; enableRefresh: boolean; bookSort?:number; onlyUpdateRead?:boolean; cover?:string; legacy?:Record<string,any> };
export type Source = {
  [key: string]: unknown;
  bookSourceUrl: string; bookSourceName: string; bookSourceGroup?: string;
  enabled?: boolean; bookSourceType?: number; searchUrl?: string; exploreUrl?: string;
  header?: string; jsLib?: string; mainJs?: string;
  loginUrl?: string; loginUi?: string; loginCheckJs?: string;
  enabledExplore?: boolean; customOrder?: number; weight?: number; lastUpdateTime?: number; respondTime?: number;
  bookSourceComment?: string; variableComment?: string; bookUrlPattern?: string; enabledCookieJar?: boolean; concurrentRate?: string;
  checkResult?: { status: 'ok' | 'error'; time: number; message: string; stages: string[]; annotations?:{groups:string[];comment?:string;absentGroup?:boolean;absentComment?:boolean} };
  ruleSearch?: Record<string, string>; ruleExplore?: Record<string, string>;
  ruleBookInfo?: Record<string, string>; ruleToc?: Record<string, string>; ruleContent?: Record<string, string>;
};
export type SearchResult = { name: string; author: string; authorMissing?:boolean; url: string; cover?: string; intro?: string; category?: string; latestChapterTitle?: string; wordCount?: string; sourceUrl: string; sourceName: string; variables?: Record<string, unknown> };
export type ThemeConfig = {themeName:string;isNightTheme:boolean;primaryColor:string;accentColor:string;backgroundColor:string;bottomBackground:string;transparentNavBar?:boolean;backgroundImgPath?:string;backgroundImgBlur?:number};
export type CoverConfig = {onlyWifi?:boolean;useDefault:boolean;horizontal:boolean;adaptive:boolean;keepPunctuation:boolean;showName:boolean;showAuthor:boolean;showNameDark:boolean;showAuthorDark:boolean;image:string;imageDark:string;fontData:string;fontName:string;customSize:boolean;titleLarge:number;titleSmall:number;authorLarge:number;authorSmall:number};
export type ReaderColors = {readerBackground?:string;readerBackgroundColor?:string;readerTextColor?:string};
export type ReadingRecordSort = 'name'|'duration'|'recent';
export type ShelfTagColor = {text:string;background:string};
export type ShelfLayout = 'grid'|'list'|'compact';
export type ShelfLayoutConfig = {layout:ShelfLayout;columns:number;listColumns?:number};
export type ShelfFolderLayouts = Record<'portrait'|'landscape',ShelfLayoutConfig>;
export const SHELF_GRID_SIZING = ['fixed','adaptive','fill'] as const;
export const SHELF_LIST_WIDTH = {min:40,max:120,initial:84} as const;
export const SHELF_GRID_WIDTH = {min:40,max:150} as const;
export const MAIN_PAGES = ['books','discover','subscriptions','profile'] as const;
export const NAVIGATION_ANIMATIONS = ['default','miuix','scale'] as const;
export const NAVIGATION_LABEL_MODES = ['auto','selected','labeled','unlabeled'] as const;
export const UNDERLINE_MODES = ['off','solid','dashed','dotted','double','wavy','double-dashed'] as const;
export const UNDERLINE_WIDTH = {min:0,max:10,initial:1,step:0.5} as const;
export const UNDERLINE_DISTANCE = {min:0,max:30,initial:4,step:0.5} as const;
export type MainPage = typeof MAIN_PAGES[number];
export type NavigationIcons=Partial<Record<MainPage,{normal?:string;selected?:string}>>;
export type NavigationIconPack={id:string;name:string;icons:NavigationIcons};
export type NavigationIconPacks={items:NavigationIconPack[];active:string|null};
export function isNavigationOrder(value:unknown):value is readonly MainPage[] {
  return Array.isArray(value)&&value.length===MAIN_PAGES.length&&MAIN_PAGES.every(page=>value.includes(page));
}
export type Settings = {
  rssHistoryEnabled?:boolean;showDiscovery?:boolean;showDiscoveryFastScroller:boolean;showRss?:boolean;startRecentReading:boolean;startPage?:MainPage;navigationOrder:readonly MainPage[];
  navigationAnimation:typeof NAVIGATION_ANIMATIONS[number];
  showBottomNavigation:boolean;floatingBottomBar:boolean;navigationLabels:typeof NAVIGATION_LABEL_MODES[number];navigationIcons:NavigationIcons;
  navigationIconPacks:NavigationIconPacks;
  fontSize: number; lineHeight: number; paragraphSpace: number; font: 'serif' | 'sans';
  underlineMode:typeof UNDERLINE_MODES[number]; underlineWidth:number; underlineDistance:number;
  underlineBodyEnabled:boolean; underlineTitleEnabled:boolean; underlineColor:string;
  readerTheme: 'paper' | 'white' | 'green' | 'night'; dark: boolean;
  layout: ShelfLayout; twoPage: boolean; pageMode: 'scroll' | 'pages';
  shelfColumns: number; shelfListColumns:number; shelfCompactDetails:boolean; shelfShowMoreInfo:boolean; shelfListCoverWidth:number|null; shelfListCoverCenter:boolean; shelfShowDivider:boolean; shelfCardColor:string|null; shelfCardColorDark:string|null; shelfLandscapeLayout:ShelfLayoutConfig|null; shelfFolderLayouts:ShelfFolderLayouts|null; showShelfStatus: boolean; shelfSearchFirst:boolean; shelfShowRecentReading:boolean; shelfFastScroller:boolean;
  shelfGridSizing:typeof SHELF_GRID_SIZING[number]; shelfGridCoverWidth:number; shelfGridImmersive:boolean; shelfCoverShadow:boolean; shelfTitleSmallFont:boolean; shelfTitleCenter:boolean; shelfTitleMaxLines:number;
  readingRecordEnabled?:boolean;recordSummaryPinned?:boolean;recordDurationShowSeconds?:boolean;recordDurationUseDays?:boolean;readRecordSimpleLayout?:boolean;readRecordCover?:string;readRecordCoverDark?:string;readRecordSort?:ReadingRecordSort;
  shelfSort:'recent'|'updated'|'name'|'manual'|'combined'|'author'; shelfSortDirection?:'auto'|'asc'|'desc'; shelfProgress:0|2|4; shelfUnread:boolean; shelfShowUnreadNew:boolean; shelfShowWaitUpCount:boolean; shelfUpdateLimit:number; shelfUpdateTime:boolean;
  shelfName:'show'|'hide'|'overlay'; shelfMargin:number; shelfSmartGroups:boolean; shelfTitleOpensDetails:boolean; batchChangeSourceDelay:number; shelfGroupStyle:'tabs'|'folder'; shelfSelectedGroupId:string; shelfHideEmptyGroups?:boolean; shelfShowGroupMenu:boolean; shelfShowGroupBookCount:boolean; shelfShowBookType?:boolean; shelfShowLatestChapter?:boolean; shelfShowTags?:boolean; shelfShowCustomTags?:boolean; shelfShowSourceTags?:boolean; shelfShowWordCount?:boolean; shelfCustomTagColors?:boolean; shelfTagColors?:ShelfTagColor[]; shelfShowIntro?:boolean; shelfIntroLines?:number; shelfIntroBelow?:boolean; shelfFolderLayout?:'standard'|'horizontal'; shelfFolderCoverCount?:number;
  readBold: boolean; textIndent: number; autoPageSeconds: number; selectionReadFromHere?:boolean;
  pullToToggleBookmark:boolean; pullBookmarkDistance:number; tocCountWords:boolean; tocUiUseReplace:boolean; replaceEnableDefault:boolean;
  readThin?:boolean;readerBackgroundColor?:string;readerColors?:Partial<Record<'day'|'night'|'eink',ReaderColors>>;
  letterSpacing:number; readerPaddingTop:number; readerPaddingBottom:number; readerPaddingLeft:number; readerPaddingRight:number;
  chineseConversion:'none'|'simple'|'traditional'; fontData:string; fontName:string;
  titleAlign:'left'|'center'|'right'|'hidden'; titleSize:number; showHeader:boolean; showFooter:boolean;
  pageAnimation:'cover'|'slide'|'simulation'|'none'; readerBackground:string; readerTextColor:string;
  keepScreenOn:boolean; screenOrientation:'auto'|'portrait'|'landscape'; brightness:number;
  showBrightnessView?:boolean; brightnessOnRight?:boolean; readerBrightness?:number;
  progressBarBehavior?:'page'|'chapter';
  welcomeShowTime: number; customWelcome: boolean; welcomeImage: string; welcomeImageDark: string;
  welcomeShowText: boolean; welcomeShowTextDark: boolean; welcomeShowIcon: boolean; welcomeShowIconDark: boolean;
  themeMode?:'system'|'day'|'night'|'eink';themeDay?:ThemeConfig;themeNight?:ThemeConfig;barElevation?:boolean;coverConfig?:CoverConfig;
};
export type RecordDisplay = {name:string;author?:string};
export type ReadingRecord = { display?:RecordDisplay;author?:string;cover?:string;legacy?:Record<string,unknown>; id: string; bookId: string; bookName: string; chapter: string; started: number; seconds: number };
export type Feed = { id: string; name: string; url: string; enabled?:boolean; groups?:string[]; order?:number; articleStyle?:import('./rss-presentation').RssArticleStyle; legacy?:import('./rule-subscription-import').RssSource };
export const DEFAULT_SETTINGS: Settings = {
  underlineMode:'off', underlineWidth:UNDERLINE_WIDTH.initial, underlineDistance:UNDERLINE_DISTANCE.initial,
  underlineBodyEnabled:true, underlineTitleEnabled:true, underlineColor:'',
  rssHistoryEnabled:true, showDiscoveryFastScroller:false, startRecentReading:false, navigationOrder:MAIN_PAGES, showBottomNavigation:true, floatingBottomBar:false, navigationAnimation:'default', navigationLabels:'unlabeled', navigationIcons:{}, navigationIconPacks:{items:[],active:null}, readingRecordEnabled:true, recordSummaryPinned:true, recordDurationShowSeconds:true, recordDurationUseDays:false, readRecordSimpleLayout:true, fontSize: 20, lineHeight: 1.6, paragraphSpace: 0.2, font: 'sans', readerTheme: 'paper', dark: false, layout: 'list', twoPage: true, pageMode: 'pages', readBold:false, textIndent:2, autoPageSeconds:10, pullToToggleBookmark:false, pullBookmarkDistance:0, tocCountWords:true, tocUiUseReplace:false, replaceEnableDefault:true, shelfColumns: 3, shelfListColumns:1, shelfCompactDetails:false, shelfShowMoreInfo:true, shelfListCoverWidth:null, shelfListCoverCenter:true, shelfShowDivider:true, shelfCardColor:null, shelfCardColorDark:null, shelfGridSizing:'fixed', shelfGridCoverWidth:120, shelfGridImmersive:false, shelfCoverShadow:false, shelfTitleSmallFont:false, shelfTitleCenter:true, shelfTitleMaxLines:2, shelfLandscapeLayout:null, showShelfStatus: false, shelfSearchFirst:true, shelfShowRecentReading:false,shelfFastScroller:false, shelfSort:'recent',shelfSortDirection:'auto',shelfProgress:0,shelfUnread:true,shelfShowUnreadNew:true,shelfShowWaitUpCount:false,shelfUpdateLimit:0,shelfUpdateTime:false,shelfName:'show',shelfMargin:0,shelfSmartGroups:false,shelfTitleOpensDetails:true,batchChangeSourceDelay:0,shelfGroupStyle:'tabs',shelfSelectedGroupId:'全部',shelfHideEmptyGroups:false,shelfShowGroupMenu:false,shelfShowGroupBookCount:true,shelfShowBookType:false,shelfShowLatestChapter:true,shelfShowTags:false,shelfShowCustomTags:true,shelfShowSourceTags:true,shelfShowWordCount:true,shelfCustomTagColors:false,shelfTagColors:[],shelfShowIntro:false,shelfIntroLines:3,shelfIntroBelow:false,shelfFolderLayout:'standard',shelfFolderLayouts:null,shelfFolderCoverCount:4, welcomeShowTime: 500, customWelcome: false, welcomeImage: '', welcomeImageDark: '', welcomeShowText: true, welcomeShowTextDark: true, welcomeShowIcon: true, welcomeShowIconDark: true, letterSpacing:.1,readerPaddingTop:6,readerPaddingBottom:6,readerPaddingLeft:16,readerPaddingRight:16,chineseConversion:'none',fontData:'',fontName:'',titleAlign:'left',titleSize:25,showHeader:true,showFooter:true,pageAnimation:'cover',readerBackground:'',readerTextColor:'',keepScreenOn:false,screenOrientation:'auto',brightness:-1 };
export function newBook(name: string, kind: Book['kind'], chapters: Chapter[], author = '未知作者'): Book {
  const chapter = kind === 'txt' && chapters[0]?.isVolume ? chapters.findIndex(item => !item.isVolume) : 0;
  if (chapter < 0) throw new Error('目录中只有分卷，请检查分卷正则');
  return { id: createId(), name, author, kind, chapters, chapter, offset: 0, added: Date.now(), lastRead: 0, finished: false, note: '', bookmarks: [] };
}
export function smartGroup(book: Book): '未读' | '在读' | '已读' {
  return book.finished ? '已读' : book.lastRead ? '在读' : '未读';
}
// Bookmarks and persisted positions use the full TOC. Reader controls count only readable chapters.
const txtIndexes = new WeakMap<Chapter[],{rows:number[];ordinals:number[]}|null>();
export function readingCatalog(book:Book,position=book.chapter) {
  const rows=book.chapters;
  let indexes=book.kind==='txt'?txtIndexes.get(rows):null;
  if(indexes===undefined){
    indexes=null;
    if(rows.some(item=>item.isVolume)){
      const readable:number[]=[];
      const ordinals=rows.map((item,i)=>{
        const ordinal=readable.length;
        if(!item.isVolume)readable.push(i);
        return ordinal;
      });
      indexes={rows:readable,ordinals};
    }
    txtIndexes.set(rows,indexes);
  }
  const total=indexes?.rows.length??rows.length;
  const chapter=indexes?Math.max(0,Math.min(indexes.ordinals[position]??position,total-1)):position;
  const at=(ordinal:number)=>indexes?.rows[ordinal]??(ordinal<0?-1:ordinal>=total?rows.length:ordinal);
  return {chapter,total,at,last:rows[at(total-1)]};
}
export function progress(book: Book): number {
  const {chapter,total}=readingCatalog(book);
  return book.finished ? 100 : Math.round((chapter + book.offset) / Math.max(1, total) * 100);
}
