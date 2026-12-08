import 'fake-indexeddb/auto';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {defaultSpeechSettings,speechChunks,speechCommand} from './read-aloud';
import * as storage from './storage';
import {HTTP_TTS_KEY} from './http-tts-rules';

const bridge=vi.hoisted(()=>({invoke:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>({isTauri:()=>true,invoke:bridge.invoke}));
beforeEach(async()=>{
  vi.stubGlobal('navigator',{userAgent:'Android'});
  bridge.invoke.mockReset();bridge.invoke.mockResolvedValue({json:JSON.stringify({state:'idle',error:''})});
  await speechCommand('stop');
  await storage.put('settings',HTTP_TTS_KEY,[{id:121,name:'Public voice',url:'https://audio.test/?text={{speakText}}',lastUpdateTime:1}]);
});
afterEach(()=>vi.unstubAllGlobals());
it('switches from a native engine error through paused state and retries with fresh HTTP requests',async()=>{
  const calls:Record<string,any>[]=[];
  bridge.invoke.mockImplementation(async(_command,args)=>{
    const request=JSON.parse(args.payload);calls.push(request);
    return {json:JSON.stringify(request.action==='pause'?{state:'paused',error:'No system voice'}:request.action==='start'?{state:'error',error:'No system voice'}:{state:'paused',error:''})};
  });
  await speechCommand('start',{bookId:'public',chunks:speechChunks('Public text',0,'Public'),settings:defaultSpeechSettings});
  await expect(speechCommand('settings',{settings:{...defaultSpeechSettings,engine:'http:121'}})).resolves.toMatchObject({state:'paused',error:''});
  expect(calls.map(call=>call.action)).toEqual(['pause','start','pause','settings']);
  expect(calls[3].audioRequests[0].url).toBe('https://audio.test/?text=Public%20text');
  await speechCommand('resume');expect(calls.at(-1)?.action).toBe('resume');
});
it('still rejects a native bridge error without a speech state',async()=>{
  bridge.invoke.mockResolvedValue({json:JSON.stringify({error:'Native bridge unavailable'})});
  await expect(speechCommand('pause')).rejects.toThrow('Native bridge unavailable');
});
