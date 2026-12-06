import 'fake-indexeddb/auto';
import {openDB} from 'idb';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {Source} from './model';
import {checkSource} from './source-management';
import {defaultSourceCheckOptions,validateSourceCheckOptions,SOURCE_CHECK_OPTIONS_KEY} from './source-check-options';
import {fetchText} from './network';
import * as storage from './storage';
import {createBackupArchive,defaultContent,readBackupArchive} from './backup-archive';

vi.mock('./network',()=>({fetchText:vi.fn()}));
const source:Source={bookSourceUrl:'https://public-annotations.test',bookSourceName:'Public',bookSourceGroup:' Keep；用户失效收藏 ',bookSourceComment:'User notes\n\n// Error: user-authored\n\nKeep spacing',extra:{untouched:true},searchUrl:'/search',exploreUrl:'Public::/explore',ruleSearch:{bookList:'a',name:'text',bookUrl:'href'},ruleBookInfo:{tocUrl:'a@href'},ruleToc:{chapterList:'a',chapterName:'text',chapterUrl:'href'},ruleContent:{content:'p@text'}};
const options={...defaultSourceCheckOptions,discovery:false};
function response(url:string){const path=new URL(url).pathname;return {url,status:200,body:path==='/search'||path==='/explore'?'<a href="'+path+'/book">Public</a>':path.endsWith('/book')?'<a href="'+path+'/toc">Contents</a>':path.endsWith('/toc')?'<a href="'+path+'/chapter">Chapter</a>':'<p>Public body</p>'};}
async function current(){return (await storage.all<Source>('sources'))[0];}
async function run(settings=options){const [target]=await storage.sourceCheckTargets([await current()]);const result=await checkSource(target.source,'Public',settings,{},()=>{});expect(await storage.saveSourceCheck(target,result)).toBe(true);return current();}
beforeEach(async()=>{await storage.all('sources');const db=await openDB('legado-reader');for(const name of db.objectStoreNames)await db.clear(name);db.close();await storage.saveSources([source]);vi.mocked(fetchText).mockImplementation(async request=>response(request.url));});
afterEach(()=>vi.resetAllMocks());

