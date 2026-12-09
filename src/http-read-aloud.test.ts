import {afterEach,describe,expect,it,vi} from 'vitest';
import {checkSpeechAudioType,fetchSpeechAudio,httpSpeechRequest,HTTP_AUDIO_LIMIT} from './http-read-aloud';

const rule={id:121,name:'Public HTTP voice',url:'https://audio.test/speak?text={{speakText}}&rate={{speakSpeed}}',lastUpdateTime:1};
afterEach(()=>vi.unstubAllGlobals());
describe('HTTP speech request templates',()=>{
  it('encodes text once and uses the explicit or rule default speed',()=>{
    const request=httpSpeechRequest(rule,'引号"&😀{{literal}}',1.6,false),url=new URL(request.url);
    expect(url.searchParams.get('text')).toBe('引号"&😀{{literal}}');expect(url.searchParams.get('rate')).toBe('16');
    expect(new URL(httpSpeechRequest({...rule,speed:8},'文',2,true).url).searchParams.get('rate')).toBe('13');
  });
  it('builds templates on Android WebViews without Object.hasOwn',()=>{
    const saved=Object.hasOwn;try{Object.hasOwn=undefined as any;const request=httpSpeechRequest({...rule,url:'https://audio.test/?text={{encodeURIComponent(speakText)}}&speed={{speakSpeed}}'},'甲&乙',1,true);expect(new URL(request.url).searchParams.get('text')).toBe('甲&乙');}finally{Object.hasOwn=saved;}
  });
  it('substitutes JSON values before serialization and merges explicit headers',()=>{
    const options={method:'POST',headers:{'X-Public':'{{speakSpeed}}'},body:{text:'{{speakText}}',speed:'{{speakSpeed}}'}};
    const request=httpSpeechRequest({...rule,url:'https://audio.test/speak,'+JSON.stringify(options),header:'{"Content-Type":"application/json","X-Public":"old"}'},'引号"\n下一行',1.2,false);
    expect(request.headers).toEqual({'content-type':'application/json','x-public':'12'});expect(JSON.parse(request.body!)).toEqual({text:'引号"\n下一行',speed:'12'});
    expect(httpSpeechRequest({...rule,url:'https://audio.test/speak,'+JSON.stringify({method:'POST',body:'text={{encodeURIComponent(speakText)}}'})},'甲&乙',1,true).body).toBe('text=%E7%94%B2%26%E4%B9%99');
  });
  it.each([
    {...rule,jsLib:'throw Error()'}, {...rule,loginCheckJs:'result'}, {...rule,voiceListUrl:'https://audio.test/voices'},
    {...rule,url:'https://audio.test?text={{java.ajax("x")}}'}, {...rule,url:'https://audio.test,{"method":"POST","bodyJs":"result"}'},
    {...rule,url:'https://audio.test,{"method":"GET","body":"x"}'}, {...rule,header:'{"Cookie":"a=b"}'},
    {...rule,contentType:'(a+)+$'}, {...rule,concurrentRate:'0/1000'}, {...rule,concurrentRate:'1/2147483648'}, {...rule,pauseDuration:1.5},
  ])('rejects unsupported execution instead of silently dropping it: %j',value=>expect(()=>httpSpeechRequest(value,'测试',1,true)).toThrow());
  it('parses rule windows separately from chapter paragraph pauses',()=>{
    const timed=(concurrentRate:string,pauseDuration:number,end:boolean)=>httpSpeechRequest({...rule,concurrentRate,pauseDuration},'甲',1,true,undefined,end);
    expect(timed('2/1000',12000,true)).toMatchObject({rateLimit:{key:'http:121',count:2,interval:1000},pauseAfterMs:10000});
    expect(timed('800',500,false).rateLimit).toEqual({key:'http:121',count:1,interval:800});
    expect(timed('800',500,false).pauseAfterMs).toBeUndefined();expect(timed('0',-1,true).pauseAfterMs).toBeUndefined();
    expect(timed('',0,true).rateLimit).toBeUndefined();
  });
  it('rejects text substituted into request headers with line breaks',()=>expect(()=>httpSpeechRequest({...rule,header:'{"X-Text":"{{speakText}}"}'},'a\nb',1,true)).toThrow('换行'));
});
describe('bounded audio transport',()=>{
  it('checks an empty response status before refusing empty playback',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(null,{status:204,headers:{'content-type':'audio/wav'}})));
    const checked=vi.fn();await expect(fetchSpeechAudio(httpSpeechRequest(rule,'文',1,true),new AbortController().signal,checked)).rejects.toThrow('空音频');
    expect(checked).toHaveBeenCalledWith(expect.objectContaining({status:204,size:0,bodyBase64:''}));
  });
  it('preserves the downloaded binary after checking and cannot approve a bad status or media type',async()=>{
    const data=new Uint8Array([0,255,128,10]),check=vi.fn();
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(data,{headers:{'content-type':'audio/wav'}})));
    const blob=await fetchSpeechAudio(httpSpeechRequest(rule,'文',1,true),new AbortController().signal,check);
    const bytes=await new Promise<ArrayBuffer>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result as ArrayBuffer);reader.onerror=()=>reject(reader.error);reader.readAsArrayBuffer(blob);});expect(new Uint8Array(bytes)).toEqual(data);
    expect(check).toHaveBeenCalledWith(expect.objectContaining({bodyBase64:'AP+ACg=='}));
    vi.mocked(fetch).mockResolvedValueOnce(new Response(data,{status:401,headers:{'content-type':'audio/wav'}}));
    await expect(fetchSpeechAudio(httpSpeechRequest(rule,'文',1,true),new AbortController().signal,check)).rejects.toThrow('401');
    vi.mocked(fetch).mockResolvedValueOnce(new Response(data,{headers:{'content-type':'text/html'}}));
    await expect(fetchSpeechAudio(httpSpeechRequest(rule,'文',1,true),new AbortController().signal,check)).rejects.toThrow('不是音频');
  });
  it('accepts explicit audio and rejects text, missing and mismatched types',()=>{
    expect(checkSpeechAudioType('audio/wav; charset=binary','audio/.*')).toBe('audio/wav');
    for(const type of ['text/html','application/json',''])expect(()=>checkSpeechAudioType(type,'')).toThrow('不是音频');
    expect(()=>checkSpeechAudioType('audio/wav','audio/mpeg')).toThrow('不符');
  });
  it.each([503,'empty','type','limit'] as const)('rejects %s responses without returning audio',async kind=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(kind==='empty'?null:'bad',{status:kind===503?503:200,headers:{'content-type':kind==='type'?'text/plain':'audio/wav',...kind==='limit'?{'content-length':String(HTTP_AUDIO_LIMIT+1)}:{}}})));
    await expect(fetchSpeechAudio(httpSpeechRequest(rule,'文',1,true),new AbortController().signal)).rejects.toThrow();
  });
  it('aborts response-body reads and never returns partial data',async()=>{
    let aborted=false;
    vi.stubGlobal('fetch',vi.fn(async(_url,init)=>new Response(new ReadableStream({start(controller){controller.enqueue(new Uint8Array([1,2,3]));init.signal.addEventListener('abort',()=>{aborted=true;controller.error(new DOMException('cancelled','AbortError'));});}}),{headers:{'content-type':'audio/wav'}})));
    const controller=new AbortController(),pending=fetchSpeechAudio(httpSpeechRequest(rule,'文',1,true),controller.signal);await Promise.resolve();controller.abort();
    await expect(pending).rejects.toThrow();expect(aborted).toBe(true);
  });
});

