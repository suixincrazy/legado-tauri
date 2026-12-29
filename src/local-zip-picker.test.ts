import 'fake-indexeddb/auto';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {pickZipSource,browserZipSource} from './local-zip-picker';
import {ZIP_FILE_LIMIT,ICON_PACK_ZIP_LIMIT} from './local-zip-model';

const native=vi.hoisted(()=>({enabled:true,open:vi.fn(),fsOpen:vi.fn(),invoke:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>({isTauri:()=>native.enabled,invoke:native.invoke}));
vi.mock('@tauri-apps/plugin-dialog',()=>({open:native.open}));
vi.mock('@tauri-apps/plugin-fs',()=>({open:native.fsOpen}));
beforeEach(()=>{vi.clearAllMocks();native.enabled=true;native.open.mockResolvedValue('file:///public/中文%25.zip');});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();document.body.innerHTML='';});
it('reads a selected native file with bounded chunks and closes after success',async()=>{
  const expected=new Uint8Array(600000).fill(65);let offset=0;const handle={read:vi.fn(async(buffer:Uint8Array)=>{const n=Math.min(buffer.length,expected.length-offset);buffer.set(expected.subarray(offset,offset+n));offset+=n;return n||null;}),close:vi.fn(async()=>{})};native.fsOpen.mockResolvedValue(handle);
  const source=await pickZipSource(),progress=vi.fn();expect(source?.name).toBe('中文%.zip');const result=await source!.read(new AbortController().signal,progress);expect(Array.from(result)).toEqual(Array.from(expected));expect(Math.max(...handle.read.mock.calls.map(c=>c[0].length))).toBeLessThanOrEqual(256*1024);expect(native.fsOpen).toHaveBeenCalledWith('file:///public/中文%25.zip',{read:true});expect(handle.close).toHaveBeenCalled();
});
it('rejects oversized native streams without an unbounded read and closes on read failure or cancellation',async()=>{
  const handle={read:vi.fn(async(buffer:Uint8Array)=>buffer.length),close:vi.fn(async()=>{})};native.fsOpen.mockResolvedValue(handle);const source=await pickZipSource();await expect(source!.read(new AbortController().signal,()=>{})).rejects.toThrow('50 MB');expect(handle.read).toHaveBeenCalledTimes(201);expect(handle.close).toHaveBeenCalled();
  handle.read.mockRejectedValueOnce(new Error('Permission fixture'));await expect(source!.read(new AbortController().signal,()=>{})).rejects.toThrow('Permission');
  let finish!:(n:number)=>void;handle.read.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));const controller=new AbortController(),work=source!.read(controller.signal,()=>{});await vi.waitFor(()=>expect(finish).toBeDefined());controller.abort();finish(10);await expect(work).rejects.toMatchObject({name:'AbortError'});
});
it('enforces the smaller pack limit before copying browser files and while reading native streams',async()=>{
  expect(()=>browserZipSource({size:ICON_PACK_ZIP_LIMIT+1} as File,ICON_PACK_ZIP_LIMIT)).toThrow('16 MB');
  let received=0;
  const handle={read:vi.fn(async(buffer:Uint8Array)=>{received+=buffer.length;return buffer.length;}),close:vi.fn(async()=>{})};
  native.fsOpen.mockResolvedValue(handle);
  const source=await pickZipSource(ICON_PACK_ZIP_LIMIT);
  await expect(source!.read(new AbortController().signal,()=>{})).rejects.toThrow('16 MB');
  expect(received).toBe(ICON_PACK_ZIP_LIMIT+1);expect(handle.close).toHaveBeenCalled();
});
it('preserves system picker cancellation and reads Android display names without using URI IDs as names',async()=>{
  native.open.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('File picker cancelled'));expect(await pickZipSource()).toBeNull();expect(await pickZipSource()).toBeNull();expect(native.fsOpen).not.toHaveBeenCalled();
  vi.spyOn(navigator,'userAgent','get').mockReturnValue('Android');native.open.mockResolvedValue('content://public/documents/1234');native.invoke.mockResolvedValue({json:JSON.stringify({name:'真实%名字.zip'})});expect((await pickZipSource())!.name).toBe('真实%名字.zip');expect(native.invoke).toHaveBeenCalledWith('java_bridge',{payload:JSON.stringify({operation:'zipFileName',uri:'content://public/documents/1234'})});
});
it('limits browser file snapshots before reading and honors cancellation between chunks',async()=>{
  expect(()=>browserZipSource({size:ZIP_FILE_LIMIT+1} as File)).toThrow('50 MB');let calls=0;const controller=new AbortController(),file={name:'Browser.zip',size:600000,slice:(start:number,end:number)=>({arrayBuffer:async()=>{calls++;return new Uint8Array(Math.min(end,600000)-start).buffer;}})} as File;
  const source=browserZipSource(file);await expect(source.read(controller.signal,()=>controller.abort())).rejects.toMatchObject({name:'AbortError'});expect(calls).toBe(1);
});
it('removes its browser input after chooser cancellation or a file-size error',async()=>{
  native.enabled=false;vi.spyOn(HTMLInputElement.prototype,'click').mockImplementation(function(this:HTMLInputElement){queueMicrotask(()=>this.dispatchEvent(new Event('cancel')));});expect(await pickZipSource()).toBeNull();expect(document.querySelector('input')).toBeNull();
  vi.mocked(HTMLInputElement.prototype.click).mockImplementation(function(this:HTMLInputElement){Object.defineProperty(this,'files',{value:[{name:'Big.zip',size:ZIP_FILE_LIMIT+1}]});queueMicrotask(()=>this.dispatchEvent(new Event('change')));});await expect(pickZipSource()).rejects.toThrow('50 MB');expect(document.querySelector('input')).toBeNull();
});
