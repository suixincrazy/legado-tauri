import { openDB } from 'idb';
import {speechBookIdentity,speechChapterIdentity,speechSessionIdentity} from './speech-book-model';
import {withChapterContent} from './chapter-word-count';
import {applySourceCheckResult} from './source-check-annotations';
import {FILENAME_RULE_KEY,validateFilenameRule} from './filename-rule-model';
import {validateRemoteBooksConfig} from './remote-books-model';
import {originalBookBytes} from './local-book-file';
import {validateArchiveOrigin} from './local-zip-model';
import {directoryGroupName,type DirectoryImportGroup} from './directory-group';
import {validateRssHistory} from './rss-history';
import {inFeedScope,sortFeeds,type FeedScope,type FeedBatchAction} from './rss-management';
import {validateFeedDocument} from './rss-transfer';
import {rssEditorChanges,rssEditorAddress,validateRssEditorRules,type RssSourceDraft} from './rss-source-editor';
import {validRssArticleStyle} from './rss-presentation';
import {defaultFavoriteGroup,articleKey,articleSnapshot,validateFavorites,type FeedArticle,type RssFavorite} from './rss-favorites';
import {sortBooks,shelfSortDirection,validChapterTime,validShelfFolderLayouts,validShelfLandscapeLayout,validShelfListColumns} from './bookshelf-model';
import {isCardColor} from './shelf-card-colors';
import {isTagColor} from './shelf-tag-colors';
import {originalRecordIdentity,readingRecordGroup,readingRecordSnapshot} from './reading-records';
import {updatedBook} from './book-update';
import { bookSourceCover, hasCoverOverrides, withEditedCover, DEFAULT_SETTINGS, MAIN_PAGES, NAVIGATION_ANIMATIONS, NAVIGATION_LABEL_MODES, SHELF_LIST_WIDTH, SHELF_GRID_SIZING, SHELF_GRID_WIDTH, isNavigationOrder, type Book, type BookGroup, type Chapter, type Source, type Settings, type ReadingRecord, type RecordDisplay, type Feed } from './model';
import {validateGroupCover} from './group-cover';
import {decodeNavigationIcons,validateNavigationIcons} from './navigation-icons';
import {decodeNavigationIconPacks,validateNavigationIconPacks} from './navigation-icon-packs';
import { parseReplaceRules } from './replacement-engine';
import { parseThemes,dayTheme,nightTheme,defaultCover,defaultThemes,mergeThemeImport } from './theme-model';
import { mergeDictRules, parseDictRules, type DictRule } from './dictionary';
import { parseHighlightRules } from './highlight-engine';
import {HTTP_TTS_KEY,parseHttpTtsRules,mergeHttpTtsImport,type HttpTtsRule} from './http-tts-rules';
import {httpSpeechSnapshot} from './http-read-aloud';
import {validateHttpTtsSelections} from './http-tts-catalog';
import { parseTxtRules,defaultTxtRules,mergeTxtRuleImport } from './txt-rules-engine';
import {strFromU8,unzipSync} from 'fflate';
import {copyBackupData} from './backup-json';
import {createSubscription,filterSubscriptions,mergeSubscriptionEdit,mergeSubscriptions,migrateSourceSubscriptions,recordSubscriptionImport,renumberSubscriptionEntries,reorderSubscriptionEntries,SUBSCRIPTION_ERRORS,subscriptionKey,subscriptionSnapshot,updateBookSubscription,validateSubscriptions,type SourceSubscription} from './source-subscriptions';
import {rssFeed,type RuleSubscriptionImport} from './rule-subscription-import';
import {mergeSourceImport} from './source-import';
import {clearExploreCache} from './source-explore-cache';
import {createId,UNDERLINE_MODES,UNDERLINE_WIDTH,UNDERLINE_DISTANCE} from './model';
import {sourceSnapshot,type SourceCheckResult,type SourceCheckTarget} from './source-check-model';
import type {SourceChange} from './library-source-change';
import {checkSourceCancelled} from './source-trace';
import {SOURCE_CHECK_OPTIONS_KEY,defaultSourceCheckOptions,validateSourceCheckOptions,type SourceCheckOptions} from './source-check-options';
import {validBookmark,detachedMark,detachBookmark,reconcileBookmarks,recordIdentity,type DetachedBookmark,type LegadoBookmark} from './bookmarks';

