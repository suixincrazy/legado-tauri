import 'fake-indexeddb/auto';
import {ReadableStream} from 'node:stream/web';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {davRequest} from './backup-transport';
vi.mock('@tauri-apps/api/core',()=>({isTauri:()=>false,invoke:vi.fn()}));
const fetchMock=vi.fn();
beforeEach(()=>{fetchMock.mockReset();vi.stubGlobal('fetch',fetchMock);});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});
function reply(parts:number[][],headers:Record<string,string>={},status=200,cancel=vi.fn()){
  let index=0;
  const body=new ReadableStream<Uint8Array>({pull(controller){if(index<parts.length)controller.enqueue(new Uint8Array(parts[index++]));else controller.close();},cancel});
  return{ok:status>=200&&status<300,status,headers:new Headers(headers),body,text:async()=>'',arrayBuffer:vi.fn()};
}
const request=(options:Partial<Parameters<typeof davRequest>[0]>={})=>davRequest({url:'https://dav.test/Archive.zip',method:'GET',headers:{Authorization:'Basic cHVibGljOmV4YW1wbGU='},maxBytes:5,...options});
it('streams bounded bytes, reports actual progress and keeps credential/redirect isolation',async()=>{
  const response=reply([[80,75],[3,4]],{'Content-Length':'4'}),progress=vi.fn();fetchMock.mockResolvedValue(response);
  expect((await request({onProgress:progress})).bytes).toEqual(new Uint8Array([80,75,3,4]));expect(response.arrayBuffer).not.toHaveBeenCalled();
  expect(progress.mock.calls.map(([p])=>p)).toEqual([{received:0,total:4},{received:2,total:4},{received:4,total:4}]);
  expect(fetchMock.mock.calls[0][1]).toMatchObject({redirect:'error',credentials:'omit',cache:'no-store'});
});
it.each(['6','9007199254740992','bad','-1'])('rejects an invalid or oversized declared length before progress (%s)',async length=>{
  const cancel=vi.fn(),progress=vi.fn();fetchMock.mockResolvedValue(reply([[1],[2]],{'Content-Length':length},200,cancel));
  await expect(request({onProgress:progress})).rejects.toThrow();expect(progress).not.toHaveBeenCalled();expect(cancel).toHaveBeenCalled();
});
it('caps unknown-length streamed bodies and cancels them before keeping an oversized chunk',async()=>{
  const cancel=vi.fn(),progress=vi.fn();fetchMock.mockResolvedValue(reply([[1,2,3],[4,5,6],[7]],{},200,cancel));
  await expect(request({onProgress:progress})).rejects.toThrow('超过');expect(progress.mock.calls.at(-1)![0]).toEqual({received:3,total:null});expect(cancel).toHaveBeenCalled();
});
it.each([{header:'4',parts:[[1,2]]},{header:'1',parts:[[1,2]]}])('rejects truncated and inconsistent streams (%j)',async({header,parts})=>{
  fetchMock.mockResolvedValue(reply(parts,{'Content-Length':header}));await expect(request()).rejects.toThrow(/不完整|不一致/);
});
it.each([{status:206,headers:{}},{status:200,headers:{'Content-Range':'bytes 0-1/8'}},{status:200,headers:{'Content-Encoding':'gzip'}}])('rejects partial or encoded bounded files (%j)',async({status,headers})=>{
  fetchMock.mockResolvedValue(reply([[1]],headers as Record<string,string>,status));await expect(request()).rejects.toThrow('完整');
});
it('aborts an in-flight stream, suppresses later progress and returns no bytes',async()=>{
  let stream!:ReadableStreamDefaultController<Uint8Array>;const cancelled=vi.fn(),progress=vi.fn(),controller=new AbortController();
  fetchMock.mockResolvedValue({...reply([]),body:new ReadableStream<Uint8Array>({start(c){stream=c as unknown as ReadableStreamDefaultController<Uint8Array>;},cancel:cancelled})});
  const result=request({signal:controller.signal,onProgress:progress}),rejected=expect(result).rejects.toMatchObject({name:'AbortError'});
  await vi.waitFor(()=>expect(progress).toHaveBeenCalledTimes(1));stream.enqueue(new Uint8Array([1,2]));await vi.waitFor(()=>expect(progress).toHaveBeenCalledTimes(2));
  controller.abort();await rejected;expect(cancelled).toHaveBeenCalledOnce();expect(progress).toHaveBeenCalledTimes(2);
});
it('does not consume a response that arrives after cancellation',async()=>{
  const controller=new AbortController(),progress=vi.fn();fetchMock.mockImplementation(async()=>{controller.abort();return reply([[1,2]]);});
  await expect(request({signal:controller.signal,onProgress:progress})).rejects.toMatchObject({name:'AbortError'});expect(progress).not.toHaveBeenCalled();
});
it('returns HTTP failures for the caller, reports transport failures and times out a stuck stream',async()=>{
  fetchMock.mockResolvedValueOnce(reply([],{},401));expect((await request()).status).toBe(401);
  fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));await expect(request()).rejects.toThrow('WebDAV 连接失败');
  vi.useFakeTimers();fetchMock.mockResolvedValue({...reply([]),body:new ReadableStream()});
  const result=request(),rejected=expect(result).rejects.toThrow('超时');await vi.advanceTimersByTimeAsync(300001);await rejected;
});
