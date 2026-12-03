import {afterEach,expect,it,vi} from 'vitest';
import {invoke,isTauri} from '@tauri-apps/api/core';
import {fetchText} from './network';

vi.mock('@tauri-apps/api/core',()=>({invoke:vi.fn(),isTauri:vi.fn(()=>false)}));
afterEach(()=>{vi.resetAllMocks();vi.unstubAllGlobals();vi.useRealTimers();});
it('decodes streamed text and binary responses with final URL, status and headers',async()=>{
  const fetch=vi.fn(async()=>new Response(new Uint8Array([0x41,0xe9]),{status:201,headers:{'content-type':'text/plain; charset=windows-1252'}}));vi.stubGlobal('fetch',fetch);
  expect(await fetchText({url:'https://rss.test/text'})).toMatchObject({url:'https://rss.test/text',status:201,body:'Aé'});
  expect((await fetchText({url:'https://rss.test/text',responseHex:true})).body).toBe('41e9');
});
it('omits ambient browser credentials when source cookie isolation is requested',async()=>{
 const request=vi.fn(async()=>new Response('Public'));vi.stubGlobal('fetch',request);await fetchText({url:'https://rss.test/text',cookieJar:false});expect(request.mock.calls[0]).toEqual(['https://rss.test/text',expect.objectContaining({credentials:'omit'})]);
});
it('aborts a browser request and rejects even when a late response ignores the abort',async()=>{
  const controller=new AbortController();let signal:AbortSignal|undefined,complete!:(response:Response)=>void;
  vi.stubGlobal('fetch',vi.fn((_url,options)=>{signal=options.signal;return new Promise(resolve=>{complete=resolve;});}));
  const result=fetchText({url:'https://rss.test/text'},controller.signal),rejected=expect(result).rejects.toMatchObject({name:'AbortError'});
  controller.abort();expect(signal?.aborted).toBe(true);complete(new Response('late'));await rejected;
});
it('times out a browser request and stops an oversized stream',async()=>{
  vi.useFakeTimers();vi.stubGlobal('fetch',vi.fn((_url,options)=>new Promise((_resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('Timed out','AbortError'))))));
  const request=fetchText({url:'https://rss.test/text'}),rejected=expect(request).rejects.toMatchObject({name:'AbortError'});await vi.advanceTimersByTimeAsync(30000);await rejected;vi.useRealTimers();
  let cancelled=false;vi.stubGlobal('fetch',vi.fn(async()=>new Response(new ReadableStream({pull(c){c.enqueue(new Uint8Array(1024*1024));},cancel(){cancelled=true;}}))));
  await expect(fetchText({url:'https://rss.test/text'})).rejects.toThrow('20 MiB');expect(cancelled).toBe(true);
});
it('registers and cancels native text requests then discards the token after completion',async()=>{
  vi.mocked(isTauri).mockReturnValue(true);const controller=new AbortController();let fail!:(reason:unknown)=>void;
  vi.mocked(invoke).mockImplementation(async(command,args:any)=>{
    if(command==='fetch_text')return new Promise((_resolve,reject)=>{fail=reject;});
    if(args.operation==='cancel')fail('Request cancelled');
  });
  const result=fetchText({url:'https://rss.test/text'},controller.signal),rejected=expect(result).rejects.toMatchObject({name:'AbortError'});
  await vi.waitFor(()=>expect(invoke).toHaveBeenCalledWith('fetch_text',expect.anything()));controller.abort();await rejected;
  const calls=vi.mocked(invoke).mock.calls;const id=(calls[0][1] as any).id;expect(id).toMatch(/^[a-f0-9]{32}$/);
  expect(calls).toEqual([['text_request_control',{operation:'prepare',id}],['fetch_text',{request:{url:'https://rss.test/text',requestId:id}}],['text_request_control',{operation:'cancel',id}],['text_request_control',{operation:'discard',id}]]);
});
it('cleans up cancellation during native preparation without dispatching a request',async()=>{
  vi.mocked(isTauri).mockReturnValue(true);const controller=new AbortController();let prepared!:()=>void;
  vi.mocked(invoke).mockImplementation(async(_command,args:any)=>{if(args.operation==='prepare')await new Promise<void>(resolve=>{prepared=resolve;});});
  const result=fetchText({url:'https://rss.test/text'},controller.signal),rejected=expect(result).rejects.toMatchObject({name:'AbortError'});
  controller.abort();prepared();await rejected;expect(vi.mocked(invoke).mock.calls.map(c=>c[0])).toEqual(['text_request_control','text_request_control']);
  expect(vi.mocked(invoke).mock.calls[1][1]).toMatchObject({operation:'discard'});
});
it('keeps the original native call when no external cancellation was requested',async()=>{
  vi.mocked(isTauri).mockReturnValue(true);vi.mocked(invoke).mockResolvedValue({url:'https://rss.test/final',body:'Done',status:200});
  expect((await fetchText({url:'https://rss.test/text'})).body).toBe('Done');expect(invoke).toHaveBeenCalledExactlyOnceWith('fetch_text',{request:{url:'https://rss.test/text'}});
});