it.each([['/search','搜索失效'],['/search/book','搜索详情失效'],['/search/book/toc','搜索目录失效'],['/search/book/toc/chapter','搜索正文失效']])('groups failures at their actual stage %s',async(path,group)=>{
  vi.mocked(fetchText).mockImplementation(async request=>{if(new URL(request.url).pathname===path)throw Error('Public failure https://secret.test/?token=hidden password=secret');return response(request.url);});
  const saved=await run();expect(saved.bookSourceGroup).toBe(source.bookSourceGroup+','+group);expect(saved.checkResult?.annotations?.groups).toEqual([group]);expect(saved.bookSourceComment).toContain('\n\n'+source.bookSourceComment);expect(saved.bookSourceComment).not.toContain('secret');expect(saved.bookSourceComment).not.toContain('hidden');expect(saved.extra).toEqual(source.extra);
});
it('stores both parallel branch failures in stable search then discovery order',async()=>{
  vi.mocked(fetchText).mockImplementation(async request=>{if(request.url.endsWith('/search'))await new Promise(resolve=>setTimeout(resolve,20));return {...response(request.url),body:''};});
  const saved=await run({...defaultSourceCheckOptions,quickMode:true});expect(saved.checkResult?.annotations?.groups).toEqual(['搜索失效','发现失效']);expect(saved.bookSourceComment).toMatch(/^\/\/ Error: 搜索：.*；发现：/);
});
it('does not duplicate groups or comments and clears only its own exact markers on successful retry',async()=>{
  vi.mocked(fetchText).mockRejectedValue(Error('Public failure'));const failed=await run();const repeated=await run();expect(repeated.bookSourceGroup).toBe(failed.bookSourceGroup);expect(repeated.bookSourceComment).toBe(failed.bookSourceComment);
  vi.mocked(fetchText).mockImplementation(async request=>response(request.url));const passed=await run();expect(passed.bookSourceGroup).toBe(source.bookSourceGroup);expect(passed.bookSourceComment).toBe(source.bookSourceComment);expect(passed.checkResult?.annotations).toBeUndefined();
});
it('never claims ownership of a pre-existing failure group',async()=>{
  await storage.saveSources([{...source,bookSourceGroup:'Keep,搜索失效'}]);vi.mocked(fetchText).mockRejectedValue(Error('Public failure'));const failed=await run();expect(failed.checkResult?.annotations?.groups).toEqual([]);
  vi.mocked(fetchText).mockImplementation(async request=>response(request.url));expect((await run()).bookSourceGroup).toBe('Keep,搜索失效');
});
it('restores absent optional fields after a failed then successful retry',async()=>{
  const original={...source};delete original.bookSourceGroup;delete original.bookSourceComment;await storage.saveSources([original]);
  vi.mocked(fetchText).mockRejectedValue(Error('Public failure'));await run();await run();vi.mocked(fetchText).mockImplementation(async request=>response(request.url));const passed=await run();expect(passed).not.toHaveProperty('bookSourceGroup');expect(passed).not.toHaveProperty('bookSourceComment');
});
it('preserves user-reworked generated markers instead of removing their edited text',async()=>{
  vi.mocked(fetchText).mockRejectedValue(Error('Public failure'));const failed=await run();const edited={...failed,bookSourceGroup:failed.bookSourceGroup+',User new',bookSourceComment:'User prefix\n'+failed.bookSourceComment};await storage.saveSources([edited]);
  vi.mocked(fetchText).mockImplementation(async request=>response(request.url));const passed=await run();expect(passed.bookSourceGroup).toBe(edited.bookSourceGroup);expect(passed.bookSourceComment).toBe(edited.bookSourceComment);
});
it('leaves comments exact while disabled and remembers ownership for a later enabled retry',async()=>{
  vi.mocked(fetchText).mockRejectedValue(Error('First failure'));const failed=await run();vi.mocked(fetchText).mockRejectedValue(Error('Second failure'));const disabled=await run({...options,writeSourceComment:false});expect(disabled.bookSourceComment).toBe(failed.bookSourceComment);expect(disabled.checkResult?.annotations?.comment).toBe(failed.checkResult?.annotations?.comment);
  vi.mocked(fetchText).mockImplementation(async request=>response(request.url));const passedDisabled=await run({...options,writeSourceComment:false});expect(passedDisabled.bookSourceComment).toBe(failed.bookSourceComment);expect(passedDisabled.bookSourceGroup).toBe(source.bookSourceGroup);expect((await run()).bookSourceComment).toBe(source.bookSourceComment);
});
it('cancels pending work without changing annotations or any collection',async()=>{
  vi.mocked(fetchText).mockRejectedValue(Error('Prior failure'));await run();const before=await storage.backupData(),controller=new AbortController();
  vi.mocked(fetchText).mockImplementation(async(_request,signal)=>new Promise((_resolve,reject)=>signal!.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError')),{once:true})));
  const task=checkSource(await current(),'Public',options,{signal:controller.signal},()=>{}),rejected=expect(task).rejects.toMatchObject({name:'AbortError'});await vi.waitFor(()=>expect(fetchText).toHaveBeenCalledTimes(2));controller.abort();await rejected;const after=await storage.backupData();after.created=before.created;expect(after).toEqual(before);
});
it('refuses to overwrite edited, deleted or identically recreated targets with annotated results',async()=>{
  vi.mocked(fetchText).mockRejectedValue(Error('Public failure'));
  for(const action of ['edit','delete','recreate']){await storage.saveSources([source]);const [target]=await storage.sourceCheckTargets([source]),result=await checkSource(source,'Public',options,{},()=>{});if(action==='edit')await storage.saveSources([{...source,bookSourceComment:'Changed'}]);else{await storage.remove('sources',source.bookSourceUrl);if(action==='recreate')await storage.saveSources([source]);}const before=await storage.backupData();expect(await storage.saveSourceCheck(target,result)).toBe(false);const after=await storage.backupData();after.created=before.created;expect(after).toEqual(before);}
});
it('records domain, missing rules, no executable branch and deadline failures without guessing exception types',async()=>{
  const domain={...options,domain:true,search:false,info:false,toc:false,content:false};vi.mocked(fetchText).mockRejectedValue(Error('Unreachable'));expect((await checkSource(source,'',domain,{},()=>{})).annotations?.groups).toEqual(['域名失效']);
  expect((await checkSource({...source,searchUrl:''},'Public',options,{},()=>{})).annotations?.groups).toEqual(['搜索链接规则为空']);
  expect((await checkSource({...source,exploreUrl:'[]'},'',{...options,search:false,discovery:true},{},()=>{})).annotations?.groups).toEqual(['发现规则为空']);
  expect((await checkSource({...source,exploreUrl:''},'',{...options,search:false,discovery:true},{},()=>{})).annotations?.groups).toEqual(['校验失败']);
  vi.mocked(fetchText).mockImplementation(async(_request,signal)=>new Promise((_resolve,reject)=>signal!.addEventListener('abort',()=>reject(new DOMException('Timed out','AbortError')),{once:true})));expect((await run({...options,timeoutSeconds:1})).checkResult?.annotations?.groups).toEqual(['校验超时']);
});
it('distinguishes failed dynamic discovery from an actually empty category rule',async()=>{
  vi.mocked(fetchText).mockRejectedValue(Error('Public category unavailable'));
  const result=await checkSource({...source,exploreUrl:'@js:java.ajax("https://public-annotations.test/categories")'},'',{...options,search:false,discovery:true},{},()=>{});
  expect(result.annotations?.groups).toEqual(['发现失效']);
});
it('restores generated ownership through its own system ZIP and clears it on retry',async()=>{
  vi.mocked(fetchText).mockRejectedValue(Error('Public failure'));await storage.saveSourceCheckOptions({...options,writeSourceComment:false});const failed=await run();const zip=await readBackupArchive(await createBackupArchive(defaultContent));await storage.saveSources([source]);await storage.saveSourceCheckOptions(options);await storage.restoreData(zip);expect(await current()).toEqual(failed);expect((await storage.sourceCheckOptions()).writeSourceComment).toBe(false);
  vi.mocked(fetchText).mockImplementation(async request=>response(request.url));const passed=await run();expect(passed.bookSourceGroup).toBe(source.bookSourceGroup);expect(passed.bookSourceComment).toBe(source.bookSourceComment);
});
it('defaults old settings without writing and rejects malformed options before restoring anything',async()=>{
  const {writeSourceComment:_,...old}=options;await storage.put('settings',SOURCE_CHECK_OPTIONS_KEY,old);const before=await storage.backupData();expect(await storage.sourceCheckOptions()).toEqual(options);expect(await storage.saveSourceCheckOptions(options)).toBe(false);const after=await storage.backupData();after.created=before.created;expect(after).toEqual(before);
  for(const value of [0,1,'true',null])expect(()=>validateSourceCheckOptions({...options,writeSourceComment:value})).toThrow('错误注释');
  const invalid=structuredClone(before);invalid.sources=[{...source,bookSourceComment:'Must not write'}];invalid.managerPreferences[SOURCE_CHECK_OPTIONS_KEY]={...options,writeSourceComment:'true'};await expect(storage.restoreData(invalid)).rejects.toThrow('错误注释');const final=await storage.backupData();final.created=before.created;expect(final).toEqual(before);
});
