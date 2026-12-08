import {beforeEach,expect,it,vi} from 'vitest';
import {speechSourceSession} from './speech-source-session';
import {fetchText} from './network';
const platform=vi.hoisted(()=>({installed:true}));
vi.mock('@tauri-apps/api/core',()=>({isTauri:()=>platform.installed}));
vi.mock('./network',()=>({fetchText:vi.fn()}));
const source={bookSourceUrl:'https://speech.example.com',bookSourceName:'Public'};
beforeEach(()=>{platform.installed=true;vi.mocked(fetchText).mockReset().mockImplementation(async request=>({url:request.url,body:'Public',status:200}));});
it('isolates returned cookies by path, domain and expiry without mutating the saved session',async()=>{
  const original={'cookie:https://example.com':{value:'login=public'}},task=speechSourceSession(source,original,new AbortController().signal);
  vi.mocked(fetchText).mockResolvedValueOnce({url:source.bookSourceUrl+'/private/chapter',body:'Public',status:200,setCookies:['next=private; Path=/private; Secure','expired=gone; Max-Age=0; Path=/']});
  await task.request({url:source.bookSourceUrl+'/private/chapter',sourceKey:source.bookSourceUrl});
  expect(fetchText).toHaveBeenCalledWith(expect.objectContaining({cookieJar:false,redirect:'manual',headers:{Cookie:'login=public'}}),expect.any(AbortSignal));
  expect(task.cookie('get',source.bookSourceUrl+'/private/next')).toBe('next=private; login=public');expect(task.cookie('get',source.bookSourceUrl+'/other')).toBe('login=public');expect(task.cookie('get','https://other.test/private')).toBe('');expect(original).toEqual({'cookie:https://example.com':{value:'login=public'}});
  const restored=speechSourceSession(source,task.session.state!,new AbortController().signal);expect(restored.cookie('get',source.bookSourceUrl+'/private/next')).toContain('next=private');
  const relogin=speechSourceSession(source,{...task.session.state,'cookie:https://example.com':{value:'login=new'}},new AbortController().signal);expect(relogin.cookie('get',source.bookSourceUrl+'/private/next')).toBe('login=new');
});
it('does not accept cookie responses after cancellation or unsuccessful HTTP',async()=>{
  const controller=new AbortController(),task=speechSourceSession(source,{},controller.signal);
  vi.mocked(fetchText).mockImplementationOnce(async()=>{controller.abort();return {url:source.bookSourceUrl,body:'Late',status:200,setCookies:['bad=late; Path=/']};});
  await expect(task.request({url:source.bookSourceUrl,sourceKey:source.bookSourceUrl})).rejects.toMatchObject({name:'AbortError'});expect(task.session.state).toEqual({});
  vi.mocked(fetchText).mockResolvedValueOnce({url:source.bookSourceUrl,body:'Fail',status:503,setCookies:['bad=failed; Path=/']});
  const fresh=speechSourceSession(source,{},new AbortController().signal);await expect(fresh.request({url:source.bookSourceUrl,sourceKey:source.bookSourceUrl})).rejects.toThrow('503');expect(fresh.session.state).toEqual({});
});
it('rejects browser cookie use explicitly before a request',async()=>{platform.installed=false;const task=speechSourceSession(source,{'cookie:https://example.com':{value:'login=public'}},new AbortController().signal);await expect(task.request({url:source.bookSourceUrl,sourceKey:source.bookSourceUrl})).rejects.toThrow('安装版');expect(fetchText).not.toHaveBeenCalled();});
