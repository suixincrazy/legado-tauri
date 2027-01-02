import {DEFAULT_SETTINGS,readingCatalog,smartGroup,type Book,type BookGroup,type Settings,type ShelfFolderLayouts,type ShelfLayoutConfig} from './model';
import {shelfTags} from './shelf-tags';
import {originalReadConfig} from './toc-config';

export const shelfSortOptions=[['recent','最近阅读'],['updated','更新时间'],['name','书名'],['manual','手动排序'],['combined','综合排序'],['author','作者']] as const;
export type ShelfOrientation = keyof ShelfFolderLayouts;
const validShelfColumns=(value:unknown):value is number=>typeof value==='number'&&Number.isInteger(value)&&value>=2&&value<=6;
export const validShelfListColumns=(value:unknown):value is number=>typeof value==='number'&&Number.isInteger(value)&&value>=1&&value<=5;
function validShelfLayout(value:unknown):value is ShelfLayoutConfig {
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const {layout,columns,listColumns}=value as Partial<ShelfLayoutConfig>;
  return (layout==='list'||layout==='compact'||layout==='grid')&&validShelfColumns(columns)
    &&(listColumns===undefined||validShelfListColumns(listColumns));
}
export function validShelfLandscapeLayout(value:unknown):value is ShelfLayoutConfig|null {
  return value===null||validShelfLayout(value);
}
export function validShelfFolderLayouts(value:unknown):value is ShelfFolderLayouts|null {
  if(value===null)return true;
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const {portrait,landscape}=value as Partial<ShelfFolderLayouts>;
  return validShelfLayout(portrait)&&validShelfLayout(landscape);
}
const withListColumns=(config:ShelfLayoutConfig)=>({...config,listColumns:config.listColumns??DEFAULT_SETTINGS.shelfListColumns});
export function shelfLayoutFor(prefs:Settings,orientation:ShelfOrientation) {
  const landscape=prefs.shelfLandscapeLayout;
  if(orientation==='landscape'&&validShelfLayout(landscape))return withListColumns(landscape);
  return {
    layout:prefs.layout,columns:validShelfColumns(prefs.shelfColumns)?prefs.shelfColumns:DEFAULT_SETTINGS.shelfColumns,
    listColumns:validShelfListColumns(prefs.shelfListColumns)?prefs.shelfListColumns:DEFAULT_SETTINGS.shelfListColumns,
  };
}
export function shelfFolderLayoutFor(prefs:Settings,orientation:ShelfOrientation) {
  const layouts=prefs.shelfFolderLayouts;
  return validShelfFolderLayouts(layouts)&&layouts?withListColumns(layouts[orientation]):shelfLayoutFor(prefs,orientation);
}
export function immersiveGrid(prefs:Settings,layout:Settings['layout']|'horizontal'=prefs.layout) {
  return layout==='grid'&&prefs.shelfGridImmersive===true&&(prefs.shelfName==='overlay'||prefs.shelfName==='hide');
}
export function shelfBookType(book:Pick<Book,'kind'>):string {
  return book.kind==='txt'?'TXT':book.kind==='epub'?'EPUB':book.kind==='online'?'在线':'';
}
export function validChapterTime(value:unknown):value is number {
  return typeof value==='number'&&Number.isInteger(value)&&value>0&&value<=8_640_000_000_000_000;
}
const ageUnits=[[31_536_000,'年'],[2_628_000,'月'],[604_800,'周'],[86_400,'天'],[3600,'小时'],[60,'分钟']] as const;
export function shelfTimeAgo(time:number,now:number):string {
  const seconds=Math.floor(Math.abs(now-time)/1000);
  const [unit,label]=ageUnits.find(([size])=>seconds>=size)??[1,'秒'];
  return Math.floor(seconds/unit)+label+(time<now?'前':'后');
}
export function folderCoverCount(prefs:Pick<Settings,'shelfFolderCoverCount'>):number {
  const count=prefs.shelfFolderCoverCount;
  return typeof count==='number'&&Number.isInteger(count)&&count>=1&&count<=10?count:4;
}
export function groupBookSort(group?:BookGroup):number {
  const value=group?.bookSort??group?.legacy?.bookSort;
  return typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<6?value:-1;
}
export function effectiveShelfSort(group:BookGroup|undefined,fallback:Settings['shelfSort']):Settings['shelfSort'] {
  return shelfSortOptions[groupBookSort(group)]?.[0]??fallback;
}
export function shelfGroupIds(groups:BookGroup[],prefs:Settings,books:Book[]=[]):string[] {
  const all=groups.find(group=>group.id==='legado-group--1');
  const ids=[...(!all||all.show?['全部']:[]),...(prefs.shelfSmartGroups?['未读','在读','已读']:[]),...groups.filter(group=>group.show&&group.id!=='legado-group--1'&&group.id!=='legado-group--100').sort((a,b)=>a.order-b.order).map(group=>group.id)];
  const visible=prefs.shelfHideEmptyGroups===true?ids.filter(id=>id==='全部'||books.some(book=>bookInGroup(book,id,groups))):ids;
  return visible.length?visible:['全部'];
}
export function shelfFilterGroups(groups:BookGroup[],tabs:string[],books:Book[],hideEmpty:boolean):string[] {
  const hidden=groups.filter(g=>!g.show&&g.id!=='legado-group--1'&&g.id!=='legado-group--100'
    &&(!hideEmpty||books.some(book=>bookInGroup(book,g.id,groups))));
  return [...(tabs.includes('全部')?[]:['全部']),...hidden.sort((a,b)=>a.order-b.order).map(g=>g.id)];
}
export function shelfGroupBooks(books:Book[],id:string,groups:BookGroup[],prefs:Settings,filter=''):Book[] {
  const group=groups.find(group=>group.id===(id==='全部'?'legado-group--1':id)),query=filter.trim().toLowerCase();
  return sortBooks(books.filter(book=>bookInGroup(book,id,groups)&&(
    !query||`${book.name}${book.author}`.toLowerCase().includes(query)||shelfTags(book).some(tag=>tag.toLowerCase().includes(query))
  )),effectiveShelfSort(group,prefs.shelfSort),prefs.shelfSortDirection);
}
export function groupOnlyUpdateRead(group?:Pick<BookGroup,'onlyUpdateRead'|'legacy'>):boolean {
  const value=group?.onlyUpdateRead??group?.legacy?.onlyUpdateRead;
  return value===true||value===1;
}
// Upstream uses the day component of java.time.Period, not total elapsed days.
function periodDays(start:unknown,today:Date):number {
  const iso=typeof start==='string'?/^(\d{4})-(\d{2})-(\d{2})$/.exec(start):null;
  const date=start&&typeof start==='object'?start as {year?:number;month?:number;day?:number}:undefined;
  const [y,m,d]=(iso?iso.slice(1):[date?.year,date?.month,date?.day]).map(Number);
  const stamp=(year:number,month:number,day:number)=>Date.UTC(year,month-1,day);
  const begin=new Date(stamp(y,m,d));
  if(begin.getUTCFullYear()!==y||begin.getUTCMonth()+1!==m||begin.getUTCDate()!==d)return 0;
  const ey=today.getFullYear(),em=today.getMonth()+1,ed=today.getDate();
  const months=(ey-y)*12+em-m,days=ed-d;
  if(months>0&&days<0){
    const last=new Date(stamp(ey,em,0)).getUTCDate();
    return (stamp(ey,em,ed)-stamp(ey,em-1,Math.min(d,last)))/86400000;
  }
  return months<0&&days>0?days-new Date(stamp(ey,em+1,0)).getUTCDate():days;
}
function shelfChapterCount(book:Book,today:Date):number {
  const total=readingCatalog(book).total||Number(book.legacy?.totalChapterNum)||0;
  const config=originalReadConfig(book.legacy?.readConfig);
  if(config.readSimulating!==true)return total;
  const elapsed=periodDays(config.startDate,today)+1;
  return Math.min(total,Math.max(0,Number(config.startChapter??0)+elapsed*Number(config.dailyChapters??3)));
}
function shelfChapter(book:Book):number {
  return book.chapters.length?book.chapter:book.legacyPosition?.chapter??book.chapter;
}
function hasShelfPosition(book:Book):boolean {
  const chapter=shelfChapter(book);
  const anchor=book.legacyPosition?.chapter===chapter?book.legacyPosition:book.syncPosition;
  return readingCatalog(book,chapter).chapter>0||book.offset>0||(anchor?.chapter===chapter&&anchor.position>0);
}
export function shelfSummary(books:readonly Book[]){
  let recent:Book|undefined,readingCount=0;
  for(const book of books){
    const started=hasShelfPosition(book);
    if(started)readingCount++;
    if(!recent){recent=book;continue;}
    const order=Number(started)-Number(hasShelfPosition(recent))
      ||(book.lastRead||0)-(recent.lastRead||0)
      ||(book.added||0)-(recent.added||0);
    if(order>0||(!order&&book.id<recent.id))recent=book;
  }
  return {recent,readingCount};
}
// This row follows the shelf's chapter scale, not the reader's fractional page position.
export function shelfRecentProgress(book:Book,today=new Date()):number {
  if(!hasShelfPosition(book))return 0;
  const count=shelfChapterCount(book,today);
  if(count<=1)return 100;
  return Math.max(0,Math.min(100,Math.round(readingCatalog(book,shelfChapter(book)).chapter/(count-1)*100)))||0;
}
export function booksForShelfUpdate(books:Book[],group:BookGroup|undefined,today=new Date()):Book[] {
  const caughtUpOnly=groupOnlyUpdateRead(group);
  return books.filter(book=>{
    if(book.kind!=='online'||book.canUpdate===false)return false;
    if(!caughtUpOnly)return true;
    return shelfChapterCount(book,today)-(book.legacyPosition?.chapter??book.chapter)-1<=0;
  });
}
export function isUserBookGroup(group:BookGroup):boolean {
  return !/^legado-group--\d+$/.test(group.id)||group.id==='legado-group--9223372036854775808';
}
export function bookInGroup(book:Book,selected:string,groups:BookGroup[]):boolean {
  if(selected==='全部')return true;
  if(['未读','在读','已读'].includes(selected))return smartGroup(book)===selected;
  const legacy=(book as Book&{legacy?:Record<string,any>}).legacy;
  const type=Number(legacy?.type??(book.kind==='online'?8:264)),local=!!(type&256);
  const {total,chapter}=readingCatalog(book,book.legacyPosition?.chapter??book.chapter);
  const count=total||Number(legacy?.totalChapterNum)||0;
  const grouped=(book.groups||[]).some(id=>groups.some(group=>group.id===id&&isUserBookGroup(group)));
  switch(selected){
    case 'legado-group--1':return true;
    case 'legado-group--2':return local;
    case 'legado-group--3':return !!(type&32);
    case 'legado-group--4':return !local&&!(type&(32|4))&&!grouped;
    case 'legado-group--5':return local&&!grouped;
    case 'legado-group--6':return !!(type&4);
    case 'legado-group--7':return !!(type&64);
    case 'legado-group--8':return !!(type&8);
    case 'legado-group--11':return !!(type&16);
    case 'legado-group--20':return count>0&&chapter>0&&chapter<count-1;
    case 'legado-group--21':return chapter===0&&book.offset===0&&(book.legacyPosition?.position??0)===0;
    case 'legado-group--22':return count>0&&chapter>=count-1;
    case 'legado-group--23':return count>0&&chapter>=count-1&&book.canUpdate!==false;
    case 'legado-group--24':return count>0&&chapter>=count-1&&book.canUpdate===false;
    default:return (book.groups||[]).includes(selected);
  }
}