const db = openDB('legado-reader', 6, { upgrade(database) {
  for (const name of ['books', 'sources', 'settings', 'records', 'feeds', 'sourceState','backups','rssFavorites']) if (!database.objectStoreNames.contains(name)) database.createObjectStore(name);
  if(!database.objectStoreNames.contains('rssHistory'))database.createObjectStore('rssHistory').createIndex('readAt','readAt');
  if(!database.objectStoreNames.contains('sourceRevisions'))database.createObjectStore('sourceRevisions');
} });
export async function clearReadingRecords(){
  const tx=(await db).transaction('records','readwrite');
  try{
    const count=await tx.store.count();
    if(count)await tx.store.clear();
    await tx.done;return count;
  }catch(error){
    try{tx.abort();}catch{/* The database may already have aborted. */}
    await tx.done.catch(()=>{});throw error;
  }
}
export function deleteBookReadingRecords(key:string){return changeBookReadingRecords(key);}
export function deleteSelectedReadingRecords(keys:readonly string[]){return changeBookReadingRecords(keys);}
export async function editBookReadingRecords(key:string,display:RecordDisplay){
  const name=display.name.trim();
  if(!name)throw new Error('书名不能为空');
  return changeBookReadingRecords(key,{name,...(display.author===undefined?{}:{author:display.author.trim()})});
}
async function changeBookReadingRecords(key:string|readonly string[],display?:RecordDisplay){
  const selected=new Set(typeof key==='string'?[key]:key);
  const tx=(await db).transaction(['books','records'],'readwrite');
  try{
    const books:Book[]=await tx.objectStore('books').getAll(),records:ReadingRecord[]=[];
    let count=0,matched=0,cursor=await tx.objectStore('records').openCursor();
    while(cursor){
      let record:ReadingRecord=cursor.value;
      const group=readingRecordGroup(record,books);
      if(!selected.has(group.key))records.push(record);
      else{
        matched++;
        if(!display){await cursor.delete();count++;}
        else{
          if(group.name!==display.name||group.author!==display.author){
            record={...record,display};await cursor.update(record);count++;
          }
          records.push(record);
        }
      }
      cursor=await cursor.continue();
    }
    await tx.done;return {count,matched,books,records};
  }catch(error){
    try{tx.abort();}catch{/* The database may already have aborted. */}
    await tx.done.catch(()=>{});throw error;
  }
}
export async function selectedFeedSources(ids:readonly string[],scope:FeedScope,query=''){
  const requested=new Set(ids),tx=(await db).transaction('feeds','readonly');
  const feeds=sortFeeds(await tx.store.getAll()).filter(feed=>requested.has(feed.id)&&inFeedScope(feed,scope,query));
  await tx.done;return {feeds,skipped:requested.size-feeds.length};
}
export async function deleteFeedSources(ids:readonly string[],scope:FeedScope,query=''){
  const changedIds:string[]=[];let skipped=0;
  const tx=(await db).transaction('feeds','readwrite');
  try{
    for(const id of new Set(ids)){
      const feed:Feed|undefined=await tx.store.get(id);
      if(!feed||!inFeedScope(feed,scope,query)){skipped++;continue;}
      await tx.store.delete(id);changedIds.push(id);
    }
    await tx.done;return {changedIds,skipped};
  }catch(error){
    try{tx.abort();}catch{/* The database may already have aborted. */}
    await tx.done.catch(()=>{});throw error;
  }
}
export async function importFeedDocument(value:unknown,overwrite=false){
  const feeds=validateFeedDocument(value),tx=(await db).transaction('feeds','readwrite');
  const changedIds:string[]=[];let added=0,replaced=0,skipped=0;
  try{
    for(const feed of feeds){
      const existing:Feed|undefined=await tx.store.get(feed.id);
      if(existing&&!overwrite){skipped++;continue;}
      await tx.store.put(feed,feed.id);changedIds.push(feed.id);if(existing)replaced++;else added++;
    }
    await tx.done;return {changedIds,added,replaced,skipped};
  }catch(error){
    try{tx.abort();}catch{/* The database may already have aborted. */}
    await tx.done.catch(()=>{});throw error;
  }
}
export async function saveFeedSettings(id:string,changes:Partial<Pick<Feed,'name'|'enabled'|'groups'>>){
  const patch={...changes};
  if(patch.name!==undefined){patch.name=patch.name.trim();if(!patch.name)throw new Error('请输入订阅名称');}
  const tx=(await db).transaction('feeds','readwrite'),feed:Feed|undefined=await tx.store.get(id);
  if(!feed){await tx.done;throw new Error('订阅源已移除');}
  await tx.store.put({...feed,...patch},id);await tx.done;
}
export async function saveFeedSource(original:Feed|null,draft:RssSourceDraft,addressConfirmed=false){
  const {native,rules}=rssEditorChanges(original,draft);
  if(original&&native.url!==undefined&&native.url!==original.url&&!addressConfirmed)throw new Error('请确认更改订阅地址');
  const tx=(await db).transaction('feeds','readwrite');
  try{
    const current:Feed|undefined=original?await tx.store.get(original.id):undefined;
    if(original&&!current)throw new Error('订阅源已移除，请重新打开管理页');
    const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
    if(original&&current){
      for(const key of Object.keys(native) as (keyof typeof native)[])if(!equal(current[key],original[key])&&!equal(current[key],native[key]))throw new Error('订阅源已在其他位置修改，请重新打开编辑');
      for(const key of Object.keys(rules) as (keyof typeof rules)[])if(!equal(current.legacy?.[key],original.legacy?.[key])&&!equal(current.legacy?.[key],rules[key]===''?undefined:rules[key]))throw new Error('订阅规则已在其他位置修改，请重新打开编辑');
    }
    const next:Feed=current?{...current,...native}:{id:native.url!,url:native.url!,name:native.name!,groups:native.groups,enabled:native.enabled,...native.articleStyle!==undefined?{articleStyle:native.articleStyle}:{}};
    if(!original||next.url!==current!.url){
      const identity=(url:string)=>{try{return rssEditorAddress(url.trim());}catch{return url.trim();}};
      if((await tx.store.getAll() as Feed[]).some(feed=>feed.id!==current?.id&&(feed.id===next.id||identity(feed.url)===identity(next.url))))throw new Error('此地址已存在订阅源，请编辑已有源');
    }
    if(Object.keys(rules).length||next.legacy&&next.url!==current?.url){
      next.legacy={...next.legacy,sourceUrl:next.url};
      for(const [key,value] of Object.entries(rules)){if(value!=='')next.legacy[key]=value;else delete next.legacy[key];}
    }
    if(Object.keys(rules).length||native.url!==undefined)validateRssEditorRules(next);
    validateFeedDocument({format:'legado-feeds',version:1,feeds:[next]});
    const changed=!equal(next,current);if(changed)await tx.store.put(next,next.id);
    await tx.done;return {feed:next,changedIds:changed?[next.id]:[]};
  }catch(error){try{tx.abort();}catch{/* The transaction may already have aborted. */}await tx.done.catch(()=>{});throw error;}
}
export async function applyFeedBatch(ids:readonly string[],scope:FeedScope,action:FeedBatchAction,query=''){
  const group='group' in action?action.group.trim():'';
  if('group' in action&&(!group||/[\r\n]/.test(group)))throw new Error('请输入一个分组名称');
  const changedIds:string[]=[];let unchanged=0,skipped=0;
  const tx=(await db).transaction('feeds','readwrite');
  try{
    for(const id of new Set(ids)){
      const feed:Feed|undefined=await tx.store.get(id);
      if(!feed||!inFeedScope(feed,scope,query)){skipped++;continue;}
      let next:Feed;
      if(action.type==='enable'||action.type==='disable'){
        const enabled=action.type==='enable';
        if((feed.enabled!==false)===enabled){unchanged++;continue;}
        next={...feed,enabled};
      }else{
        const groups=feed.groups||[],add=action.type==='addGroup';
        if(groups.includes(group)===add){unchanged++;continue;}
        next={...feed,groups:add?[...groups,group]:groups.filter(name=>name!==group)};
      }
      await tx.store.put(next,id);changedIds.push(id);
    }
    await tx.done;
  }catch(error){
    try{tx.abort();}catch{/* The database may already have aborted. */}
    await tx.done.catch(()=>{});throw error;
  }
  return {changedIds,unchanged,skipped};
}
export async function moveFeedSources(ids:readonly string[],scope:FeedScope,position:'top'|'bottom',query=''){
  const requested=new Set(ids),tx=(await db).transaction('feeds','readwrite');
  try{
    const current=sortFeeds(await tx.store.getAll()),selected=current.filter(feed=>requested.has(feed.id)&&inFeedScope(feed,scope,query));
    const picked=new Set(selected.map(feed=>feed.id)),others=current.filter(feed=>!picked.has(feed.id));
    const next=position==='top'?[...selected,...others]:[...others,...selected];
    const changedIds=next.filter((feed,index)=>picked.has(feed.id)&&current[index].id!==feed.id).map(feed=>feed.id);
    if(changedIds.length){
      for(const [order,feed] of next.entries())if(feed.order!==order)await tx.store.put({...feed,order},feed.id);
    }
    await tx.done;return {changedIds,unchanged:selected.length-changedIds.length,skipped:requested.size-selected.length};
  }catch(error){
    try{tx.abort();}catch{/* The database may already have aborted. */}
    await tx.done.catch(()=>{});throw error;
  }
}
export async function addUngroupedFeedGroup(value:string){
  const group=value.trim();
  if(!group||/[\r\n]/.test(value))throw new Error('请输入一个分组名称');
  const changedIds:string[]=[],tx=(await db).transaction('feeds','readwrite');
  try{
    for(const feed of await tx.store.getAll() as Feed[]){
      if(!inFeedScope(feed,'ungrouped'))continue;
      await tx.store.put({...feed,groups:[group]},feed.id);changedIds.push(feed.id);
    }
    await tx.done;return {changedIds};
  }catch(error){
    try{tx.abort();}catch{/* The database may already have aborted. */}
    await tx.done.catch(()=>{});throw error;
  }
}
export async function removeFeedGroups(groups:readonly string[]){
  if(groups.some(group=>!group.trim()||/[\r\n]/.test(group)))throw new Error('请输入一个分组名称');
  const requested=new Set(groups),removed=new Set<string>(),changedIds:string[]=[];
  const tx=(await db).transaction('feeds','readwrite');
  try{
    for(const feed of await tx.store.getAll() as Feed[]){
      if(!feed.groups?.some(group=>requested.has(group)))continue;
      for(const group of feed.groups)if(requested.has(group))removed.add(group);
      await tx.store.put({...feed,groups:feed.groups.filter(group=>!requested.has(group))},feed.id);changedIds.push(feed.id);
    }
    await tx.done;return {changedIds,removedGroups:[...requested].filter(group=>removed.has(group)),missingGroups:[...requested].filter(group=>!removed.has(group))};
  }catch(error){
    try{tx.abort();}catch{/* The database may already have aborted. */}
    await tx.done.catch(()=>{});throw error;
  }
}
export async function changeFeedGroup(group:string,newGroup:string|null){
  const name=newGroup?.trim()??null;
  if(!group.trim()||/[\r\n]/.test(group)||(name!==null&&(!name||/[\r\n]/.test(name))))throw new Error('请输入一个分组名称');
  const changedIds:string[]=[];let unchanged=0;
  const tx=(await db).transaction('feeds','readwrite');
  try{
    const feeds:Feed[]=await tx.store.getAll();
    for(const feed of feeds){
      if(!feed.groups?.includes(group))continue;
      if(group===name){unchanged++;continue;}
      const groups=feed.groups.filter(value=>value!==group);
      if(name!==null&&!groups.includes(name))groups.push(name);
      await tx.store.put({...feed,groups},feed.id);changedIds.push(feed.id);
    }
    await tx.done;
  }catch(error){
    try{tx.abort();}catch{/* The database may already have aborted. */}
    await tx.done.catch(()=>{});throw error;
  }
  return {changedIds,unchanged};
}
export async function recordRssRead(article:FeedArticle){
  if(!article.url)return;
  const tx=(await db).transaction(['settings','rssHistory'],'readwrite');
  if((await tx.objectStore('settings').get('reader'))?.rssHistoryEnabled!==false){
    const store=tx.objectStore('rssHistory'),latest=await store.index('readAt').openKeyCursor(null,'prev');
    const existing=await store.get(articleKey(article));
    const row={...articleSnapshot(article),...article.body===undefined&&existing?.body!==undefined?{body:existing.body,...existing.bodyHtml!==undefined?{bodyHtml:existing.bodyHtml}:{}}:{},readAt:Math.min(8640000000000000,Math.max(Date.now(),Number(latest?.key??-1)+1))};
    validateRssHistory([row]);await store.put(row,articleKey(row));
  }
  await tx.done;
}
export async function clearRssHistory(sourceUrl=''){
  const tx=(await db).transaction('rssHistory','readwrite');
  if(!sourceUrl)await tx.store.clear();
  else await tx.store.delete(IDBKeyRange.bound([sourceUrl],[sourceUrl,[]],false,true));
  await tx.done;
}
export async function saveRssArticleBody(article:FeedArticle,body:string,signal?:AbortSignal,bodyHtml?:string){
  if(signal?.aborted)throw new DOMException('正文加载已停止','AbortError');
  const tx=(await db).transaction(['rssFavorites','rssHistory','settings'],'readwrite');
  const abort=()=>{try{tx.abort();}catch{/* The transaction may already have committed. */}};
  signal?.addEventListener('abort',abort,{once:true});
  try{
    const key=articleKey(article),enabled=(await tx.objectStore('settings').get('reader'))?.rssHistoryEnabled!==false;
    for(const name of ['rssFavorites','rssHistory'] as const){
      const store=tx.objectStore(name),row=await store.get(key);
      if(signal?.aborted)throw new DOMException('正文加载已停止','AbortError');
      if(row&&(name!=='rssHistory'||enabled)){
        const updated={...row,body};delete updated.bodyHtml;if(bodyHtml!==undefined)updated.bodyHtml=bodyHtml;
        if(name==='rssFavorites')validateFavorites([updated]);else validateRssHistory([updated]);
        await store.put(updated,key);
      }
    }
    await tx.done;
  }catch(error){abort();await tx.done.catch(()=>{});throw error;}
  finally{signal?.removeEventListener('abort',abort);}
}
export async function saveRssFavorite(article:FeedArticle,edit?:{title:string;group:string}){
  const key=articleKey(article);
  const tx=(await db).transaction('rssFavorites','readwrite'),existing:RssFavorite|undefined=await tx.store.get(key);
  if(edit&&!existing)throw new Error('收藏已移除，请重新打开文章');
  if(!existing||edit){
    const row={...articleSnapshot(existing??article),title:edit?.title.trim()||existing?.title||article.title,group:edit?.group.trim()||existing?.group||defaultFavoriteGroup,savedAt:existing?.savedAt??Date.now()};
    validateFavorites([row]);await tx.store.put(row,key);
  }
  await tx.done;
}
export type FavoriteRemoval={article:FeedArticle}|{group:string}|'all';
export async function removeRssFavorites(target:FavoriteRemoval){
  const tx=(await db).transaction('rssFavorites','readwrite');
  if(target==='all')await tx.store.clear();
  else if('article' in target)await tx.store.delete(articleKey(target.article));
  else for(const row of await tx.store.getAll() as RssFavorite[])if(row.group===target.group)tx.store.delete(articleKey(row));
  await tx.done;
}
export async function all<T>(store: string): Promise<T[]> { return (await db).getAll(store); }
export async function get<T>(store:string,key:string):Promise<T|undefined>{return (await db).get(store,key);}
export async function put(store: string, key: string, value: unknown) {
  if(store==='settings'&&key===HTTP_TTS_KEY){const tx=(await db).transaction(['settings','sourceState'],'readwrite');await clearChangedHttpTtsSessions(tx,value as HttpTtsRule[]);const result=await tx.objectStore('settings').put(value,key);await tx.done;window.dispatchEvent(new Event('legado-http-tts-change'));return result;}
  if(store!=='sources'){const result=await (await db).put(store,value,key);if(store==='settings'&&key===HTTP_TTS_KEY)window.dispatchEvent(new Event('legado-http-tts-change'));return result;}
  const tx=(await db).transaction(['sources','sourceRevisions'],'readwrite');
  const result=await tx.objectStore('sources').put(value,key);tx.objectStore('sourceRevisions').put(createId(),key);await tx.done;await clearExploreCache([key]);return result;
}
export async function remove(store: string, key: string) {
  if(store==='settings'&&key===HTTP_TTS_KEY){const tx=(await db).transaction(['settings','sourceState'],'readwrite');await clearChangedHttpTtsSessions(tx,[]);await tx.objectStore('settings').delete(key);await tx.done;window.dispatchEvent(new Event('legado-http-tts-change'));return;}
  if(store!=='sources'){await (await db).delete(store,key);if(store==='settings'&&key===HTTP_TTS_KEY)window.dispatchEvent(new Event('legado-http-tts-change'));return;}
  const tx=(await db).transaction(['sources','sourceRevisions'],'readwrite');tx.objectStore('sources').delete(key);tx.objectStore('sourceRevisions').delete(key);await tx.done;await clearExploreCache([key]);
}
export async function saveShelfOrder(orderedIds:string[],direction?:Settings['shelfSortDirection']) {
  const tx=(await db).transaction('books','readwrite'),store=tx.objectStore('books');
  const books=sortBooks(await store.getAll(),'manual'),byId=new Map(books.map(book=>[book.id,book]));
  const requested=[...new Set(orderedIds)].filter(id=>byId.has(id));
  const ids=[true,false].flatMap(pinned=>{const part=requested.filter(id=>!!byId.get(id)!.pinned===pinned);return shelfSortDirection('manual',direction)==='desc'?part.reverse():part;}),selected=new Set(ids);
  const changed=new Map<string,number>();let next=0;
  const merged=books.map(book=>selected.has(book.id)?byId.get(ids[next++])!:book);
  if(merged.some((b,i)=>b.id!==books[i].id)){
    for(const [i,book] of merged.entries())if(book.order!==i+1){changed.set(book.id,i+1);store.put({...book,order:i+1},book.id);}
  }
  await tx.done;return changed;
}
export async function setBookReadingRecord(id:string,enabled:boolean):Promise<Book> {
  const tx=(await db).transaction('books','readwrite');
  try{
    const current:Book|undefined=await tx.store.get(id);
    if(!current)throw new Error('这本书已不在书架');
    const book=current.readingRecordEnabled===enabled?current:{...current,readingRecordEnabled:enabled};
    if(book!==current)await tx.store.put(book,id);
    await tx.done;return book;
  }catch(error){
    try{tx.abort();}catch{/* The database may already have aborted. */}
    await tx.done.catch(()=>{});throw error;
  }
}
export async function updateBookCoverIfUnchanged(expected:Book,change:{image:string}|'restore'|'restore-source',signal?:AbortSignal):Promise<Book|undefined>{
  const database=await db;
  if(signal?.aborted)throw new DOMException('封面操作已取消','AbortError');
  const tx=database.transaction('books','readwrite');
  const abort=()=>{try{tx.abort();}catch{/* The write has already committed. */}};
  signal?.addEventListener('abort',abort,{once:true});
  try{
    const current:Book|undefined=await tx.store.get(expected.id);
    const same=(a:unknown,b:unknown)=>(a??undefined)===(b??undefined);
    if(!current||!same(current.sourceUrl,expected.sourceUrl)||!same(current.url,expected.url)||!same(current.cover,expected.cover)
      ||!same(current.sourceCoverUrl,expected.sourceCoverUrl)
      ||!same(current.persistedCoverUrl,expected.persistedCoverUrl)
      ||['origin','coverUrl','customCoverUrl','persistedCoverUrl'].some(key=>!same(current.legacy?.[key],expected.legacy?.[key]))){
      await tx.done;return undefined;
    }
    let next=current;
    if(change==='restore-source'){
      if(!hasCoverOverrides(current)){await tx.done;return undefined;}
      next=withEditedCover(current,bookSourceCover(current)??'');
    }else if(change==='restore'){
      if(!current.persistedCoverUrl){await tx.done;return undefined;}
      delete current.persistedCoverUrl;
      delete current.legacy?.persistedCoverUrl;
    }else current.persistedCoverUrl=change.image;
    await tx.store.put(next,next.id);await tx.done;return next;
  }catch(error){abort();await tx.done.catch(()=>{});throw error;}
  finally{signal?.removeEventListener('abort',abort);}
}
export async function saveBook(book:Book,change?:SourceChange) {
  const database=await db;
  checkSourceCancelled(change?.signal);
  const tx=database.transaction(change?['books','settings','sources']:['books','settings'],'readwrite');
  const abort=()=>{try{tx.abort();}catch{/* A completed write stays committed. */}};
  change?.signal.addEventListener('abort',abort,{once:true});
  try{
    const books=tx.objectStore('books'),settings=tx.objectStore('settings');
    if(change){
      const current=await books.get(book.id),source=await tx.objectStore('sources').get(change.source.bookSourceUrl);
      if(!current||JSON.stringify(current)!==JSON.stringify(change.previous))throw Error('书籍已变化，请重新换源');
      if(!source||sourceSnapshot(source)!==sourceSnapshot(change.source))throw Error('目标书源已变化，请重新选择');
    }
    const pending:DetachedBookmark[]=await settings.get('detachedBookmarks')||[],result=reconcileBookmarks([book],pending);
    await books.put(result.books[0],book.id);
    if(pending.length!==result.detached.length)await settings.put(result.detached,'detachedBookmarks');
    await tx.done;
    return {book:result.books[0],detached:result.detached};
  }catch(error){
    abort();await tx.done.catch(()=>{});checkSourceCancelled(change?.signal);throw error;
  }finally{change?.signal.removeEventListener('abort',abort);}
}
export async function saveSearchBook(target:SourceCheckTarget,book:Book,changes:Record<string,{value:unknown;expires?:number}>,signal:AbortSignal):Promise<Book>{
  checkSourceCancelled(signal);const database=await db;checkSourceCancelled(signal);
  const tx=database.transaction(['books','settings','sources','sourceRevisions','sourceState'],'readwrite');
  const abort=()=>{try{tx.abort();}catch{/* A committed add is complete. */}};signal.addEventListener('abort',abort,{once:true});
  try{
    const key=target.source.bookSourceUrl,current=await tx.objectStore('sources').get(key),revision=await tx.objectStore('sourceRevisions').get(key);
    if(!current||revision!==target.revision||sourceSnapshot(current)!==sourceSnapshot(target.source))throw Error('书源已变化，请重新搜索');
    const books=tx.objectStore('books'),existing=(await books.getAll() as Book[]).find(item=>item.url===book.url&&item.sourceUrl===book.sourceUrl);
    if(existing){await tx.done;return existing;}
    const settings=tx.objectStore('settings'),pending:DetachedBookmark[]=await settings.get('detachedBookmarks')||[],result=reconcileBookmarks([book],pending);
    checkSourceCancelled(signal);await books.add(result.books[0],book.id);
    if(pending.length!==result.detached.length)settings.put(result.detached,'detachedBookmarks');
    if(Object.keys(changes).length){const states=tx.objectStore('sourceState');await states.put({...await states.get(key),...changes},key);}
    await tx.done;return result.books[0];
  }catch(error){abort();await tx.done.catch(()=>{});checkSourceCancelled(signal);throw error;}
  finally{signal.removeEventListener('abort',abort);}
}
export async function commitSpeechChapter(request:Book,index:number,text:string,target:SourceCheckTarget|undefined,original:Record<string,unknown>,changes:Record<string,unknown>,signal:AbortSignal):Promise<Book>{
  checkSourceCancelled(signal);const database=await db;checkSourceCancelled(signal);
  const tx=database.transaction(['books','settings','sources','sourceRevisions','sourceState'],'readwrite');
  const abort=()=>{try{tx.abort();}catch{/* The completed chapter is already committed. */}};signal.addEventListener('abort',abort,{once:true});
  try{
    const books=tx.objectStore('books'),current:Book|undefined=await books.get(request.id);
    if(!current||speechBookIdentity(current)!==speechBookIdentity(request)||speechChapterIdentity(current.chapters[index])!==speechChapterIdentity(request.chapters[index]))throw Error('书籍或章节已变化，请重新开始朗读');
    if(target){
      const key=target.source.bookSourceUrl,source=await tx.objectStore('sources').get(key),revision=await tx.objectStore('sourceRevisions').get(key);
      if(!source||revision!==target.revision||sourceSnapshot(source)!==sourceSnapshot(target.source))throw Error('书源已变化，请重新开始朗读');
      const shared=await tx.objectStore('settings').get('legacySourceState'),saved=await tx.objectStore('sourceState').get(key)||{},merged={...(shared?.sources?.includes(key)?shared.state:{}),...saved};
      if(speechSessionIdentity(merged)!==speechSessionIdentity(original))throw Error('书源登录或脚本状态已变化，请重新开始朗读');
      if(speechSessionIdentity(changes)!==speechSessionIdentity(original))await tx.objectStore('sourceState').put({...saved,...changes},key);
    }
    const prefs=await tx.objectStore('settings').get('reader'),next={...current,chapters:current.chapters.map((chapter,i)=>i===index?withChapterContent(chapter,text,prefs?.tocCountWords??true):chapter)};
    checkSourceCancelled(signal);await books.put(next,next.id);await tx.done;return next;
  }catch(error){abort();await tx.done.catch(()=>{});checkSourceCancelled(signal);throw error;}
  finally{signal.removeEventListener('abort',abort);}
}
export async function saveSpeechPosition(request:Book,chapter:number,anchor:{position:number;indent:number;titleVisible:boolean},valid=()=>true):Promise<Book>{
  const tx=(await db).transaction('books','readwrite');
  try{
    const current:Book|undefined=await tx.store.get(request.id);
    if(!valid())throw new DOMException('朗读已取消','AbortError');
    if(!current||speechBookIdentity(current)!==speechBookIdentity(request)||!current.chapters[chapter])throw new Error('书籍或目录已变化，请重新开始朗读');
    const next={...current,chapter,offset:0,lastRead:Date.now(),legacyPosition:{chapter,...anchor},syncPosition:{chapter,position:anchor.position}};
    delete next.hasNewChapters;
    await tx.store.put(next,next.id);await tx.done;return next;
  }catch(error){try{tx.abort();}catch{/* The transaction may already have aborted. */}await tx.done.catch(()=>{});throw error;}
}
export async function addBookCopy(book:Book,signal:AbortSignal,group?:DirectoryImportGroup) {
  const cancelled=()=>{if(signal.aborted)throw new DOMException('操作已取消','AbortError');};
  cancelled();const database=await db;cancelled();
  const tx=database.transaction(group?['books','settings']:['books'],'readwrite');
  const abort=()=>{try{tx.abort();}catch{/* A committed copy is already complete. */}};
  signal.addEventListener('abort',abort,{once:true});
  try{
    if(group){
      const settings=tx.objectStore('settings'),groups:BookGroup[]=await settings.get('bookGroups')||[];
      const current=groups.find(value=>value.id===group.id);
      if(group.created){
        if(!current)throw new Error('本批次分组已删除，请结束批次后重新选择剩余文件');
        if(current.name!==group.name)throw new Error('本批次分组已改名，请结束批次后重新选择剩余文件');
      }else{
        if(current)throw new Error('分组已变化，请结束批次后重新选择文件');
        const name=directoryGroupName(group.name,groups),order=groups.reduce((max,value)=>Number.isFinite(value.order)?Math.max(max,value.order):max,-1)+1;
        await settings.put([...groups,{id:group.id,name,order,show:true,enableRefresh:true}],'bookGroups');
      }
      book={...book,groups:[group.id]};
    }
    await tx.objectStore('books').add(book,book.id);await tx.done;
  }
  catch(error){abort();await tx.done.catch(()=>{});cancelled();throw error;}
  finally{signal.removeEventListener('abort',abort);}
}
export function sameShelfTarget(current:Book,request:Book){
  return current.kind==='online'&&current.canUpdate!==false&&current.url===request.url&&current.sourceUrl===request.sourceUrl;
}