describe('HTTP audio retry budget',()=>{
  const request=(retry=2)=>({...httpSpeechRequest(rule,'文',1,true),retry});
  const response=(status:number,size=3)=>new Response(new Uint8Array(size),{status,headers:{'content-type':status===200?'audio/wav':'text/plain'}});
  it.each([null,'2',1.5,4,Infinity,NaN])('rejects invalid retry before transport: %s',async retry=>{
    vi.stubGlobal('fetch',vi.fn());
    expect(()=>httpSpeechRequest({...rule,url:'https://audio.test/,'+JSON.stringify({retry})},'文',1,true)).toThrow('retry');
    await expect(fetchSpeechAudio({...request(),retry:retry as number},new AbortController().signal)).rejects.toThrow('retry');expect(fetch).not.toHaveBeenCalled();
  });
  it('uses one prepared request and checks only the final response',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(response(503)).mockResolvedValueOnce(response(429)).mockResolvedValueOnce(response(200)));
    const checked=vi.fn();await fetchSpeechAudio(request(),new AbortController().signal,checked);
    expect(fetch).toHaveBeenCalledTimes(3);expect(checked).toHaveBeenCalledTimes(1);expect(checked).toHaveBeenCalledWith(expect.objectContaining({status:200,size:3}));
    const calls=vi.mocked(fetch).mock.calls;expect(calls[1]).toEqual(calls[0]);expect(calls[2]).toEqual(calls[0]);
  });
  it('hands the exhausted final error to login checking and bounds attempts',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>response(401)));const checked=vi.fn(async()=>{throw Error('login expired');});
    await expect(fetchSpeechAudio(request(3),new AbortController().signal,checked)).rejects.toThrow('login expired');expect(fetch).toHaveBeenCalledTimes(4);expect(checked).toHaveBeenCalledTimes(1);
  });
  it.each([200,302])('does not retry status %s or failed response checking',async status=>{
    vi.stubGlobal('fetch',vi.fn(async()=>response(status)));const checked=vi.fn(async()=>{throw Error('check failed');});
    await expect(fetchSpeechAudio(request(),new AbortController().signal,checked)).rejects.toThrow('check failed');expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('does not retry a transport error',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockRejectedValue(new TypeError('network error')));
    await expect(fetchSpeechAudio(request(),new AbortController().signal)).rejects.toThrow('network error');expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('counts discarded response bytes against the same 8 MiB budget',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(response(503,HTTP_AUDIO_LIMIT-2)).mockResolvedValueOnce(response(200,3)));
    const checked=vi.fn();await expect(fetchSpeechAudio(request(),new AbortController().signal,checked)).rejects.toThrow('8 MiB');expect(fetch).toHaveBeenCalledTimes(2);expect(checked).not.toHaveBeenCalled();
  });
  it('cannot start another attempt after cancellation during an error body',async()=>{
    const controller=new AbortController();let entered=()=>{};const ready=new Promise<void>(resolve=>entered=resolve);
    vi.stubGlobal('fetch',vi.fn(async(_url,init)=>new Response(new ReadableStream({start(stream){stream.enqueue(new Uint8Array([1]));init.signal.addEventListener('abort',()=>stream.error(new DOMException('aborted','AbortError')));entered();}}),{status:503})));
    const pending=fetchSpeechAudio(request(),controller.signal),rejected=expect(pending).rejects.toThrow();await ready;controller.abort();await rejected;expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('does not renew the 30 second deadline for another attempt',async()=>{
    vi.useFakeTimers();
    try{
      vi.stubGlobal('fetch',vi.fn().mockImplementationOnce(async()=>{await new Promise(resolve=>setTimeout(resolve,20000));return response(503);}).mockImplementationOnce(async(_url,init)=>new Promise((_resolve,reject)=>init.signal.addEventListener('abort',()=>reject(new DOMException('deadline','AbortError'))))));
      const pending=fetchSpeechAudio(request(),new AbortController().signal),rejected=expect(pending).rejects.toThrow('deadline');
      await vi.advanceTimersByTimeAsync(20000);expect(fetch).toHaveBeenCalledTimes(2);await vi.advanceTimersByTimeAsync(10000);await rejected;expect(fetch).toHaveBeenCalledTimes(2);
    }finally{vi.useRealTimers();}
  });
});
