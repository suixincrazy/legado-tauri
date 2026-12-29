import 'fake-indexeddb/auto';
import {invoke} from '@tauri-apps/api/core';
import {unzipSync} from 'fflate';
import {afterEach,expect,it,vi} from 'vitest';
import {save,open} from '@tauri-apps/plugin-dialog';
import {writeFile} from '@tauri-apps/plugin-fs';
import {sendIconPack} from './navigation-icon-pack-transfer';
import {saveIconPack} from './navigation-icon-packs';

vi.mock('@tauri-apps/api/core',()=>({isTauri:()=>true,invoke:vi.fn()}));
vi.mock('@tauri-apps/plugin-dialog',()=>({open:vi.fn(),save:vi.fn()}));
vi.mock('@tauri-apps/plugin-fs',()=>({writeFile:vi.fn()}));
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMoyV34HwAFXQKCQwXHOAAAAABJRU5ErkJggg==';
const pack=saveIconPack({items:[],active:null},{name:'橙色',icons:{profile:{selected:png}}}).items[0];
const verify=(zip:Uint8Array)=>{
  const entries=unzipSync(zip);
  expect(Object.keys(entries)).toEqual(['settings_selected.png']);
  expect(btoa(String.fromCharCode(...entries['settings_selected.png']))).toBe(png.split(',')[1]);
};
const decode=(data:string)=>Uint8Array.from(atob(data),c=>c.charCodeAt(0));
afterEach(()=>{vi.unstubAllGlobals();vi.resetAllMocks();});
it('sends the same selected PNG to the Android save and share paths and honors save cancellation',async()=>{
  vi.stubGlobal('navigator',{userAgent:'Android'});
  vi.mocked(save).mockResolvedValueOnce(null).mockResolvedValueOnce('content://public/pack');
  expect(await sendIconPack(pack,false)).toBe(false);
  expect(writeFile).not.toHaveBeenCalled();
  expect(await sendIconPack(pack,false)).toBe(true);
  expect(save).toHaveBeenCalledWith({defaultPath:'橙色.zip',filters:[expect.objectContaining({extensions:['zip']})]});
  const [uri,bytes]=vi.mocked(writeFile).mock.calls[0];
  expect(uri).toBe('content://public/pack');
  verify(bytes as Uint8Array);
  vi.mocked(invoke).mockResolvedValueOnce({json:'{"value":true}'});
  expect(await sendIconPack(pack,true)).toBe(true);
  const [operation,args]=vi.mocked(invoke).mock.calls[0];
  expect(operation).toBe('java_bridge');
  const request=JSON.parse((args as {payload:string}).payload);
  expect(request).toMatchObject({operation:'share',name:'橙色.zip',mime:'application/zip'});
  verify(decode(request.base64));
});
it('routes both iPhone and desktop-mode iPad to the staged ZIP, including cancellation',async()=>{
  for(const userAgent of ['iPhone','Macintosh']){
    vi.stubGlobal('navigator',{userAgent,maxTouchPoints:5});
    for(const share of [false,true]){
      vi.mocked(invoke).mockResolvedValueOnce({json:'{"value":false}'});
      expect(await sendIconPack(pack,share)).toBe(false);
      const [command,args]=vi.mocked(invoke).mock.calls.at(-1)!;
      expect(command).toBe('source_browser');
      const request=(args as {request:{base64:string}}).request;
      expect(request).toMatchObject({mode:'iconPack',action:share?'share':'export',name:'橙色.zip'});
      verify(decode(request.base64));
    }
  }
  expect(save).not.toHaveBeenCalled();expect(open).not.toHaveBeenCalled();
});
