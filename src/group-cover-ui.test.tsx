import 'fake-indexeddb/auto';
import {act,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {beforeEach,afterEach,expect,it,vi,type Mock} from 'vitest';
import {GroupManager} from './LibraryManager';
import {GroupCover} from './GroupCover';
import {Modal} from './ui';
import {pickFiles} from './files';
import {prepareGroupCover} from './group-cover';
import type {BookGroup} from './model';
vi.mock('./files',()=>({pickFiles:vi.fn()}));
vi.mock('./group-cover',async original=>({...await original<typeof import('./group-cover')>(),prepareGroupCover:vi.fn()}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const cover='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const initial:BookGroup[]=[{id:'one',name:'Original',order:0,show:true,enableRefresh:true,bookSort:2,onlyUpdateRead:true},{id:'two',name:'Other',order:1,show:false,enableRefresh:false}];
let host:HTMLDivElement,root:ReturnType<typeof createRoot>,save:Mock<(groups:BookGroup[],removed?:string)=>Promise<void>>;
const button=(text:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent===text||b.getAttribute('aria-label')===text)!;
const click=async(text:string)=>act(async()=>button(text).click());
const submit=()=>act(async()=>host.querySelector('form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
async function name(value:string){await act(async()=>{const input=host.querySelector<HTMLInputElement>('[aria-label="分组名称"]')!;Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));});}
async function render(groups=initial){function Harness(){const [rows,setRows]=useState(groups);return <GroupManager groups={rows} save={async(next,removed)=>{await save(next,removed);setRows(next);}}/>;}await act(async()=>root.render(<Harness/>));}
beforeEach(()=>{host=document.createElement('div');document.body.append(host);root=createRoot(host);save=vi.fn(async()=>{});vi.mocked(pickFiles).mockReset().mockResolvedValue([{name:'Public.png',bytes:new Uint8Array([1])}]);vi.mocked(prepareGroupCover).mockReset().mockResolvedValue(cover);});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();});
it('previews and cancels a selected picture without persisting, then saves only the edited group',async()=>{
  await render();await click('Original');await click('选择封面');expect(save).not.toHaveBeenCalled();expect(host.querySelector<HTMLImageElement>('form img')!.src).toBe(cover);await click('取消');expect(host.querySelector('form img')).toBeNull();await click('Original');expect(host.querySelector('form img')).toBeNull();
  await click('选择封面');await submit();expect(save).toHaveBeenCalledTimes(1);expect(save.mock.calls[0][0]).toEqual([{...initial[0],cover},initial[1]]);expect(host.querySelector<HTMLImageElement>('.book-group-row img')!.src).toBe(cover);await click('Original');expect(host.querySelector<HTMLImageElement>('form img')!.src).toBe(cover);
});
it('makes removal a draft that cancel reverses and save commits',async()=>{
  await render([{...initial[0],cover},initial[1]]);await click('Original');await click('移除封面');expect(save).not.toHaveBeenCalled();expect(host.querySelector('form img')).toBeNull();expect(host.querySelector('.book-group-row img')).not.toBeNull();await click('取消');await click('Original');expect(host.querySelector('form img')).not.toBeNull();await click('移除封面');await submit();expect(save.mock.calls[0][0]).toEqual([{...initial[0],cover:''},initial[1]]);expect(host.querySelector('.book-group-row img')).toBeNull();
});
it('keeps a failed save editable and can retry the same selected cover',async()=>{
  await render();await click('Original');await click('选择封面');save.mockRejectedValueOnce(new Error('Public storage full'));await submit();expect(host.querySelector('[role=alert]')!.textContent).toContain('storage full');expect(host.querySelector('form img')).not.toBeNull();expect(button('保存')).toBeDefined();await submit();expect(save).toHaveBeenCalledTimes(2);expect(save.mock.calls[1][0][0].cover).toBe(cover);
});
it('retains the existing draft on picker cancellation and decode failure',async()=>{
  await render([{...initial[0],cover}]);await click('Original');vi.mocked(pickFiles).mockResolvedValueOnce([]);await click('选择封面');expect(host.querySelector<HTMLImageElement>('form img')!.src).toBe(cover);vi.mocked(prepareGroupCover).mockRejectedValueOnce(new Error('Invalid image'));await click('选择封面');expect(host.querySelector('[role=alert]')!.textContent).toBe('Invalid image');expect(host.querySelector<HTMLImageElement>('form img')!.src).toBe(cover);expect(save).not.toHaveBeenCalled();
});
it('ignores a late file chooser result after switching to a different group',async()=>{
  let finish!:(files:any)=>void;vi.mocked(pickFiles).mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));await render();await click('Original');await click('选择封面');expect(button('保存').disabled).toBe(true);await click('Other');await act(async()=>finish([{name:'Late.png',bytes:new Uint8Array([1])}]));expect(prepareGroupCover).not.toHaveBeenCalled();expect(host.querySelector('form img')).toBeNull();await submit();expect(save.mock.calls[0][0][1].cover).toBeUndefined();expect(save.mock.calls[0][0][0]).toEqual(initial[0]);
});
it('aborts a pending decode on cancel and ignores its late result',async()=>{
  let finish!:(result:string)=>void;vi.mocked(prepareGroupCover).mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}));await render();await click('Original');await click('选择封面');const signal=vi.mocked(prepareGroupCover).mock.calls[0][1]!;await click('取消');expect(signal.aborted).toBe(true);await act(async()=>finish(cover));expect(host.querySelector('form img')).toBeNull();expect(save).not.toHaveBeenCalled();
});
it('creates a group with a selected cover, blocks duplicate names and resets a new draft',async()=>{
  await render();await name('Original');await click('选择封面');await submit();expect(host.querySelector('[role=alert]')!.textContent).toContain('已存在');expect(save).not.toHaveBeenCalled();await name('New');await submit();const row=save.mock.calls[0][0][2];expect(row).toMatchObject({name:'New',cover,show:true,enableRefresh:true,bookSort:-1,onlyUpdateRead:false});expect(save.mock.calls[0][0].slice(0,2)).toEqual(initial);
  await name('Abandoned');await click('选择封面');await click('取消');expect((host.querySelector('[aria-label="分组名称"]') as HTMLInputElement).value).toBe('');expect(host.querySelector('form img')).toBeNull();
});
it('prevents duplicate saves while retaining group controls',async()=>{
  let finish!:()=>void;save.mockReturnValueOnce(new Promise<void>(resolve=>{finish=resolve;}));await render();await click('Original');await click('选择封面');await submit();await submit();expect(save).toHaveBeenCalledTimes(1);expect(button('正在保存').disabled).toBe(true);expect(button('编辑分组 Other').disabled).toBe(true);await act(async()=>finish());expect(button('新建').disabled).toBe(false);
});
it('renders a recoverable default icon for missing or broken pictures without fetching remote URLs',async()=>{
  await act(async()=>root.render(<GroupCover cover={cover} name="Group"/>));await act(async()=>host.querySelector('img')!.dispatchEvent(new Event('error')));expect(host.querySelector('img')).toBeNull();expect(host.querySelector('[role=img]')!.getAttribute('aria-label')).toContain('无法显示');expect(host.textContent).toContain('默认');
  await act(async()=>root.render(<GroupCover cover="https://fixture.test/picture.png" name="Group"/>));expect(host.querySelector('img')).toBeNull();await act(async()=>root.render(<GroupCover name="Group"/>));expect(host.querySelector('[role=img]')!.getAttribute('aria-label')).toContain('默认分组封面');
});
it('closes an unsaved picture with Escape and keeps focus cycling in the group page',async()=>{
  const close=vi.fn();await act(async()=>root.render(<Modal title="分组管理" close={close}><GroupManager groups={initial} save={save}/></Modal>));await click('Original');await click('选择封面');await act(async()=>button('关闭').focus());expect(document.activeElement).toBe(button('关闭'));await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true})));expect(document.activeElement).not.toBe(button('关闭'));expect(host.contains(document.activeElement)).toBe(true);await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true})));expect(document.activeElement).toBe(button('关闭'));await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));expect(close).toHaveBeenCalledOnce();expect(save).not.toHaveBeenCalled();
});