export function shelfSortDirection(sort:Settings['shelfSort'],direction:Settings['shelfSortDirection']):'asc'|'desc' {
  return direction==='asc'||direction==='desc'?direction:['name','author','manual'].includes(sort)?'asc':'desc';
}
export function sortBooks(books:Book[],sort:Settings['shelfSort'],direction?:Settings['shelfSortDirection']):Book[] {
  const sign=shelfSortDirection(sort,direction)==='asc'?1:-1;
  return [...books].sort((a,b)=>{
    const pinned=Number(!!b.pinned)-Number(!!a.pinned);if(pinned)return pinned;
    let value:number;
    switch(sort) {
      case 'updated':value=(a.latestChapterTime||0)-(b.latestChapterTime||0);break;
      case 'name':value=a.name.localeCompare(b.name,'zh-CN',{numeric:true});break;
      case 'author':value=a.author.localeCompare(b.author,'zh-CN',{numeric:true});break;
      case 'manual':value=(a.order??a.added)-(b.order??b.added);break;
      case 'combined':value=Math.max(a.latestChapterTime||0,a.lastRead)-Math.max(b.latestChapterTime||0,b.lastRead);break;
      default:value=a.lastRead-b.lastRead||a.added-b.added;
    }
    return sign*value;
  });
}
export function unreadChapters(book:Book):number {
  const {total,chapter}=readingCatalog(book);
  return book.finished?0:Math.max(0,total-chapter-1);
}
