import 'fake-indexeddb/auto';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {prepareHttpSpeech} from './http-speech-script';
import {HTTP_TTS_KEY} from './http-tts-rules';
import {httpTtsSessionKey} from './http-tts-session';
import {fetchText} from './network';
import {dynamicHttpSpeech,httpSpeechRequest} from './http-read-aloud';
import * as storage from './storage';
import {publicHttpTtsRule} from '../scripts/http-tts-login-fixture';

vi.mock('./network',()=>({fetchText:vi.fn()}));
const base=publicHttpTtsRule('https://audio.test');
const rule={...base,id:125,jsLib:'function audioPath(text){return "https://audio.test/audio?text="+encodeURIComponent(text)}',url:'@js:audioPath(speakText)+","+JSON.stringify({method:"POST",body:{speed:speakSpeed,voice:currentToneID,emotion:currentEmotionTag}})'};
beforeEach(async()=>{vi.clearAllMocks();await storage.put('settings',HTTP_TTS_KEY,[rule]);await storage.clearSourceState(httpTtsSessionKey(rule));});
afterEach(()=>vi.unstubAllGlobals());
it('runs the existing sandbox library with speech bindings and validates generated JSON requests',async()=>{
  const before=await storage.backupData(),result=await prepareHttpSpeech(rule,'引号"&😀',1.2,false,{speaker:'public-female',emotion:'happy'},new AbortController().signal);
  try{
    expect(new URL(result.request.url).searchParams.get('text')).toBe('引号"&😀');expect(result.request.method).toBe('POST');
    expect(JSON.parse(result.request.body!)).toEqual({speed:12,voice:'public-female',emotion:'happy'});expect(fetchText).not.toHaveBeenCalled();
    expect({...await storage.backupData(),created:before.created}).toEqual(before);
  }finally{result.close();}
});
it('preserves static text escaping when a rule also loads a script library',async()=>{
  const changed={...rule,header:'{"X-Text":"{{speakText}}","X-Speed":"{{speakSpeed}}"}',url:'https://audio.test/audio?text={{speakText}}'};await storage.put('settings',HTTP_TTS_KEY,[changed]);
  const result=await prepareHttpSpeech(changed,'甲&乙"{{literal}}',1,true,undefined,new AbortController().signal);
  try{expect(new URL(result.request.url).searchParams.get('text')).toBe('甲&乙"{{literal}}');expect(result.request.headers).toMatchObject({'x-text':'甲&乙"{{literal}}','x-speed':'10'});}finally{result.close();}
});
it('treats speech text in generated JSON as data and evaluates a dynamic header only on playback',async()=>{
  const changed={...rule,header:'@js:({"X-Speed":String(speakSpeed)})',url:'@js:"https://audio.test/audio,"+JSON.stringify({method:"POST",body:{text:speakText}})'};await storage.put('settings',HTTP_TTS_KEY,[changed]);
  const text='甲{{source.put("injected","yes")}}&乙',result=await prepareHttpSpeech(changed,text,1,true,undefined,new AbortController().signal);
  try{
    expect(JSON.parse(result.request.body!)).toEqual({text});expect(result.request.headers['x-speed']).toBe('10');
    await result.commit(()=>true);expect((await storage.sourceState(httpTtsSessionKey(changed)))['source:injected']).toBeUndefined();
  }finally{result.close();}
});
it.each(['{"X-Speed":"{{String(speakSpeed + 1)}}"}','<js>({"X-Speed":String(speakSpeed + 1)})</js>'])('resolves speech header expressions inside the existing sandbox: %s',async header=>{
  const changed={...rule,header};await storage.put('settings',HTTP_TTS_KEY,[changed]);
  const result=await prepareHttpSpeech(changed,'甲',1,true,undefined,new AbortController().signal);
  try{expect(result.request.headers['x-speed']).toBe('11');}finally{result.close();}
});
it('keeps script state isolated until accepted and rejects concurrent login changes',async()=>{
  const changed={...rule,url:'@js:source.put("speech","prepared");audioPath(speakText)'};await storage.put('settings',HTTP_TTS_KEY,[changed]);
  const result=await prepareHttpSpeech(changed,'甲',1,true,undefined,new AbortController().signal),key=httpTtsSessionKey(changed);
  try{
    expect(await storage.sourceState(key)).toEqual({});
    await storage.saveSourceState(key,{'source:other':{value:'concurrent'}});
    await expect(result.commit(()=>true)).rejects.toThrow('变化');expect(await storage.sourceState(key)).toEqual({'source:other':{value:'concurrent'}});
  }finally{result.close();}
});
it('commits accepted script state without announcing a new login and invalidating playback',async()=>{
  const changed={...rule,url:'@js:source.put("speech","accepted");audioPath(speakText)'};await storage.put('settings',HTTP_TTS_KEY,[changed]);
  const listener=vi.fn();window.addEventListener('legado-http-tts-session-change',listener);
  const result=await prepareHttpSpeech(changed,'甲',1,true,undefined,new AbortController().signal);
  try{await result.commit(()=>true);expect((await storage.sourceState(httpTtsSessionKey(changed)))['source:speech']).toEqual({value:'accepted'});expect(listener).not.toHaveBeenCalled();}
  finally{result.close();window.removeEventListener('legado-http-tts-session-change',listener);}
});
it('aborts library network and never saves partial script state',async()=>{
  const changed={...rule,jsLib:JSON.stringify({remote:'https://audio.test/library.js'})};await storage.put('settings',HTTP_TTS_KEY,[changed]);
  let observed:AbortSignal|undefined;
  vi.mocked(fetchText).mockImplementation((_value,signal)=>new Promise((_resolve,reject)=>{observed=signal;signal!.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError')));}));
  const controller=new AbortController(),pending=prepareHttpSpeech(changed,'甲',1,true,undefined,controller.signal);const rejected=expect(pending).rejects.toThrow();
  await vi.waitFor(()=>expect(observed).toBeDefined());controller.abort();await rejected;expect(observed?.aborted).toBe(true);expect(await storage.sourceState(httpTtsSessionKey(changed))).toEqual({});
});
it('reports an overall preparation timeout so playback cannot retry it automatically',async()=>{
  const changed={...rule,jsLib:JSON.stringify({remote:'https://audio.test/timeout.js'})};await storage.put('settings',HTTP_TTS_KEY,[changed]);
  let observed:AbortSignal|undefined;
  vi.mocked(fetchText).mockImplementation((_value,signal)=>new Promise((_resolve,reject)=>{observed=signal;signal!.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError')));}));
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
  try{
    const pending=prepareHttpSpeech(changed,'甲',1,true,undefined,new AbortController().signal),rejected=expect(pending).rejects.toThrow('30 秒');
    await vi.waitFor(()=>expect(observed).toBeDefined());await vi.advanceTimersByTimeAsync(30000);await rejected;expect(observed?.aborted).toBe(true);
  }finally{vi.useRealTimers();}
});
it.each(['@js:"file:///audio.wav"','@js:"https://u:p@audio.test/"','@js:"https://audio.test/,{\\"method\\":\\"DELETE\\"}"','@js:42','@js:java.ajax("/relative");"https://audio.test/audio"'])('rejects invalid generated requests: %s',async url=>{
  const changed={...rule,url};await storage.put('settings',HTTP_TTS_KEY,[changed]);await expect(prepareHttpSpeech(changed,'甲',1,true,undefined,new AbortController().signal)).rejects.toThrow();
});
it('passes the preceding fragment through ordered mixed scripts and a literal tail',async()=>{
  const changed={...rule,url:'https://audio.test/start<JS>result+"/first"</JS>@result/second<js>result+"/third"</js>@result?speed={{speakSpeed}}'};
  await storage.put('settings',HTTP_TTS_KEY,[changed]);
  const prepared=await prepareHttpSpeech(changed,'甲',1.2,false,undefined,new AbortController().signal);
  try{expect(prepared.request.url).toBe('https://audio.test/start/first/second/third?speed=12');}finally{prepared.close();}
});
it('initializes a leading script result with the original template and supports trailing @js',async()=>{
  const changed={...rule,url:'<js>result.startsWith("<js>")?"https://audio.test/start":"bad"</js>@result/path@js:result+"?last=yes"'};
  await storage.put('settings',HTTP_TTS_KEY,[changed]);
  const prepared=await prepareHttpSpeech(changed,'甲',1,true,undefined,new AbortController().signal);
  try{expect(prepared.request.url).toBe('https://audio.test/start/path?last=yes');}finally{prepared.close();}
});
it('rewrites the absolute URL in a js option with shared library, bindings and generated body data',async()=>{
  const text='甲{{source.put("injected","yes")}}"&😀';
  const changed={...rule,url:'https://audio.test/base<js>result+","+JSON.stringify({method:"POST",charset:"UTF-8",body:{text:speakText},headers:{"X-Test":"value"},js:"source.put(\\"address\\",result); audioPath(speakText)+\\"&speed=\\"+speakSpeed"})</js>'};
  await storage.put('settings',HTTP_TTS_KEY,[changed]);
  const prepared=await prepareHttpSpeech(changed,text,1.2,false,undefined,new AbortController().signal);
  try{
    expect(new URL(prepared.request.url).searchParams.get('text')).toBe(text);expect(new URL(prepared.request.url).searchParams.get('speed')).toBe('12');
    expect(prepared.request.headers).toMatchObject({'x-test':'value'});expect(JSON.parse(prepared.request.body!)).toEqual({text});
    expect(await storage.sourceState(httpTtsSessionKey(changed))).toEqual({});await prepared.commit(()=>true);
    const state=await storage.sourceState(httpTtsSessionKey(changed));expect(state['source:address']).toEqual({value:'https://audio.test/base'});expect(state['source:injected']).toBeUndefined();
  }finally{prepared.close();}
});
it('routes a plain js option through deferred preparation and uses the resolved origin',async()=>{
  const changed={...rule,jsLib:null,url:'https://audio.test/path,'+JSON.stringify({js:'baseUrl+"/final?original="+encodeURIComponent(result)',charset:'utf8'})};
  expect(dynamicHttpSpeech(changed)).toBe(true);await storage.put('settings',HTTP_TTS_KEY,[changed]);
  const prepared=await prepareHttpSpeech(changed,'甲',1,true,undefined,new AbortController().signal);
  try{expect(prepared.request.url).toBe('https://audio.test/final?original=https%3A%2F%2Faudio.test%2Fpath');}finally{prepared.close();}
});
it('keeps original tail expressions single-pass when inserting generated data',async()=>{
  const text='{{source.put("injected","yes")}}',changed={...rule,url:'<js>"https://audio.test/audio,"+JSON.stringify({method:"POST",body:{text:speakText}})</js>@result'};
  await storage.put('settings',HTTP_TTS_KEY,[changed]);const prepared=await prepareHttpSpeech(changed,text,1,true,undefined,new AbortController().signal);
  try{expect(JSON.parse(prepared.request.body!).text).toBe(text);await prepared.commit(()=>true);expect((await storage.sourceState(httpTtsSessionKey(changed)))['source:injected']).toBeUndefined();}finally{prepared.close();}
});
it('preserves quoted static body and header bindings alongside a js option',async()=>{
  const text='"{{source.put("injected","yes")}}&甲',changed={...rule,jsLib:null,url:'https://audio.test/path?text={{speakText}},'+JSON.stringify({method:'POST',body:{text:'{{speakText}}'},headers:{'X-Text':'{{speakText}}'},js:'result+"&rewritten=yes"'})};
  await storage.put('settings',HTTP_TTS_KEY,[changed]);const prepared=await prepareHttpSpeech(changed,text,1,true,undefined,new AbortController().signal);
  try{expect(new URL(prepared.request.url).searchParams.get('text')).toBe(text);expect(JSON.parse(prepared.request.body!).text).toBe(text);expect(prepared.request.headers['x-text']).toBe(text);await prepared.commit(()=>true);expect((await storage.sourceState(httpTtsSessionKey(changed)))['source:injected']).toBeUndefined();}finally{prepared.close();}
});
it('cancels an in-flight js option and discards earlier chain state',async()=>{
  const changed={...rule,url:'https://audio.test/start<js>source.put("partial","yes");result+","+JSON.stringify({js:"java.ajax(\\"https://audio.test/wait\\");result"})</js>'};
  await storage.put('settings',HTTP_TTS_KEY,[changed]);let observed:AbortSignal|undefined;
  vi.mocked(fetchText).mockImplementation((_value,signal)=>new Promise((_resolve,reject)=>{observed=signal;signal!.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError')));}));
  const controller=new AbortController(),pending=prepareHttpSpeech(changed,'甲',1,true,undefined,controller.signal),rejected=expect(pending).rejects.toThrow();
  await vi.waitFor(()=>expect(observed).toBeDefined());controller.abort();await rejected;
  expect(observed?.aborted).toBe(true);expect(await storage.sourceState(httpTtsSessionKey(changed))).toEqual({});
});
it.each([
  {js:'"file:///private"'}, {js:'"https://user:secret@audio.test/"'}, {js:'42'}, {js:42},
  {js:'result',bodyJs:'source.put("unexpected","yes")'}, {js:'result',retry:4},
  {js:'result',charset:'GBK'}, {js:'result',method:'HEAD'}, {js:'"a".repeat(65537)'}
])('rejects invalid rewritten requests or unsupported options: %j',async options=>{
  const changed={...rule,jsLib:null,url:'https://audio.test/audio,'+JSON.stringify(options)};await storage.put('settings',HTTP_TTS_KEY,[changed]);
  await expect(prepareHttpSpeech(changed,'甲',1,true,undefined,new AbortController().signal)).rejects.toThrow();
  expect(await storage.sourceState(httpTtsSessionKey(changed))).toEqual({});
});
it('accepts explicit UTF-8 for static requests without changing text escaping',()=>{
  const changed={...rule,jsLib:null,url:'https://audio.test/audio?text={{speakText}},'+JSON.stringify({charset:'UTF-8'})};
  expect(dynamicHttpSpeech(changed)).toBe(false);expect(new URL(httpSpeechRequest(changed,'甲&乙',1,true).url).searchParams.get('text')).toBe('甲&乙');
  expect(()=>httpSpeechRequest({...changed,url:changed.url.replace('UTF-8','GBK')},'甲',1,true)).toThrow('UTF-8');
});

it.each([0,1,3,-2])('preserves bounded retry in static and generated audio requests: %s',async retry=>{
  for(const generated of [false,true]){
    const options={retry,method:'POST',body:{text:'甲'}};
    const url=generated?'@js:'+JSON.stringify('https://audio.test/audio,'+JSON.stringify(options)):'https://audio.test/audio,'+JSON.stringify(options);
    const changed={...rule,url};await storage.put('settings',HTTP_TTS_KEY,[changed]);
    const prepared=await prepareHttpSpeech(changed,'甲',1,true,undefined,new AbortController().signal);
    try{expect(prepared.request.retry??0).toBe(Math.max(0,retry));expect(JSON.parse(prepared.request.body!)).toEqual({text:'甲'});}finally{prepared.close();}
  }
});
