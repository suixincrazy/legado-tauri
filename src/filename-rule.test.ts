import {afterEach,expect,it,vi} from 'vitest';
import {defaultFilenameMetadata,filenameStem,previewFilename,validateFilenameRule,FILENAME_RULE_LIMIT} from './filename-rule';
import {runFilenameScript} from './filename-rule-runtime';

afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
it.each([
  ['目录/《公开书》作者：示例.txt','公开书','示例'],
  ['示例《公开书》.EPUB','公开书','示例'],
  ['公开书 作者：示例.txt','公开书','示例'],
  ['Public title by Writer.txt','Public title','Writer'],
  ['Public %2e%2e and spaces.txt','Public %2e%2e and spaces',''],
  ['A.B.txt','A.B',''],
  ['书名 示例 著.txt','书名','示例'],
])('parses default metadata from %s',(file,name,author)=>{expect(defaultFilenameMetadata(file)).toEqual({name,author});});
it('uses the literal stem, not decoded paths or evaluated input',async()=>{
  const filename='特殊%2e%2e \'" ); throw 1; //.txt';
  expect(filenameStem('folder/A%20B.EPUB')).toBe('A%20B');
  const name="特殊%2e%2e '\" ); throw 1;";
  expect(await previewFilename(name+'.txt','var name = src; var author = "作者";')).toMatchObject({name,author:'作者',custom:true});
  expect(filename).toContain('%2e%2e');
});
it('supports var, let, const and assignment output without changing the original name',async()=>{
  for(const prefix of ['var ','let ','const ',''])expect(await previewFilename('书名 - 作者.TXT',`${prefix}name=src.split(" - ")[0];${prefix}author=src.split(" - ")[1];`)).toMatchObject({name:'书名',author:'作者',src:'书名 - 作者',custom:true});
});
it.each(['throw new Error("Public failure")','var name=" "; var author="ignored"','var name=32','var name="x".repeat(513);var author=""','let = ;'])('falls back with a visible explanation for invalid custom output',async script=>{
  expect(await previewFilename('《Fallback》作者：Writer.txt',script)).toMatchObject({name:'Fallback',author:'Writer',custom:false,warning:expect.stringContaining('默认解析')});
});
it('bounds endless scripts and keeps the next isolated execution healthy',async()=>{
  expect(await previewFilename('Fallback.txt','while(true){}')).toMatchObject({name:'Fallback',custom:false,warning:expect.stringContaining('超时')});
  expect(await runFilenameScript('Next','var name=src;var author="";')).toEqual({name:'Next',author:''});
});
it('does not expose browser, Node, source, network or filesystem host objects',async()=>{
  const code='var name=[typeof fetch,typeof XMLHttpRequest,typeof require,typeof process,typeof Deno,typeof java,typeof __host,typeof __request,typeof window,typeof document,typeof localStorage,typeof WebSocket].join(",");var author="";';
  expect((await runFilenameScript('Public',code)).name).toBe(Array(12).fill('undefined').join(','));
  expect((await runFilenameScript('Public','var name=Function("return typeof fetch")();var author="";')).name).toBe('undefined');
});
it('isolates globals between invocations and rejects asynchronous continuations',async()=>{
  await runFilenameScript('one','globalThis.saved="private";var name=src;var author="";');
  expect((await runFilenameScript('two','var name=typeof saved;var author="";')).name).toBe('undefined');
  expect(await previewFilename('Fallback.txt','var name="now";var author="";Promise.resolve().then(()=>name="later")')).toMatchObject({name:'Fallback',warning:expect.stringContaining('同步')});
});
it('limits saved scripts, handles empty rules and rejects an already cancelled request',async()=>{
  expect(validateFilenameRule('')).toBe('');expect(()=>validateFilenameRule('x'.repeat(FILENAME_RULE_LIMIT+1))).toThrow('32768');expect(()=>validateFilenameRule({})).toThrow();
  expect(await previewFilename('Public.txt','   ')).toEqual({name:'Public',author:'',src:'Public',custom:false});
  const controller=new AbortController();controller.abort();await expect(previewFilename('Public.txt','var name=src',controller.signal)).rejects.toThrow();
});
it('terminates a blocked worker on cancellation and ignores its late response',async()=>{
  let instance:BlockedWorker;
  class BlockedWorker {
    onmessage:(event:any)=>void=()=>{};onerror:()=>void=()=>{};terminate=vi.fn();postMessage=vi.fn();
    constructor(){instance=this;}
  }
  vi.stubGlobal('Worker',BlockedWorker);const controller=new AbortController();const result=previewFilename('Public.txt','while(true){}',controller.signal);controller.abort();await expect(result).rejects.toThrow();expect(instance!.terminate).toHaveBeenCalledOnce();
  instance!.onmessage({data:{value:{name:'Late',author:''}}});
});
it('terminates an unresponsive worker and reports a fallback instead of blocking import',async()=>{
  vi.useFakeTimers();let stopped=0;
  class BlockedWorker {onmessage=()=>{};onerror=()=>{};postMessage(){}terminate(){stopped++;}}
  vi.stubGlobal('Worker',BlockedWorker);const result=previewFilename('Public.txt','var name=src');await vi.advanceTimersByTimeAsync(5000);expect(await result).toMatchObject({name:'Public',custom:false,warning:expect.stringContaining('超时')});expect(stopped).toBe(1);
});
