import 'fake-indexeddb/auto';
import {beforeEach,expect,it,vi} from 'vitest';
import {prepareHttpSpeech} from './http-speech-script';
import {HTTP_TTS_KEY} from './http-tts-rules';
import {httpTtsSessionKey} from './http-tts-session';
import type {SpeechAudioResponse} from './http-speech-response';
import {fetchText} from './network';
import * as storage from './storage';

vi.mock('./network',()=>({fetchText:vi.fn()}));
const rule={id:126,name:'Public response check',lastUpdateTime:1,url:'https://audio.test/speak?text={{speakText}}',loginCheckJs:'result'};
const response:SpeechAudioResponse={url:'https://audio.test/speak',status:200,headers:{'Content-Type':'audio/wav','X-Public':'ok'},size:4,bodyBase64:btoa('RIFF')};
beforeEach(async()=>{vi.clearAllMocks();await storage.clearSourceState(httpTtsSessionKey(rule));await storage.put('settings',HTTP_TTS_KEY,[rule]);});
async function prepare(script:string,signal=new AbortController().signal,extra={}){
  const value={...rule,...extra,loginCheckJs:script};await storage.put('settings',HTTP_TTS_KEY,[value]);await storage.clearSourceState(httpTtsSessionKey(value));
  return {value,result:await prepareHttpSpeech(value,'甲{{literal}}',1,true,undefined,signal)};
}
it('checks original binary bytes and case-insensitive headers without decoding or consuming audio',async()=>{
  const {value,result}=await prepare('if(result.code()!==200||result.header("X-PUBLIC")!=="ok"||result.headers().get("Content-Type")!=="audio/wav"||result.body().bytes().join(",")!=="82,73,70,70"||result.body().string()!=="RIFF"||result.body().contentLength()!==4)throw Error("bad response");source.put("checked",speakText);result');
  try{expect(result.request.responseCheck).toBe(true);await result.check(response);expect(await storage.sourceState(httpTtsSessionKey(value))).toEqual({});await result.commit(()=>true);expect((await storage.sourceState(httpTtsSessionKey(value)))['source:checked']).toEqual({value:'甲{{literal}}'});expect(fetchText).not.toHaveBeenCalled();}
  finally{result.close();}
});
it('shares the request script and library scope with the response check',async()=>{
  const {result}=await prepare('if(token!=="scope"||checkBody(result.body().string())!==true)throw Error("scope lost");result',undefined,{jsLib:'function checkBody(s){return s==="RIFF"}',url:'@js:var token="scope";"https://audio.test/speak"'});
  try{await expect(result.check(response)).resolves.toBeUndefined();}finally{result.close();}
});
it.each(['undefined','true','({body:()=>"RIFF"})','result={code:()=>200};result'])('rejects non-original response return: %s',async script=>{
  const {result}=await prepare(script);try{await expect(result.check(response)).rejects.toThrow('原始 result');}finally{result.close();}
});
it('discards script state after a rejected response and exposes HTTP errors to the checker',async()=>{
  const {value,result}=await prepare('source.put("checked","must discard");if(result.statusCode()===401&&JSON.parse(result.body().string()).error==="expired")throw Error("请重新登录");result');
  const body='{"error":"expired"}';try{await expect(result.check({...response,status:401,size:body.length,bodyBase64:btoa(body)})).rejects.toThrow('请重新登录');}finally{result.close();}
  expect(await storage.sourceState(httpTtsSessionKey(value))).toEqual({});
});
it('permits metadata-only checks on large audio while refusing truncated body inspection',async()=>{
  const large={...response,size:65537,bodyBase64:btoa('R'.repeat(65536))};
  const first=await prepare('if(result.body().contentLength()!==65537)throw Error("size");result');try{await first.result.check(large);}finally{first.result.close();}
  const second=await prepare('result.body().bytes();result');try{await expect(second.result.check(large)).rejects.toThrow('64 KiB');}finally{second.result.close();}
});
it('aborts an asynchronous response check and cannot save its partial session',async()=>{
  let observed:AbortSignal|undefined;vi.mocked(fetchText).mockImplementation((_r,signal)=>new Promise((_resolve,reject)=>{observed=signal;signal!.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError')));}));
  const controller=new AbortController(),{value,result}=await prepare('source.put("checked","partial");java.ajax("https://audio.test/check");result',controller.signal);
  const pending=result.check(response),rejected=expect(pending).rejects.toThrow();await vi.waitFor(()=>expect(observed).toBeDefined());controller.abort();result.close();await rejected;expect(observed?.aborted).toBe(true);expect(await storage.sourceState(httpTtsSessionKey(value))).toEqual({});
});
it('does not open a login window implicitly from a response check',async()=>{
  const {result}=await prepare('java.startBrowser("https://audio.test/login");result');try{await expect(result.check(response)).rejects.toThrow('不打开');}finally{result.close();}
});
it('bounds a waiting response check and discards its state on timeout',async()=>{
  let observed:AbortSignal|undefined;vi.mocked(fetchText).mockImplementation((_r,signal)=>new Promise((_resolve,reject)=>{observed=signal;signal!.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError')));}));
  const {result,value}=await prepare('source.put("checked","partial");java.ajax("https://audio.test/timeout");result');
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
  try{const pending=result.check(response),rejected=expect(pending).rejects.toThrow('30 秒');await vi.waitFor(()=>expect(observed).toBeDefined());await vi.advanceTimersByTimeAsync(30000);await rejected;expect(await storage.sourceState(httpTtsSessionKey(value))).toEqual({});}
  finally{vi.useRealTimers();result.close();}
});
