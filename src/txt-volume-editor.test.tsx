import 'fake-indexeddb/auto';
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {TxtTocManager} from './TxtTocManager';
import {Modal} from './ui';
import {scanTxtHeadings,type TxtTocRule} from './txt-rules-engine';
import * as storage from './storage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
const initial:TxtTocRule={id:17,name:'山行',rule:'^第.[卷章].*$',example:'第一卷\n序文\n第一章\n行路\n第二卷',enable:false,serialNumber:3,replacement:''};
let host:HTMLDivElement,root:ReturnType<typeof createRoot>;
const field=(label:string)=>host.querySelector<HTMLTextAreaElement>('textarea[aria-label="'+label+'"]')!;
const result=()=>host.querySelector('[aria-label="目录测试结果"]')?.textContent;
const error=()=>host.querySelector('[role="alert"]')?.textContent;
const saved=()=>storage.preference<TxtTocRule[]>('txtTocRules',[]);
const button=(label:string,parent:Element=host)=>Array.from(parent.querySelectorAll('button')).find(b=>b.getAttribute('aria-label')===label||b.textContent===label)!;
const click=(label:string,parent?:Element)=>act(async()=>button(label,parent).click());
async function change(label:string,value:string){
  await act(async()=>{
    const el=field(label);
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(el,value);
    el.dispatchEvent(new Event('input',{bubbles:true}));
  });
}
beforeEach(async()=>{
  await storage.put('settings','txtTocRules',[initial]);
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
  await act(async()=>root.render(<Modal title="TXT目录规则" toolbarId="txt-rule-toolbar" close={()=>{}}><TxtTocManager notify={()=>{}}/></Modal>));
  await vi.waitFor(async()=>{await act(async()=>{});expect(button('编辑 山行')).toBeTruthy();});
  await click('编辑 山行');
});
afterEach(async()=>{
  await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();vi.restoreAllMocks();
});

it('shows real chapter output and invalidates an old preview even when the newer one has already finished',async()=>{
  const finish:(()=>void)[]=[];
  vi.stubGlobal('Worker',class {
    onmessage=(event:unknown)=>{};
    postMessage({text,pattern,volumeRule}:{text:string;pattern:string;volumeRule?:string}){
      finish.push(()=>this.onmessage({data:{headings:scanTxtHeadings(text,pattern,volumeRule)}}));
    }
    terminate(){}
  });
  expect(field('分卷正则').value).toBe('');
  await click('测试');await change('分卷正则','^第.卷');await click('测试');
  await act(async()=>finish[1]());
  const shown=result();
  expect(shown?.split('\n').map(line=>line.replace(/\s+/g,' '))).toEqual(['分卷 第一卷','章节 第一卷','章节 第一章','分卷 第二卷']);
  await act(async()=>finish[0]());expect(result()).toBe(shown);
  await change('分卷正则','');expect(result()).toBeUndefined();expect(await saved()).toEqual([initial]);
});

it('preserves a draft through an invalid back-dialog save and a storage failure, then writes only once on retry',async()=>{
  await change('分卷正则','[');await click('关闭');
  await click('保存',host.querySelector('[aria-label="保存目录规则"]')!);
  expect(error()).toContain('分卷正则');expect(field('分卷正则').value).toBe('[');expect(await saved()).toEqual([initial]);
  await change('分卷正则','^第.卷');
  const put=vi.spyOn(storage,'put').mockRejectedValueOnce(new Error('写入失败'));
  await click('保存');expect(error()).toContain('写入失败');expect(await saved()).toEqual([initial]);
  expect(field('分卷正则').value).toBe('^第.卷');
  put.mockClear();await act(async()=>{button('保存').click();button('保存').click();});
  await vi.waitFor(async()=>{await act(async()=>{});expect(button('编辑 山行')).toBeTruthy();});
  expect(put).toHaveBeenCalledOnce();expect(await saved()).toEqual([{...initial,volumeRule:'^第.卷'}]);
});