type CatalogRefresh={
  target:SourceCheckTarget;signal:AbortSignal;
  original:Record<string,unknown>;changes:Record<string,unknown>;
};
export async function saveShelfCatalog(request:Book,fresh:Book,refresh?:CatalogRefresh):Promise<boolean>{
  const database=await db,signal=refresh?.signal;
  checkSourceCancelled(signal);
  const tx=database.transaction(refresh?['books','sources','sourceRevisions','settings','sourceState']:['books'],'readwrite');
  const abort=()=>{try{tx.abort();}catch{/* A completed catalog stays committed. */}};
  signal?.addEventListener('abort',abort,{once:true});
  try{
    const books=tx.objectStore('books'),current:Book|undefined=await books.get(request.id);
    if(!current||!sameShelfTarget(current,request)){await tx.done;return false;}
    if(refresh){
      const {target,original,changes}=refresh;
      const key=target.source.bookSourceUrl,source=await tx.objectStore('sources').get(key),revision=await tx.objectStore('sourceRevisions').get(key);
      if(!source||revision!==target.revision||sourceSnapshot(source)!==sourceSnapshot(target.source))throw Error('书源已变化，目录未保存');
      if(Object.keys(changes).length){
        const shared=await tx.objectStore('settings').get('legacySourceState'),states=tx.objectStore('sourceState');
        const saved=await states.get(key)||{},state={...(shared?.sources?.includes(key)?shared.state:{}),...saved};
        if(Object.keys(changes).some(k=>JSON.stringify(state[k])!==JSON.stringify(original[k])))throw Error('书源状态已变化，请重试');
        await states.put({...saved,...changes},key);
      }
    }
    const merged=updatedBook(current,fresh);
    if(refresh){
      if(current.name.trim())merged.name=current.name;
      if(current.author.trim())merged.author=current.author;
      if(current.intro!==request.intro||!fresh.intro)merged.intro=current.intro;
      if(JSON.stringify(current.variables)!==JSON.stringify(request.variables))merged.variables=current.variables;
    }
    checkSourceCancelled(signal);
    await books.put(merged,current.id);await tx.done;return true;
  }catch(error){abort();await tx.done.catch(()=>{});checkSourceCancelled(signal);throw error;}
  finally{signal?.removeEventListener('abort',abort);}
}
export async function saveBookGroups(groups:BookGroup[],removed?:string) {
  if(!removed){await put('settings','bookGroups',groups);return;}
  const tx=(await db).transaction(['settings','books'],'readwrite');
  try{
    await tx.objectStore('settings').put(groups,'bookGroups');
    let cursor=await tx.objectStore('books').openCursor();
    while(cursor){
      const book:Book=cursor.value;
      if(book.groups?.includes(removed))await cursor.update({...book,groups:book.groups.filter(id=>id!==removed)});
      cursor=await cursor.continue();
    }
    await tx.done;
  }catch(error){
    try{tx.abort();}catch{/* Transaction already aborted. */}
    await tx.done.catch(()=>{});throw error;
  }
}
export async function removeBooks(ids:string[]) {
  const tx=(await db).transaction(['books','settings','records'],'readwrite'),books=tx.objectStore('books'),settings=tx.objectStore('settings'),records=tx.objectStore('records');
  const removed=new Map<string,Book>();
  const pending:DetachedBookmark[]=await settings.get('detachedBookmarks')||[],prefs={...DEFAULT_SETTINGS,...await settings.get('reader')};
  for(const id of ids){
    const book:Book|undefined=await books.get(id);if(!book)continue;
    pending.push(...book.bookmarks.map(mark=>detachBookmark(book,mark,{indent:prefs.textIndent,titleVisible:prefs.titleAlign!=='hidden'})));
    removed.set(id,book);books.delete(id);
  }
  if(removed.size)for(const record of await records.getAll() as ReadingRecord[]){
    const book=removed.get(record.bookId);if(!book)continue;
    const snapshot=readingRecordSnapshot(record,book);if(snapshot!==record)records.put(snapshot,record.id);
  }
  if(pending.length){
    const remaining:Book[]=await books.getAll(),result=reconcileBookmarks(remaining,pending);
    result.books.forEach((book,index)=>{if(book!==remaining[index])books.put(book,book.id);});
    settings.put(result.detached,'detachedBookmarks');
  }
  await tx.done;
}
export async function editLibraryBookmark(record:LegadoBookmark,change?:{bookText:string;content:string}) {
  if(change&&[change.bookText,change.content].some(value=>typeof value!=='string'))throw new Error('书签内容无效');
  const tx=(await db).transaction(['books','settings'],'readwrite'),books=tx.objectStore('books'),settings=tx.objectStore('settings');
  const pending:DetachedBookmark[]=await settings.get('detachedBookmarks')||[],key=recordIdentity(record);let found=false;
  const detached=pending.flatMap(value=>{
    if(recordIdentity(value.record)!==key)return [value];found=true;return change?[{...value,record:{...value.record,...change}}]:[];
  });
  if(found)settings.put(detached,'detachedBookmarks');
  for(const book of await books.getAll() as Book[]){
    if(book.name!==record.bookName||book.author!==record.bookAuthor||!book.bookmarks.some(mark=>mark.created===record.time))continue;
    found=true;books.put({...book,bookmarks:book.bookmarks.flatMap(mark=>mark.created!==record.time?[mark]:change?[{...mark,chapterName:record.chapterName,...change}]:[])},book.id);
  }
  await tx.done;if(!found)throw new Error('书签已变更，请重新打开');
}
export async function saveSources(sources: Source[], removeKeys: string[] = []) {
  const transaction = (await db).transaction(['sources','sourceRevisions'], 'readwrite'),store=transaction.objectStore('sources'),revisions=transaction.objectStore('sourceRevisions');
  for (const key of removeKeys) {store.delete(key);revisions.delete(key);}
  for (const source of sources) {store.put(source, source.bookSourceUrl);revisions.put(createId(),source.bookSourceUrl);}
  await transaction.done;
  await clearExploreCache([...removeKeys,...sources.map(source=>source.bookSourceUrl)]);
}
export async function sourceCheckTargets(sources:readonly Source[]):Promise<SourceCheckTarget[]> {
  const tx=(await db).transaction(['sources','sourceRevisions']);const targets:SourceCheckTarget[]=[];
  for(const source of sources){
    const current=await tx.objectStore('sources').get(source.bookSourceUrl);
    if(current&&sourceSnapshot(current)===sourceSnapshot(source))targets.push({source:current,revision:await tx.objectStore('sourceRevisions').get(source.bookSourceUrl)});
  }
  await tx.done;return targets;
}
export async function saveSourceCheck(target:SourceCheckTarget,result:SourceCheckResult,signal?:AbortSignal):Promise<boolean>{
  checkSourceCancelled(signal);const tx=(await db).transaction(['sources','sourceRevisions'],'readwrite');
  const abort=()=>{try{tx.abort();}catch{/* The transaction may already have completed. */}};
  signal?.addEventListener('abort',abort,{once:true});
  try{
    checkSourceCancelled(signal);const key=target.source.bookSourceUrl,current=await tx.objectStore('sources').get(key),revision=await tx.objectStore('sourceRevisions').get(key);
    if(!current||revision!==target.revision||sourceSnapshot(current)!==sourceSnapshot(target.source)){await tx.done;return false;}
    checkSourceCancelled(signal);await tx.objectStore('sources').put(applySourceCheckResult(current,result),key);
    await tx.objectStore('sourceRevisions').put(createId(),key);await tx.done;return true;
  }catch(error){abort();await tx.done.catch(()=>{});checkSourceCancelled(signal);throw error;}
  finally{signal?.removeEventListener('abort',abort);}
}
export async function saveEditedSource(source: Source, oldKey: string) {
  const tx = (await db).transaction(['sources', 'sourceRevisions', 'books', 'sourceState', 'settings'], 'readwrite');
  if (oldKey && oldKey !== source.bookSourceUrl) {
    if (await tx.objectStore('sources').get(source.bookSourceUrl)) { tx.abort(); throw new Error('此书源标识已存在'); }
    tx.objectStore('sources').delete(oldKey);tx.objectStore('sourceRevisions').delete(oldKey);
    for (const book of await tx.objectStore('books').getAll() as Book[]) if (book.sourceUrl === oldKey) tx.objectStore('books').put({ ...book, sourceUrl: source.bookSourceUrl }, book.id);
    const state = await tx.objectStore('sourceState').get(oldKey);
    if (state) { tx.objectStore('sourceState').put(state, source.bookSourceUrl); tx.objectStore('sourceState').delete(oldKey); }
    const shared = await tx.objectStore('settings').get('legacySourceState');
    if (shared?.sources?.includes(oldKey)) tx.objectStore('settings').put({ ...shared, sources: [...new Set(shared.sources.map((key: string) => key === oldKey ? source.bookSourceUrl : key))] }, 'legacySourceState');
  }
  tx.objectStore('sources').put(source, source.bookSourceUrl);tx.objectStore('sourceRevisions').put(createId(),source.bookSourceUrl);
  await tx.done;
  await clearExploreCache([oldKey,source.bookSourceUrl]);
}
export async function clearSourceState(key: string, prefix?: string) {
  const inherited=await sourceState(key);
  const transaction = (await db).transaction(['sourceState','settings'], 'readwrite'),store=transaction.objectStore('sourceState');
  if (!prefix) {
    store.delete(key);const shared=await transaction.objectStore('settings').get('legacySourceState');
    if(shared?.sources?.includes(key))transaction.objectStore('settings').put({...shared,sources:shared.sources.filter((source:string)=>source!==key)},'legacySourceState');
  }
  else {
    const state = await store.get(key) || {};
    for (const name of Object.keys(inherited)) if (name.startsWith(prefix)) state[name]={value:''};
    store.put(state, key);
  }
  await transaction.done;
  await clearExploreCache([key]);
}
export async function preference<T>(key: string, fallback: T): Promise<T> { return await (await db).get('settings', key) ?? fallback; }
export async function sourceCheckOptions():Promise<SourceCheckOptions>{return validateSourceCheckOptions(await preference(SOURCE_CHECK_OPTIONS_KEY,defaultSourceCheckOptions));}
export async function saveSourceCheckOptions(value:SourceCheckOptions,signal?:AbortSignal){
  const next=validateSourceCheckOptions(value);checkSourceCancelled(signal);
  const tx=(await db).transaction('settings','readwrite'),abort=()=>{try{tx.abort();}catch{/* The transaction may have completed. */}};
  signal?.addEventListener('abort',abort,{once:true});
  try{
    checkSourceCancelled(signal);const old=await tx.store.get(SOURCE_CHECK_OPTIONS_KEY);checkSourceCancelled(signal);
    const changed=JSON.stringify(validateSourceCheckOptions(old??defaultSourceCheckOptions))!==JSON.stringify(next);
    if(changed)await tx.store.put(next,SOURCE_CHECK_OPTIONS_KEY);await tx.done;return changed;
  }catch(error){abort();await tx.done.catch(()=>{});checkSourceCancelled(signal);throw error;}
  finally{signal?.removeEventListener('abort',abort);}
}
async function readSubscriptionsInTx(store:{get(key:string):Promise<any>}):Promise<SourceSubscription[]> {
  const preferences:Record<string,unknown>={};
  for(const key of ['sourceSubscriptions','sourceSubscriptionsVersion','legacyBackupFiles','legacyMigration'])preferences[key]=await store.get(key);
  migrateSourceSubscriptions(preferences);return preferences.sourceSubscriptions as SourceSubscription[]||[];
}
export async function sourceSubscriptions():Promise<SourceSubscription[]> {
  const tx=(await db).transaction('settings'),entries=await readSubscriptionsInTx(tx.store);
  await tx.done;return entries;
}
export async function saveSourceSubscriptions(entries:SourceSubscription[]) {
  const tx=(await db).transaction('settings','readwrite');tx.store.put(entries,'sourceSubscriptions');tx.store.put(1,'sourceSubscriptionsVersion');await tx.done;
}
export async function saveSourceSubscription(baseline:SourceSubscription|null,draft:SourceSubscription,now=Date.now()) {
  const tx=(await db).transaction('settings','readwrite');
  try{
    const current=await readSubscriptionsInTx(tx.store);
    const result=baseline?mergeSubscriptionEdit(current,baseline,draft):createSubscription(current,draft,now);
    if(result.changed){await tx.store.put(result.entries,'sourceSubscriptions');await tx.store.put(1,'sourceSubscriptionsVersion');}
    await tx.done;return result;
  }catch(error){try{tx.abort();}catch{/* The transaction may already have completed. */}await tx.done.catch(()=>{});throw error;}
}
export async function reorderSourceSubscriptions(key:string,target:string,after:boolean,baselineOrder?:readonly string[]) {
  const tx=(await db).transaction('settings','readwrite');
  try{
    const current=await readSubscriptionsInTx(tx.store);
    const result=reorderSubscriptionEntries(current,key,target,after,baselineOrder);
    if(result.changed){await tx.store.put(result.entries,'sourceSubscriptions');await tx.store.put(1,'sourceSubscriptionsVersion');}
    await tx.done;return result;
  }catch(error){try{tx.abort();}catch{/* The transaction may already have completed. */}await tx.done.catch(()=>{});throw error;}
}
export async function renumberSourceSubscriptions(baselineOrder?:readonly string[]) {
  const tx=(await db).transaction('settings','readwrite');
  try{
    const current=await readSubscriptionsInTx(tx.store);
    const result=renumberSubscriptionEntries(current,baselineOrder);
    if(result.changedCount){await tx.store.put(result.entries,'sourceSubscriptions');await tx.store.put(1,'sourceSubscriptionsVersion');}
    await tx.done;return result;
  }catch(error){try{tx.abort();}catch{/* The transaction may already have completed. */}await tx.done.catch(()=>{});throw error;}
}
export async function importBookSourcesWithSubscription(items:Source[],selectedUrls:Set<string>,overwrite:boolean,preserveState:boolean,subscriptionUrl='',subscriptionKeyId='',now=Date.now()) {
  const tx=(await db).transaction(['sources','sourceRevisions','settings'],'readwrite');
  try{
    const sources=tx.objectStore('sources'),settings=tx.objectStore('settings');
    const changes=mergeSourceImport(await sources.getAll(),items.filter(source=>selectedUrls.has(source.bookSourceUrl)),overwrite,preserveState);
    let entries:SourceSubscription[]|undefined;
    if(subscriptionUrl){
      const current=await readSubscriptionsInTx(settings);
      entries=updateBookSubscription(current,subscriptionUrl,changes.length,now,subscriptionKeyId);
      validateSubscriptions(entries);
    }
    for(const source of changes){await sources.put(source,source.bookSourceUrl);await tx.objectStore('sourceRevisions').put(createId(),source.bookSourceUrl);}
    if(entries){await settings.put(entries,'sourceSubscriptions');await settings.put(1,'sourceSubscriptionsVersion');}
    await tx.done;await clearExploreCache(changes.map(source=>source.bookSourceUrl));return {count:changes.length,entries};
  }catch(error){try{tx.abort();}catch{/* The transaction may already have completed. */}await tx.done.catch(()=>{});throw error;}
}
export async function deleteSourceSubscriptions(targets:SourceSubscription[],query='') {
  const tx=(await db).transaction('settings','readwrite');
  try{
    const current=await readSubscriptionsInTx(tx.store),requested=new Map(targets.map(row=>[subscriptionKey(row),subscriptionSnapshot(row)]));
    const visible=new Set(filterSubscriptions(current,query).map(subscriptionKey)),deletedKeys:string[]=[],counts=new Map<string,number>();
    for(const row of current){const key=subscriptionKey(row);counts.set(key,(counts.get(key)||0)+1);}
    const entries=current.filter(row=>{
      const key=subscriptionKey(row);
      if(!visible.has(key)||requested.get(key)!==subscriptionSnapshot(row)||counts.get(key)!==1)return true;
      deletedKeys.push(key);return false;
    });
    if(deletedKeys.length){await tx.store.put(entries,'sourceSubscriptions');await tx.store.put(1,'sourceSubscriptionsVersion');}
    await tx.done;return {entries,deletedKeys};
  }catch(error){try{tx.abort();}catch{/* The transaction may already have completed. */}await tx.done.catch(()=>{});throw error;}
}
async function clearChangedHttpTtsSessions(tx:any,next:HttpTtsRule[]){
  const previous:HttpTtsRule[]=await tx.objectStore('settings').get(HTTP_TTS_KEY)||[];
  const changed=previous.filter(rule=>httpSpeechSnapshot(rule)!==httpSpeechSnapshot(next.find(row=>row.id===rule.id)));
  if(!changed.length)return;
  const state=tx.objectStore('sourceState');for(const key of await state.getAllKeys())if(typeof key==='string'&&changed.some(rule=>key.startsWith(`http-tts:${rule.id}:`)))await state.delete(key);
}
export async function removeHttpTtsRule(id:number){
  const tx=(await db).transaction(['settings','sourceState'],'readwrite'),settings=tx.objectStore('settings');
  const rules:HttpTtsRule[]=await settings.get(HTTP_TTS_KEY)??[],next=rules.filter(row=>row.id!==id);
  await clearChangedHttpTtsSessions(tx,next);await settings.put(next,HTTP_TTS_KEY);await tx.done;window.dispatchEvent(new Event('legado-http-tts-change'));return next;
}
export async function commitHttpTtsSession(rule:HttpTtsRule,key:string,original:Record<string,unknown>,state:Record<string,unknown>,valid:()=>boolean,signal:AbortSignal){
  const tx=(await db).transaction(['settings','sourceState'],'readwrite'),abort=()=>{try{tx.abort();}catch{/* Already settled. */}};
  signal.addEventListener('abort',abort,{once:true});
  try{
    checkSourceCancelled(signal);
    const rules:HttpTtsRule[]=await tx.objectStore('settings').get(HTTP_TTS_KEY)||[],matches=rules.filter(row=>row.id===rule.id),current=await tx.objectStore('sourceState').get(key)||{};
    if(!valid()||matches.length!==1||httpSpeechSnapshot(matches[0])!==httpSpeechSnapshot(rule)||httpSpeechSnapshot(current)!==httpSpeechSnapshot(original))throw new Error('HTTP 朗读规则或登录状态已变化，请重新登录');
    checkSourceCancelled(signal);await tx.objectStore('sourceState').put(state,key);await tx.done;
  }catch(error){abort();await tx.done.catch(()=>{});checkSourceCancelled(signal);throw error;}finally{signal.removeEventListener('abort',abort);}
}
export async function importSubscribedRules(incoming:RuleSubscriptionImport,selected:Set<string>,key:string,preserve:boolean,baseline?:SourceSubscription,overwrite=true) {
  const tx=(await db).transaction(['settings','feeds','sources','sourceRevisions','sourceState'],'readwrite'),settings=tx.objectStore('settings');
  try{
    const current=await readSubscriptionsInTx(settings),matches=current.filter(row=>subscriptionKey(row)===key);
    if(!matches.length)throw new Error(SUBSCRIPTION_ERRORS.notFound);
    if(matches.length>1)throw new Error(SUBSCRIPTION_ERRORS.ambiguousKey);
    const entry=matches[0];
    if(baseline&&(entry.url!==baseline.url||(entry.type??0)!==(baseline.type??0)||(entry.js??'')!==(baseline.js??'')))throw new Error('订阅配置已变化，请重新获取规则');
    if((entry.type??0)!==3&&(entry.type??0)!==incoming.type)throw new Error('订阅类型已变化，请重新获取规则');
    let count=0;
    if(incoming.type===0){
      const sources=tx.objectStore('sources'),changes=mergeSourceImport(await sources.getAll(),incoming.items.filter(row=>selected.has(row.bookSourceUrl)),overwrite,preserve);
      count=changes.length;for(const source of changes){await sources.put(source,source.bookSourceUrl);await tx.objectStore('sourceRevisions').put(createId(),source.bookSourceUrl);}
    }else if(incoming.type===1){
      const feeds=tx.objectStore('feeds');
      for(const source of incoming.items)if(selected.has(source.sourceUrl)){await feeds.put(rssFeed(source,await feeds.get(source.sourceUrl),preserve),source.sourceUrl);count++;}
    }else if(incoming.type==='tts'){
      const result=mergeHttpTtsImport(await settings.get(HTTP_TTS_KEY)??[],incoming.items.filter(rule=>selected.has(String(rule.id))),overwrite);
      count=result.count;await clearChangedHttpTtsSessions(tx,result.rules);await settings.put(result.rules,HTTP_TTS_KEY);
    }else if(incoming.type==='txt'){
      const result=mergeTxtRuleImport(await settings.get('txtTocRules')??defaultTxtRules,incoming.items.filter(rule=>selected.has(String(rule.id))),overwrite,preserve);
      count=result.count;await settings.put(result.rules,'txtTocRules');
    }else if(incoming.type==='theme'){
      const result=mergeThemeImport(await settings.get('themeConfigs')??defaultThemes,incoming.items.filter(theme=>selected.has(theme.themeName)),overwrite);
      count=result.count;await settings.put(result.themes,'themeConfigs');
    }else if(incoming.type==='dictionary'){
      const rules:DictRule[]=await settings.get('dictRules')||[],names=new Set(rules.map(rule=>rule.name));
      const changes=incoming.items.filter(rule=>selected.has(rule.name)&&(overwrite||!names.has(rule.name)));
      count=changes.length;
      await settings.put(mergeDictRules(rules,changes,true,preserve),'dictRules');
    }else{
      const rules=new Map(((await settings.get('replaceRules'))||[]).map((row:any)=>[String(row.id),row]));
      for(const rule of incoming.items)if(selected.has(String(rule.id))){rules.set(String(rule.id),rule);count++;}
      await settings.put([...rules.values()],'replaceRules');
    }
    if(!count)throw new Error('没有可导入的规则，请检查选择和更新选项');
    const entries=recordSubscriptionImport(current,key,count);
    await settings.put(entries,'sourceSubscriptions');await settings.put(1,'sourceSubscriptionsVersion');await tx.done;
    if(incoming.type==='tts')window.dispatchEvent(new Event('legado-http-tts-change'));
    if(incoming.type===0)await clearExploreCache(incoming.items.filter(source=>selected.has(source.bookSourceUrl)).map(source=>source.bookSourceUrl));
    return entries;
  }catch(error){try{tx.abort();}catch{/* The transaction may already have completed. */}await tx.done.catch(()=>{});throw error;}
}
export async function sourceState(key: string): Promise<Record<string, { value: unknown; expires?: number }>> {
  const database=await db,shared=await database.get('settings','legacySourceState');
  return {...(shared?.sources?.includes(key)?shared.state:{}),...await database.get('sourceState',key)};
}
export async function saveSourceState(key: string, changes: Record<string, { value: unknown; expires?: number }>) {
  if (!Object.keys(changes).length) return;
  const tx = (await db).transaction('sourceState', 'readwrite');
  const old = await tx.store.get(key) || {}; await tx.store.put({ ...old, ...changes }, key); await tx.done;
}
export async function commitRssSession(key:string,baselineFeed:Feed|undefined,feedId:string,original:Record<string,unknown>,changes:Record<string,unknown>,valid:()=>boolean,signal?:AbortSignal){
  const tx=(await db).transaction(['feeds','sourceState'],'readwrite');
  const abort=()=>{try{tx.abort();}catch{/* The transaction may already have completed. */}};
  signal?.addEventListener('abort',abort,{once:true});
  try{
    if(signal?.aborted)throw new DOMException('登录已取消','AbortError');
    const latest=await tx.objectStore('feeds').get(feedId),state=await tx.objectStore('sourceState').get(key)||{};
    if(!valid()||JSON.stringify(latest)!==JSON.stringify(baselineFeed)||JSON.stringify(state)!==JSON.stringify(original))throw new Error('订阅源或登录状态已变化，请重新登录');
    if(Object.keys(changes).length)await tx.objectStore('sourceState').put({...state,...changes},key);
    await tx.done;
  }catch(error){abort();await tx.done.catch(()=>{});if(signal?.aborted)throw new DOMException('登录已取消','AbortError');throw error;}
  finally{signal?.removeEventListener('abort',abort);}
}
function readerSettings(value:unknown,source:'local'|'backup'):Settings {
  const prefs:Settings={...DEFAULT_SETTINGS,...(value&&typeof value==='object'?value:{})};
  function check<K extends keyof Settings>(key:K,valid:boolean){
    if(valid)return;
    if(source==='backup')throw new Error('备份文字下划线设置损坏');
    prefs[key]=DEFAULT_SETTINGS[key];
  }
  check('underlineMode',UNDERLINE_MODES.includes(prefs.underlineMode));
  check('underlineWidth',Number.isFinite(prefs.underlineWidth)&&prefs.underlineWidth>=UNDERLINE_WIDTH.min&&prefs.underlineWidth<=UNDERLINE_WIDTH.max);
  check('underlineDistance',Number.isFinite(prefs.underlineDistance)&&prefs.underlineDistance>=UNDERLINE_DISTANCE.min&&prefs.underlineDistance<=UNDERLINE_DISTANCE.max);
  check('underlineBodyEnabled',typeof prefs.underlineBodyEnabled==='boolean');
  check('underlineTitleEnabled',typeof prefs.underlineTitleEnabled==='boolean');
  check('underlineColor',typeof prefs.underlineColor==='string'&&(prefs.underlineColor===''||/^#[0-9a-f]{6}$/i.test(prefs.underlineColor)));
  return prefs;
}
export async function settings(): Promise<Settings> { return readerSettings(await (await db).get('settings', 'reader'),'local'); }
export async function backupData() {
  const transaction = (await db).transaction(['books', 'sources', 'records', 'feeds', 'settings', 'sourceState','rssFavorites','rssHistory']);
  const entries = async (name:string) => Object.fromEntries(await Promise.all((await transaction.objectStore(name).getAllKeys()).map(async key => [key, await transaction.objectStore(name).get(key)])));
  const [books,sources,records,feeds,preferences,sourceState,rssFavorites,rssHistory] = await Promise.all([transaction.objectStore('books').getAll(),transaction.objectStore('sources').getAll(),transaction.objectStore('records').getAll(),transaction.objectStore('feeds').getAll(),entries('settings'),entries('sourceState'),transaction.objectStore('rssFavorites').getAll(),transaction.objectStore('rssHistory').getAll()]);
  await transaction.done;
  const {reader,...managerPreferences}=preferences;
  delete managerPreferences.remoteBookLog;delete managerPreferences.remoteBookHelpSeen;
  migrateSourceSubscriptions(managerPreferences);
  return { format: 'legado-tauri', version: 1, created: new Date().toISOString(), books, sources, records, feeds, rssFavorites, rssHistory, settings: readerSettings(reader,'local'), sourceState, managerPreferences };
}
export async function backup(): Promise<string> { return JSON.stringify(await backupData()); }
export function validateBackup(value: unknown): { books: Book[]; sources: Source[]; records: ReadingRecord[]; feeds: Feed[]; settings: Settings; sourceState: Record<string, unknown> } {
  const data = value as Record<string, unknown>;
  if (!data || data.format !== 'legado-tauri' || data.version !== 1) throw new Error('不是此应用的有效备份');
  if (!Array.isArray(data.books) || !Array.isArray(data.sources) || !Array.isArray(data.records) || !Array.isArray(data.feeds)) throw new Error('备份缺少数据');
  for (const b of data.books) {
    if (!b || typeof b.id !== 'string' || typeof b.name !== 'string' || !Array.isArray(b.chapters) || !Array.isArray(b.bookmarks) || !Number.isInteger(b.chapter) || b.chapter < 0 || b.chapter >= Math.max(1, b.chapters.length) || !Number.isFinite(b.offset) || b.offset < 0 || b.offset > 1) throw new Error('备份书籍数据损坏');
    if (b.chapters.some((c: any) => !c || typeof c.title !== 'string' || ['content','originalContent','reversedOriginal'].some(key=>c[key]!==undefined&&typeof c[key]!=='string') || (c.keepSameTitle!==undefined&&typeof c.keepSameTitle!=='boolean'))) throw new Error('备份章节损坏');
    if (['useReplaceRule','reSegment'].some(key=>b[key]!==undefined&&typeof b[key]!=='boolean')) throw new Error('备份正文设置损坏');
    if(b.kind==='txt'&&b.chapters.some((c:Chapter)=>c.isVolume!==undefined&&typeof c.isVolume!=='boolean'))throw new Error('备份 TXT 分卷标记损坏');
    if(b.bookmarks.some((mark:unknown)=>!validBookmark(mark)))throw new Error('备份书签损坏');
    if(b.chapters.some((chapter:Chapter)=>chapter.wordCount!=null&&typeof chapter.wordCount!=='string'))throw new Error('备份章节字数损坏');
    if(b.readingRecordEnabled!==undefined&&typeof b.readingRecordEnabled!=='boolean')throw new Error('备份单书阅读记录开关损坏');
    if(b.hasNewChapters!==undefined&&typeof b.hasNewChapters!=='boolean')throw new Error('备份书籍新章节标志损坏');
    if(b.latestChapterTime!==undefined&&b.latestChapterTime!==0&&!validChapterTime(b.latestChapterTime))
      throw new Error('备份书籍上次更新时间损坏');
    if(b.userTags!==undefined&&typeof b.userTags!=='string')throw new Error('备份用户标签损坏');
    if(b.sourceCoverUrl!==undefined&&typeof b.sourceCoverUrl!=='string')throw new Error('备份书源封面损坏');
    if(b.persistedCoverUrl!==undefined&&typeof b.persistedCoverUrl!=='string')throw new Error('备份持久化封面损坏');
    if(b.originalFile!==undefined)originalBookBytes(b);
    if(b.archiveOrigin!==undefined)validateArchiveOrigin(b.archiveOrigin);
    if(b.tocExpanded!==undefined&&typeof b.tocExpanded!=='boolean')throw new Error('备份目录展开设置损坏');
    if(b.legacyPosition!==undefined&&(!b.legacyPosition||!Number.isInteger(b.legacyPosition.chapter)||b.legacyPosition.chapter<0||!Number.isInteger(b.legacyPosition.position)||b.legacyPosition.position<0||!Number.isInteger(b.legacyPosition.indent)||b.legacyPosition.indent<0||typeof b.legacyPosition.titleVisible!=='boolean'))throw new Error('原版阅读位置损坏');
    if (b.highlights !== undefined && (!Array.isArray(b.highlights) || b.highlights.some((mark: any) => !mark || !Number.isInteger(mark.chapterIndex) || mark.chapterIndex < 0 || !Number.isFinite(mark.chapterPos) || !Number.isFinite(mark.chapterPosEnd) || mark.chapterPos < 0 || mark.chapterPosEnd <= mark.chapterPos || typeof mark.bookText !== 'string' || typeof mark.style !== 'string' || typeof mark.note !== 'string' || !Number.isFinite(mark.time)))) throw new Error('备份高亮损坏');
  }
  for (const s of data.sources) if (!s || typeof s.bookSourceUrl !== 'string' || typeof s.bookSourceName !== 'string') throw new Error('备份书源损坏');
  for (const r of data.records) if (!r || typeof r.id !== 'string' || typeof r.seconds !== 'number' || !Number.isFinite(r.seconds) || r.seconds < 0) throw new Error('备份阅读记录损坏');
  for(const {display} of data.records){
    if(display!==undefined&&(!display||typeof display.name!=='string'||!display.name.trim()||display.name!==display.name.trim()||display.author!==undefined&&(typeof display.author!=='string'||display.author!==display.author.trim())))throw new Error('备份阅读记录显示信息损坏');
  }
  for(const feed of data.feeds){
    if(!feed||typeof feed.id!=='string'||typeof feed.url!=='string'||feed.name!==undefined&&typeof feed.name!=='string'||feed.enabled!==undefined&&typeof feed.enabled!=='boolean')throw new Error('备份订阅损坏');
    if(feed.groups!==undefined&&(!Array.isArray(feed.groups)||feed.groups.some((g:unknown)=>typeof g!=='string'||!g.trim()||g.trim()!==g||/[\r\n]/.test(g))||new Set(feed.groups).size!==feed.groups.length))throw new Error('备份订阅分组损坏');
    if(feed.order!==undefined&&(!Number.isSafeInteger(feed.order)||feed.order<0))throw new Error('备份订阅顺序损坏');
    if(feed.articleStyle!==undefined&&!validRssArticleStyle(feed.articleStyle))throw new Error('备份文章布局损坏');
  }
  if(data.rssFavorites!==undefined)validateFavorites(data.rssFavorites);
  if(data.rssHistory!==undefined)validateRssHistory(data.rssHistory);
  const prefs=readerSettings(data.settings,'backup');
  if([prefs.showDiscovery,prefs.showDiscoveryFastScroller,prefs.showRss,prefs.startRecentReading].some(value=>value!==undefined&&typeof value!=='boolean')||
    prefs.startPage!==undefined&&!MAIN_PAGES.includes(prefs.startPage)||
    typeof prefs.showBottomNavigation!=='boolean'||typeof prefs.floatingBottomBar!=='boolean'||!NAVIGATION_ANIMATIONS.includes(prefs.navigationAnimation)||
    !isNavigationOrder(prefs.navigationOrder)||!NAVIGATION_LABEL_MODES.includes(prefs.navigationLabels))throw new Error('备份主界面设置损坏');
  validateNavigationIcons(prefs.navigationIcons);
  validateNavigationIconPacks(prefs.navigationIconPacks);
  if([prefs.shelfShowTags,prefs.shelfShowCustomTags,prefs.shelfShowSourceTags,prefs.shelfShowWordCount,prefs.shelfCustomTagColors].some(value=>typeof value!=='boolean'))throw new Error('备份书架标签设置损坏');
  if(!Array.isArray(prefs.shelfTagColors)||prefs.shelfTagColors.some(pair=>!isTagColor(pair?.text)||!isTagColor(pair?.background)))throw new Error('备份书架标签颜色损坏');
  if(typeof prefs.shelfTitleOpensDetails!=='boolean')throw new Error('备份书架管理设置损坏');
  if(typeof prefs.shelfShowRecentReading!=='boolean'||typeof prefs.showShelfStatus!=='boolean')throw new Error('备份书架顶部设置损坏');
  if(typeof prefs.shelfSearchFirst!=='boolean')throw new Error('备份书架搜索按钮设置损坏');
  if(typeof prefs.shelfFastScroller!=='boolean')throw new Error('备份书架快速滚动设置损坏');
  if(!validShelfListColumns(prefs.shelfListColumns))throw new Error('备份书架列表列数损坏');
  if(typeof prefs.shelfCompactDetails!=='boolean')throw new Error('备份书架列表精简详情设置损坏');
  if(typeof prefs.shelfShowMoreInfo!=='boolean')throw new Error('备份书架列表显示更多信息设置损坏');
  const listWidth=prefs.shelfListCoverWidth;
  if(listWidth!==null&&(!Number.isInteger(listWidth)||listWidth<SHELF_LIST_WIDTH.min||listWidth>SHELF_LIST_WIDTH.max))
    throw new Error('备份书架列表封面宽度损坏');
  if(typeof prefs.shelfListCoverCenter!=='boolean')throw new Error('备份书架列表封面垂直居中设置损坏');
  if(typeof prefs.shelfShowDivider!=='boolean')throw new Error('备份书架列表分隔线设置损坏');
  if([prefs.shelfCardColor,prefs.shelfCardColorDark].some(color=>color!==null&&!isCardColor(color)))
    throw new Error('备份书架卡片背景颜色损坏');
  if(typeof prefs.shelfCoverShadow!=='boolean')throw new Error('备份书架封面阴影设置损坏');
  if(typeof prefs.shelfTitleSmallFont!=='boolean')throw new Error('备份书架网格小号标题设置损坏');
  if(typeof prefs.shelfTitleCenter!=='boolean')throw new Error('备份书架网格标题居中设置损坏');
  if(!Number.isInteger(prefs.shelfTitleMaxLines)||prefs.shelfTitleMaxLines<1||prefs.shelfTitleMaxLines>5)
    throw new Error('备份书架标题最大行数损坏');
  if(typeof prefs.shelfGridImmersive!=='boolean')throw new Error('备份书架沉浸网格设置损坏');
  if(!SHELF_GRID_SIZING.includes(prefs.shelfGridSizing)||!Number.isInteger(prefs.shelfGridCoverWidth)||
    prefs.shelfGridCoverWidth<SHELF_GRID_WIDTH.min||prefs.shelfGridCoverWidth>SHELF_GRID_WIDTH.max)throw new Error('备份书架网格尺寸损坏');
  if(!validShelfLandscapeLayout(prefs.shelfLandscapeLayout))throw new Error('备份横屏书架布局损坏');
  if(typeof prefs.shelfSelectedGroupId!=='string'||!prefs.shelfSelectedGroupId.trim())throw new Error('备份书架选中分组设置损坏');
  if(typeof prefs.shelfShowGroupMenu!=='boolean')throw new Error('备份书架更多分组按钮设置损坏');
  if(typeof prefs.shelfShowGroupBookCount!=='boolean')throw new Error('备份书架分组书籍数量设置损坏');
  if(typeof prefs.shelfShowUnreadNew!=='boolean')throw new Error('备份书架新章节更新标志设置损坏');
  if(typeof prefs.shelfUpdateTime!=='boolean')throw new Error('备份书架上次更新时间设置损坏');
  if(typeof prefs.shelfShowWaitUpCount!=='boolean')throw new Error('备份书架等待更新数量设置损坏');
  if(!Number.isInteger(prefs.shelfUpdateLimit)||prefs.shelfUpdateLimit<0||prefs.shelfUpdateLimit>100)
    throw new Error('备份书架更新数量限制无效');
  if(!validShelfFolderLayouts(prefs.shelfFolderLayouts))throw new Error('备份文件夹布局损坏');
  if(!Number.isInteger(prefs.batchChangeSourceDelay)||prefs.batchChangeSourceDelay<0||prefs.batchChangeSourceDelay>9999)throw new Error('备份换源间隔无效');
  if(prefs.rssHistoryEnabled!==undefined&&typeof prefs.rssHistoryEnabled!=='boolean')throw new Error('备份订阅历史设置损坏');
  if(typeof prefs.readingRecordEnabled!=='boolean')throw new Error('备份阅读记录开关损坏');
  if(typeof prefs.recordSummaryPinned!=='boolean')throw new Error('备份统计卡片设置损坏');
  if(typeof prefs.recordDurationShowSeconds!=='boolean'||typeof prefs.recordDurationUseDays!=='boolean')throw new Error('备份阅读时长显示设置损坏');
  if(typeof prefs.readRecordSimpleLayout!=='boolean')throw new Error('备份阅读记录布局损坏');
  if(prefs.readRecordSort!==undefined&&!['name','duration','recent'].includes(prefs.readRecordSort))throw new Error('备份阅读记录排序损坏');
  if([prefs.readRecordCover,prefs.readRecordCoverDark].some(value=>value!==undefined&&typeof value!=='string')||data.records.some(r=>[r.author,r.cover].some(value=>value!==undefined&&typeof value!=='string')))throw new Error('备份阅读记录元数据损坏');
  if(typeof prefs.tocCountWords!=='boolean')throw new Error('备份目录字数设置损坏');
  if(prefs.coverConfig?.onlyWifi!==undefined&&typeof prefs.coverConfig.onlyWifi!=='boolean')throw new Error('备份封面设置损坏');
  if(typeof prefs.tocUiUseReplace!=='boolean'||typeof prefs.replaceEnableDefault!=='boolean')throw new Error('备份目录替换设置损坏');
  if(typeof prefs.pullToToggleBookmark!=='boolean'||!Number.isInteger(prefs.pullBookmarkDistance)||prefs.pullBookmarkDistance<0||prefs.pullBookmarkDistance>9999)throw new Error('备份下拉书签设置损坏');
  if (!Number.isFinite(prefs.fontSize) || prefs.fontSize < 5 || prefs.fontSize > 100 || !Number.isFinite(prefs.lineHeight) || prefs.lineHeight < 1 || prefs.lineHeight > 3) throw new Error('备份阅读设置损坏');
  if (data.sourceState !== undefined && (!data.sourceState || typeof data.sourceState !== 'object' || Array.isArray(data.sourceState))) throw new Error('备份书源变量损坏');
  for(const state of Object.values(data.sourceState||{}))if(!state||typeof state!=='object'||Array.isArray(state))throw new Error('备份书源变量损坏');
  const raw=data as any;
  if(raw.managerPreferences?.remoteBooks!==undefined)validateRemoteBooksConfig(raw.managerPreferences.remoteBooks);
  if(raw.managerPreferences?.[FILENAME_RULE_KEY]!==undefined)validateFilenameRule(raw.managerPreferences[FILENAME_RULE_KEY]);
  const detached=raw.managerPreferences?.detachedBookmarks;
  if(detached!==undefined){if(!Array.isArray(detached))throw new Error('备份书签损坏');for(const item of detached){if(!item||typeof item!=='object')throw new Error('备份书签损坏');detachedMark(item);}}
  if(raw.managerPreferences&&typeof raw.managerPreferences==='object'&&!Array.isArray(raw.managerPreferences))migrateSourceSubscriptions(raw.managerPreferences);
  if(raw.annotations!==undefined&&(!Array.isArray(raw.annotations)||raw.annotations.some((entry:any)=>typeof entry?.id!=='string'||[entry.name,entry.author].some(value=>value!==undefined&&typeof value!=='string')||!Array.isArray(entry.bookmarks)||entry.bookmarks.some((mark:unknown)=>!validBookmark(mark))||!Array.isArray(entry.highlights))))throw new Error('备份书签高亮损坏');
  return { books: data.books, sources: data.sources, records: data.records, feeds: data.feeds, settings: prefs, sourceState: (data.sourceState || {}) as Record<string, unknown> };
}
export async function restore(text: string, ignore: string[] = []) {
  return restoreData(JSON.parse(text),ignore);
}
export async function restoreData(snapshot:unknown,ignore:string[]=[]) {
  const raw = copyBackupData(snapshot), data = validateBackup(raw);
  const preferences = raw.managerPreferences || {};
  if (typeof preferences !== 'object' || Array.isArray(preferences)) throw new Error('备份应用设置损坏');
  if(preferences.contentSearchRegex!==undefined&&typeof preferences.contentSearchRegex!=='boolean')throw new Error('备份正文搜索正则设置损坏');
  if(preferences[SOURCE_CHECK_OPTIONS_KEY]!==undefined)preferences[SOURCE_CHECK_OPTIONS_KEY]=validateSourceCheckOptions(preferences[SOURCE_CHECK_OPTIONS_KEY]);
  if (preferences.replaceRules) preferences.replaceRules = parseReplaceRules(JSON.stringify(preferences.replaceRules),!preferences.legacyMigration);
  if (preferences.themeConfigs) preferences.themeConfigs=parseThemes(JSON.stringify(preferences.themeConfigs));
  if (preferences.highlightRules) preferences.highlightRules = parseHighlightRules(JSON.stringify(preferences.highlightRules));
  if (preferences.dictRules) preferences.dictRules = parseDictRules(JSON.stringify(preferences.dictRules));
  if (preferences[HTTP_TTS_KEY]!==undefined){if(!Array.isArray(preferences[HTTP_TTS_KEY]))throw new Error('备份 HTTP 朗读规则列表损坏');preferences[HTTP_TTS_KEY]=parseHttpTtsRules(JSON.stringify(preferences[HTTP_TTS_KEY]));}
  if(preferences.speechSettings?.httpSelections!==undefined)validateHttpTtsSelections(preferences.speechSettings.httpSelections);
  if (preferences.txtTocRules) preferences.txtTocRules = parseTxtRules(JSON.stringify(preferences.txtTocRules));
  if (preferences.bookGroups && (!Array.isArray(preferences.bookGroups) || preferences.bookGroups.some((g: any) => !g || typeof g.id !== 'string' || typeof g.name !== 'string'||g.onlyUpdateRead!==undefined&&typeof g.onlyUpdateRead!=='boolean'||g.bookSort!==undefined&&(!Number.isInteger(g.bookSort)||g.bookSort<-1||g.bookSort>5)))) throw new Error('备份书籍分组损坏');
  for(const group of preferences.bookGroups||[])validateGroupCover(group.cover);
  if(raw.backupContent?.settings!==false&&!ignore.includes('reader')){
    await decodeNavigationIcons(data.settings.navigationIcons);
    await decodeNavigationIconPacks(data.settings.navigationIconPacks);
  }
  const currentSubscriptions=preferences.sourceSubscriptions!==undefined?await sourceSubscriptions():[];
  window.dispatchEvent(new Event('legado-data-restore'));
  window.dispatchEvent(new Event('legado-http-tts-change'));
  const transaction = (await db).transaction(['books', 'sources', 'sourceRevisions', 'records', 'feeds', 'settings', 'sourceState','rssFavorites','rssHistory'], 'readwrite');
  if(preferences[HTTP_TTS_KEY]!==undefined)await clearChangedHttpTtsSessions(transaction,preferences[HTTP_TTS_KEY]);
  for (const book of data.books) {
    if(ignore.includes('localBooks')&&book.kind!=='online')continue;
    const old=await transaction.objectStore('books').get(book.id);
    if(book.readingRecordEnabled===undefined&&typeof old?.readingRecordEnabled==='boolean')book.readingRecordEnabled=old.readingRecordEnabled;
    if(raw.backupContent?.annotations===false||ignore.includes('annotations')){book.bookmarks=old?.bookmarks||[];book.highlights=old?.highlights||[];}
    if(ignore.includes('covers')||raw.backupContent?.covers===false){
      book.cover=old?.cover||'';
      for(const key of ['sourceCoverUrl','persistedCoverUrl'] as const){
        if(old?.[key]===undefined)delete book[key];
        else book[key]=old[key];
      }
      for(const key of ['coverUrl','customCoverUrl','persistedCoverUrl']){
        if(old?.legacy?.[key]!==undefined)(book.legacy??={})[key]=old.legacy[key];
        else if(book.legacy)delete book.legacy[key];
      }
    }
    transaction.objectStore('books').put(book, book.id);
  }
  const unmatchedAnnotations:DetachedBookmark[]=[];
  if(raw.backupContent?.annotations!==false&&!ignore.includes('annotations'))for(const annotation of raw.annotations||[]){
    const book=await transaction.objectStore('books').get(annotation.id);
    if(book)transaction.objectStore('books').put({...book,bookmarks:annotation.bookmarks,highlights:annotation.highlights},book.id);
    else if(typeof annotation.name==='string'&&typeof annotation.author==='string')unmatchedAnnotations.push(...annotation.bookmarks.map((mark:Book['bookmarks'][number])=>detachBookmark(annotation,mark,{indent:data.settings.textIndent,titleVisible:data.settings.titleAlign!=='hidden'})));
  }
  if(raw.backupContent?.annotations!==false&&!ignore.includes('annotations')){
    const settings=transaction.objectStore('settings'),bookStore=transaction.objectStore('books'),pending:DetachedBookmark[]=await settings.get('detachedBookmarks')||[];
    const incoming:DetachedBookmark[]=[...(preferences.detachedBookmarks||[]),...unmatchedAnnotations];
    if(pending.length||incoming.length){
      const books=(await bookStore.getAll() as Book[]).filter(book=>!(ignore.includes('localBooks')&&book.kind!=='online'));
      const result=reconcileBookmarks(books,[...pending,...incoming],new Set(incoming.map(item=>recordIdentity(item.record))));
      result.books.forEach((book,index)=>{if(book!==books[index])bookStore.put(book,book.id);});
      settings.put(result.detached,'detachedBookmarks');
    }
  }
  for (const source of data.sources) {transaction.objectStore('sources').put(source, source.bookSourceUrl);transaction.objectStore('sourceRevisions').put(createId(),source.bookSourceUrl);}
  const recordStore=transaction.objectStore('records'),existingIds=new Map<string,string>();
  if(data.records.some(originalRecordIdentity))for(const row of await recordStore.getAll() as ReadingRecord[]){
    const identity=originalRecordIdentity(row);if(identity)existingIds.set(identity,row.id);
  }
  for (const record of data.records) {
    const identity=originalRecordIdentity(record);
    if(identity){record.id=existingIds.get(identity)??record.id;existingIds.set(identity,record.id);}
    if(ignore.includes('covers')||raw.backupContent?.covers===false){
      const old:ReadingRecord|undefined=await recordStore.get(record.id);
      record.cover=old?.cover??(typeof old?.legacy?.coverUrl==='string'?old.legacy.coverUrl:'');
      if(record.legacy)record.legacy={...record.legacy,coverUrl:typeof old?.legacy?.coverUrl==='string'?old.legacy.coverUrl:record.cover};
    }
    recordStore.put(record,record.id);
  }
  for (const feed of data.feeds) transaction.objectStore('feeds').put(feed, feed.id);
  if(!ignore.includes('rssFavorites')&&raw.backupContent?.rssFavorites!==false)for(const row of raw.rssFavorites||[])transaction.objectStore('rssFavorites').put(row,articleKey(row));
  if(!ignore.includes('rssHistory')&&raw.backupContent?.rssHistory!==false)for(const row of raw.rssHistory||[])transaction.objectStore('rssHistory').put(row,articleKey(row));
  if(raw.backupContent?.settings!==false){
    const current=await transaction.objectStore('settings').get('reader')||{};
    for(const key of ['recordSummaryPinned','recordDurationShowSeconds','recordDurationUseDays','selectionReadFromHere','shelfTitleOpensDetails'] as const)if(raw.settings?.[key]===undefined&&typeof current[key]==='boolean')data.settings[key]=current[key];
    if(raw.settings?.readingRecordEnabled===undefined&&typeof current.readingRecordEnabled==='boolean')data.settings.readingRecordEnabled=current.readingRecordEnabled;
    if(raw.settings?.batchChangeSourceDelay===undefined&&Number.isInteger(current.batchChangeSourceDelay))data.settings.batchChangeSourceDelay=current.batchChangeSourceDelay;
    if(raw.settings?.rssHistoryEnabled===undefined&&current.rssHistoryEnabled!==undefined)data.settings.rssHistoryEnabled=current.rssHistoryEnabled;
    if(raw.legacyArchive){
      data.settings={...DEFAULT_SETTINGS,...current,...raw.settings};
      if(raw.settings?.readerColors)raw.settings.readerColors=Object.fromEntries(Object.entries(raw.settings.readerColors).map(([mode,color])=>[mode,{...current.readerColors?.[mode],...color as object}]));
      for(const [key,base]of Object.entries({themeDay:dayTheme,themeNight:nightTheme,coverConfig:defaultCover,readerColors:{}}))if(raw.settings?.[key])(data.settings as any)[key]={...base,...current[key],...raw.settings[key]};
    }
    if((ignore.includes('covers')||raw.backupContent?.covers===false)&&current.coverConfig!==undefined)data.settings.coverConfig=current.coverConfig;
    if(ignore.includes('covers')||raw.backupContent?.covers===false)for(const key of ['readRecordCover','readRecordCoverDark'] as const){
      if(current[key]!==undefined)data.settings[key]=current[key];else delete data.settings[key];
    }
    const themeKeys=['dark','themeMode','themeDay','themeNight','barElevation','showBottomNavigation','floatingBottomBar','navigationAnimation'],layoutKeys=Object.keys(DEFAULT_SETTINGS).filter(key=>key.startsWith('shelf')||['layout','showShelfStatus'].includes(key));
    for(const key of Object.keys(data.settings))if((ignore.includes('reader')&&!themeKeys.includes(key)&&!layoutKeys.includes(key)&&key!=='coverConfig')||(ignore.includes('theme')&&themeKeys.includes(key))||(ignore.includes('layout')&&layoutKeys.includes(key))||((ignore.includes('covers')||raw.backupContent?.covers===false)&&['coverConfig','fontData','fontName'].includes(key))||(raw.backupContent?.backgrounds===false&&['welcomeImage','welcomeImageDark','readerBackground'].includes(key))){if(current[key]!==undefined)(data.settings as any)[key]=current[key];else delete(data.settings as any)[key];}
    if(raw.backupContent?.backgrounds===false)for(const key of ['themeDay','themeNight'])if((data.settings as any)[key]&&current[key])(data.settings as any)[key].backgroundImgPath=current[key].backgroundImgPath;
    if(raw.backupContent?.backgrounds===false&&data.settings.readerColors)for(const [mode,color]of Object.entries(data.settings.readerColors))color.readerBackground=current.readerColors?.[mode]?.readerBackground||'';
    transaction.objectStore('settings').put(data.settings, 'reader');
  }
  for (const [key,value] of Object.entries(preferences)) {
    if(value===undefined||key==='reader'||['backupRuntime','backupPassword','backupLog','remoteBookLog','remoteBookHelpSeen','detachedBookmarks'].includes(key))continue;
    if((ignore.includes('reader')||raw.backupContent?.settings===false)&&['contentSearchScope','contentSearchReplace','contentSearchRegex'].includes(key))continue;
    if(ignore.includes('reader')&&['readerMenuConfig','contentEditPlainText'].includes(key)||ignore.includes('theme')&&key==='themeConfigs'||ignore.includes('annotations')&&['highlightRules','highlightLastStyle'].includes(key))continue;
    if(key==='themeConfigs'&&raw.backupContent?.backgrounds===false){
      const current=await transaction.objectStore('settings').get(key)||[];
      for(const theme of value as any[])theme.backgroundImgPath=current.find((item:any)=>item.themeName===theme.themeName&&item.isNightTheme===theme.isNightTheme)?.backgroundImgPath||'';
    }
    if(key==='bookGroups'&&(ignore.includes('covers')||raw.backupContent?.covers===false)){
      const current:BookGroup[]=await transaction.objectStore('settings').get(key)||[];
      const groups=(value as BookGroup[]).map(group=>{const next={...group},old=current.find(item=>item.id===group.id);if(old?.cover!==undefined)next.cover=old.cover;else delete next.cover;return next;});
      transaction.objectStore('settings').put(groups,key);
    }else if(key==='backupConfig'){
      const current=await transaction.objectStore('settings').get(key);
      if(current)transaction.objectStore('settings').put({...value as object,localDirectory:current.localDirectory,deviceName:current.deviceName,...(current.username?{url:current.url,username:current.username,password:current.password,directory:current.directory}:{}),autoEnabled:current.autoEnabled},key);
      else transaction.objectStore('settings').put({...value as object,localDirectory:'',autoEnabled:false},key);
    }else if(key==='sourceSubscriptions'){
      transaction.objectStore('settings').put(mergeSubscriptions(currentSubscriptions,value as SourceSubscription[]),key);
    }else if(key==='legacySourceState'){
      const incoming=value as any,current=await transaction.objectStore('settings').get(key)||{sources:[],state:{}};
      const filtered=Object.fromEntries(Object.entries(incoming.state||{}).filter(([name])=>!(name.startsWith('cookie:')?ignore.includes('cookies'):ignore.includes('sourceState'))));
      transaction.objectStore('settings').put({...incoming,sources:[...new Set([...(current.sources||[]),...(incoming.sources||[])])],state:{...current.state,...filtered}},key);
    }else transaction.objectStore('settings').put(value,key);
  }
  for (const [key, value] of Object.entries(data.sourceState)) {
    const old=await transaction.objectStore('sourceState').get(key)||{};
    const filtered=Object.fromEntries(Object.entries(value as object).filter(([name])=>!(name.startsWith('cookie:')?ignore.includes('cookies'):ignore.includes('sourceState'))));
    transaction.objectStore('sourceState').put({...old,...filtered}, key);
  }
  await transaction.done;
  await clearExploreCache();
  window.dispatchEvent(new Event('legado-http-tts-change'));
}
export async function restoreFile(bytes:Uint8Array) {
  if(bytes[0]===0x50&&bytes[1]===0x4b){
    const files=unzipSync(bytes),backups=Object.entries(files).filter(([name])=>/(^|\/)legado-tauri\.json$/.test(name));
    if(backups.length!==1)throw new Error('压缩备份中缺少唯一的 legado-tauri.json');
    return restore(strFromU8(backups[0][1]));
  }
  return restore(strFromU8(bytes));
}
