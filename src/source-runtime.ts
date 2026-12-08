import 'core-js/actual/object/has-own';
import { newQuickJSAsyncWASMModuleFromVariant, type QuickJSAsyncContext, type QuickJSHandle } from 'quickjs-emscripten-core';
import CryptoJS from 'crypto-js';
import { Converter } from 'opencc-js';
import bootstrap from './source-vm.js?raw';
import { select, extract, asDocument, jsoupSelect } from './source-rules';
import { fetchText, type TextRequest } from './network';
import { createId, type Source, type Book, type Chapter } from './model';
import { htmlText } from './import';
import { invoke, isTauri } from '@tauri-apps/api/core';
import * as storage from './storage';
import { encodeBytes, formEncode } from './source-encoding';
import { clearBrowserCookies, openSourceBrowser } from './source-browser';
import { cookieStorageKey } from './source-cookie';
import { JSONPath } from 'jsonpath-plus';
import { checkSourceCancelled, traceValue, type RuntimeTrace } from './source-trace';

export type RuntimeContext = { key?: string; page?: number; baseUrl?: string; book?: Partial<Book>; chapter?: Chapter; timeoutMs?: number; loginData?: Record<string, string>; isLongClick?: boolean; trace?: RuntimeTrace; ephemeral?: RuntimeSession; allowBrowser?:boolean; rssCookie?:(operation:string,url:string,value?:string)=>string };
type State = Record<string, { value: unknown; expires?: number }>;
export type RuntimeSession={state?:State;rssKey?:string};
const toSimple = Converter({ from: 'tw', to: 'cn' }), toTraditional = Converter({ from: 'cn', to: 'tw' });
const encoder = new TextEncoder();
function bytes(value: unknown): Uint8Array { return Array.isArray(value) ? new Uint8Array(value) : encoder.encode(String(value ?? '')); }
function wordArray(value: unknown) { const data = bytes(value), words: number[] = []; for (let i = 0; i < data.length; i++) words[i >>> 2] = (words[i >>> 2] || 0) | data[i] << (24 - i % 4 * 8); return CryptoJS.lib.WordArray.create(words, data.length); }
function fromWords(value: CryptoJS.lib.WordArray) { return Array.from({ length: value.sigBytes }, (_, i) => value.words[i >>> 2] >>> (24 - (i % 4) * 8) & 255); }

export class SourceRuntime {
  private nodes = new Map<number, Node>();
  private nodeIds = new WeakMap<Node, number>();
  private state: State = {};
  private dirty = new Set<string>();
  private vm!: QuickJSAsyncContext;
  private deadline = 0;
  private disposed = false;
  private sessionId = createId();
  private nativeJava = isTauri() && /Android/i.test(navigator.userAgent);
  readonly logs: string[] = [];
  readonly loginEvents: { type: string; data: unknown }[] = [];
  constructor(readonly source: Source, readonly context: RuntimeContext = {}, private rawRequest = fetchText) {}
  private request = async (request: TextRequest,credentials=true) => {
    checkSourceCancelled(this.context.trace?.signal);
    const response = await this.rawRequest({ ...request, ...(credentials?{sourceKey:this.source.bookSourceUrl}:{}), cookieJar: credentials&&request.cookieJar!==false&&this.source.enabledCookieJar !== false },this.context.trace?.signal);
    checkSourceCancelled(this.context.trace?.signal);
    const trace = this.context.trace;
    trace?.onEvent?.({ phase: trace.phase, time: Date.now(), type: 'response', origin: 'request', url: response.url, body: response.body, status: response.status });
    return response;
  };
  async initialize(prepare?:()=>Promise<void>) {
    checkSourceCancelled(this.context.trace?.signal);
    this.state = this.context.ephemeral?.state??await storage.sourceState(this.source.bookSourceUrl);
    checkSourceCancelled(this.context.trace?.signal);
    if(this.context.ephemeral)this.context.ephemeral.state=this.state;
    for (const key of Object.keys(this.state).filter(k => k.startsWith('cookie:')&&k!=='cookie:rss'&&!k.startsWith('cookie:speech'))) {
      try { const canonical = `cookie:${cookieStorageKey(key.slice(7))}`; if (!this.state[canonical]) { this.state[canonical] = this.state[key]; this.dirty.add(canonical); } } catch { /* Keep legacy invalid keys isolated. */ }
    }
    const { default: variant } = await import('./source-runtime-variant');
    const module = await newQuickJSAsyncWASMModuleFromVariant(variant);
    this.vm = module.newContext();
    this.vm.runtime.setMemoryLimit(48 * 1024 * 1024);
    this.vm.runtime.setMaxStackSize(512 * 1024);
    this.vm.runtime.setInterruptHandler(() => !!this.context.trace?.signal?.aborted || Date.now() > Math.min(this.deadline,this.context.trace?.deadline??Infinity));
    this.deadline = Date.now() + 5000;
    this.set('__source', this.source); this.set('__book', this.context.book || {}); this.set('__chapter', this.context.chapter || {});
    this.set('__hasBook', !!this.context.book); this.set('__hasChapter', !!this.context.chapter);
    this.set('__loginData', this.context.loginData || {}); this.set('isLongClick', !!this.context.isLongClick);
    this.set('__nativeJava', this.nativeJava);
    this.set('__baseUrl', this.context.baseUrl || this.source.bookSourceUrl); this.set('__key', this.context.key || ''); this.set('__page', this.context.page || 1);
    const host = this.vm.newFunction('__host', (kind, args) => {
      try { return this.vm.newString(JSON.stringify(this.encode(this.host(this.vm.getString(kind), this.decode(JSON.parse(this.vm.getString(args)))))) ?? 'null'); }
      catch (error) { return { error: this.vm.newError(String(error)) }; }
    });
    this.vm.setProp(this.vm.global, '__host', host); host.dispose();
    const network = this.vm.newAsyncifiedFunction('__request', async handle => {
      const request = JSON.parse(this.vm.getString(handle)); const pausedAt = Date.now();
      try { return this.vm.newString(JSON.stringify(await this.request(request))); }
      catch (error) { return this.vm.newString(JSON.stringify({ error: String(error) })); }
      finally { this.deadline += Date.now() - pausedAt; }
    });
    this.vm.setProp(this.vm.global, '__request', network); network.dispose();
    const browser = this.vm.newAsyncifiedFunction('__browser', async handle => {
      const pausedAt = Date.now();
      try {
        checkSourceCancelled(this.context.trace?.signal);if(this.context.ephemeral&&!this.context.allowBrowser)throw new Error(this.context.trace?.session?'快速校验不打开登录或网页窗口；需要时请关闭快速校验后重试':'调试中不打开登录或网页窗口；请使用订阅登录');
        const request=JSON.parse(this.vm.getString(handle)),cookie=this.context.rssCookie?.('get',request.url);
        if(cookie&&!Object.keys(request.headers||{}).some(name=>name.toLowerCase()==='cookie'))request.headers={...request.headers,Cookie:cookie};
        const value=await openSourceBrowser(request);checkSourceCancelled(this.context.trace?.signal);return this.vm.newString(JSON.stringify({value}));
      }
      catch (error) { return this.vm.newString(JSON.stringify({ error: String(error) })); }
      finally { this.deadline += Date.now() - pausedAt; }
    });
    this.vm.setProp(this.vm.global, '__browser', browser); browser.dispose();
    const clearCookies = this.vm.newAsyncifiedFunction('__clearCookies', async handle => {
      const pausedAt = Date.now();
      try { if(this.context.ephemeral)throw new Error(this.context.trace?.session?'快速校验不清除浏览器 Cookie':'调试中不清除浏览器 Cookie');await clearBrowserCookies([this.vm.getString(handle)], this.source.bookSourceUrl); return this.vm.newString('{}'); }
      catch (error) { return this.vm.newString(JSON.stringify({ error: String(error) })); }
      finally { this.deadline += Date.now() - pausedAt; }
    });
    this.vm.setProp(this.vm.global, '__clearCookies', clearCookies); clearCookies.dispose();
    const jvm = this.vm.newAsyncifiedFunction('__jvm', async handle => {
      const pausedAt = Date.now();
      try {
        const payload = { ...JSON.parse(this.vm.getString(handle)), session: this.sessionId };
        const response = await invoke<{ json: string }>('java_bridge', { payload: JSON.stringify(payload) });
        return this.vm.newString(response.json);
      } catch (error) { return this.vm.newString(JSON.stringify({ error: String(error) })); }
      finally { this.deadline += Date.now() - pausedAt; }
    });
    this.vm.setProp(this.vm.global, '__jvm', jvm); jvm.dispose();
    await this.evaluate(bootstrap);
    if(this.context.rssCookie)await this.evaluate("cookie.getCookie=function(url,name){var all=callHost('rssCookie','get',url);return name?this.cookieToMap(all)[name]||'':all;};cookie.setCookie=(url,value)=>callHost('rssCookie','set',url,String(value||''));cookie.removeCookie=url=>callHost('rssCookie','set',url,'');");
    await prepare?.();
    const library = this.source.jsLib;
    if (library) {
      if (library.trim().startsWith('{')) {
        const entries = Object.values(JSON.parse(library));
        for (const value of entries) if (typeof value === 'string') await this.evaluate(/^https?:\/\//.test(value) ? (await this.request({ url: value })).body : value);
      } else await this.evaluate(library);
    }
    if (this.source.mainJs) await this.evaluate(this.source.mainJs);
    return this;
  }
  async call(name: string, args: unknown[], optional = false): Promise<any> {
    this.set('__functionName', name); this.set('__functionArgs', args);
    const result = await this.evaluate(`(function () {
      var fn = globalThis[__functionName];
      if (typeof fn !== 'function') { if (${optional}) return null; throw new Error('JS源缺少函数 ' + __functionName); }
      if (__functionName === 'getBookInfo' || __functionName === 'getChapters') __functionArgs[0] = book;
      if (__functionName === 'getContent') { __functionArgs[0] = Object.assign(chapter, __functionArgs[0]); __functionArgs[1] = book; }
      var output = fn.apply(globalThis, __functionArgs);
      if (output && typeof output.then === 'function') throw new Error('JS源函数需要同步返回结果');
      return output;
    })()`);
    const value = name !== 'getContent' && typeof result === 'string' && /^[\[{]/.test(result.trim()) ? JSON.parse(result) : result;
    const trace = this.context.trace;
    trace?.onEvent?.({ phase: trace.phase, time: Date.now(), type: 'call', name, value: traceValue(value) });
    return value;
  }
  private encode(value: unknown): any {
    if (typeof Node !== 'undefined' && value instanceof Node) {
      let id = this.nodeIds.get(value); if (!id) { id = this.nodes.size + 1; this.nodes.set(id, value); this.nodeIds.set(value, id); }
      return { $node: id };
    }
    if (Array.isArray(value)) return value.map(v => this.encode(v));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, this.encode(v)]));
    return value ?? null;
  }
  private decode(value: any): any {
    if (value?.$node) return this.nodes.get(value.$node);
    if (Array.isArray(value)) return value.map(v => this.decode(v));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, this.decode(v)]));
    return value;
  }
  private handle(value: unknown): QuickJSHandle {
    const json = this.vm.newString(JSON.stringify(this.encode(value)) ?? 'null');
    const parser = this.vm.evalCode('(s) => JSON.parse(s)');
    const fn = this.vm.unwrapResult(parser);
    try { return this.vm.unwrapResult(this.vm.callFunction(fn, this.vm.undefined, json)); } finally { fn.dispose(); json.dispose(); }
  }
  private set(name: string, value: unknown) { const handle = this.handle(value); this.vm.setProp(this.vm.global, name, handle); handle.dispose(); }
  async evaluate(code: string): Promise<any> {
    checkSourceCancelled(this.context.trace?.signal);
    this.deadline = Date.now() + (this.context.timeoutMs ?? 5000);
    const result = await this.vm.evalCodeAsync(code, 'book-source.js');
    if (this.context.trace?.signal?.aborted) { if (result.error) result.error.dispose(); else result.value.dispose(); checkSourceCancelled(this.context.trace.signal); }
    if (result.error) { const error = this.vm.dump(result.error); result.error.dispose(); throw new Error(`书源脚本：${error?.message || JSON.stringify(error) || String(error)}`); }
    try { return this.decode(this.vm.dump(result.value)); } finally { result.value.dispose(); }
  }
  async rule(input: unknown, rule: string | undefined, list: boolean | 'raw' = false): Promise<any> {
    this.set('__input', input); this.set('__ruleText', rule || '');
    const value = await this.evaluate(`__runRule(revive(__input), __ruleText, ${JSON.stringify(list)})`);
    const trace = this.context.trace;
    if (rule) trace?.onEvent?.({ phase: trace.phase, time: Date.now(), type: 'rule', rule, value: traceValue(value) });
    return value;
  }
  async setBook(value: Partial<Book>) {
    this.context.book = value; this.set('__book', value); this.set('__hasBook', true);
    await this.evaluate('book = wrapEntity(__book, "book"); book.bookUrl = book.url || ""');
  }
  async setChapter(value?: Chapter) {
    this.context.chapter = value; this.set('__chapter', value || {}); this.set('__hasChapter', !!value);
    await this.evaluate('chapter = wrapEntity(__chapter, "chapter"); title = chapter.title || ""');
  }
  async makeRequest(template: string, base?: string, resolved=false): Promise<TextRequest> {
    if (base) this.set('baseUrl', base);
    this.set('__templateText', template); return this.evaluate(`__makeRequest(__templateText,undefined,${resolved})`);
  }
  async loadLibraryScript(url:string,maxLength:number):Promise<string> {
    const response=await this.request({url,cookieJar:false},false);
    if(response.status!==undefined&&(response.status<200||response.status>=300))throw new Error(`脚本库获取失败（HTTP ${response.status}）`);
    if(response.body.length>maxLength)throw new Error('脚本库下载内容超过 1 Mi 字符上限');
    return response.body;
  }
  async fetch(template: string, base?: string): ReturnType<typeof fetchText> {
    return this.checkResponse(await this.request(await this.makeRequest(template, base)));
  }
  async checkResponse(input:Awaited<ReturnType<typeof fetchText>>):ReturnType<typeof fetchText> {
    let response=input;
    await this.setPage(response.url, response.body);
    if (this.source.loginCheckJs?.trim()) {
      this.set('__response', response); this.set('__checkCode', this.source.loginCheckJs.replace(/^@js:|^<js>|<\/js>$/g, ''));
      response = await this.evaluate('result = responseObject(__response); var checked = (0, eval)(__checkCode); (checked && typeof checked.body === "function" ? checked : result).toJSON()');
    }
    const trace = this.context.trace;
    trace?.onEvent?.({ phase: trace.phase, time: Date.now(), type: 'response', origin: 'page', url: response.url, body: response.body, status: response.status });
    return response;
  }
  async setPage(url: string, body: string) { this.set('baseUrl', url); this.set('src', body); this.set('result', body); }
  async close() {
    if (this.disposed) return; this.disposed = true;
    try {
      if (this.vm) { const runtime=this.vm.runtime; this.vm.dispose(); if(runtime.alive)runtime.dispose(); }
      if (this.nativeJava) await invoke('java_bridge', { payload: JSON.stringify({ session: this.sessionId, operation: 'release' }) });
    } finally { if(!this.context.ephemeral)await storage.saveSourceState(this.source.bookSourceUrl, Object.fromEntries([...this.dirty].map(k => [k, this.state[k]]))); }
  }
  private host(kind: string, args: any[]): any {
    const [a, b, c, d, e, f] = args;
    if(kind==='rssCookie')return this.context.rssCookie?.(a,b,c)??'';
    if (kind === 'loginUi') { this.loginEvents.push({ type: a, data: b }); return null; }
    if (kind === 'cookieKey') return cookieStorageKey(String(a));
    if (kind === 'select') return select(a, b);
    if (kind === 'extract') return extract(a, b);
    if (kind === 'parse') return asDocument(a);
    if (kind === 'element') return document.createElement(String(a));
    if (kind === 'jsonPath') {
      const list = JSONPath({ json: a, path: String(b).replace(/\](?=[A-Za-z_])/g, '].'), wrap: true, eval: false }) as unknown[];
      const indefinite = /\.\.|\*|\?\(|\[[^\]]*(?:,|:)[^\]]*\]/.test(b);
      if (indefinite || c?.includes('ALWAYS_RETURN_LIST')) return list;
      if (list.length) return list[0];
      if (c?.includes('SUPPRESS_EXCEPTIONS') || c?.includes('DEFAULT_PATH_LEAF_TO_NULL')) return null;
      throw new Error(`Path not found: ${b}`);
    }
    if (kind === 'parseElement') {
      if (/^\s*(?:<!doctype|<html)/i.test(a)) return asDocument(a);
      const template = document.createElement('template'); template.innerHTML = String(a);
      return template.content.firstElementChild || asDocument(a);
    }
    if (kind === 'dom') {
      const n = a as Element;
      if (b === 'select') return jsoupSelect(n, c);
      if (b === 'text') { const root = a instanceof Document ? a.documentElement : n; if (c !== undefined && c !== null) { root.textContent = String(c); return n; } return root.textContent?.trim() || ''; }
      if (b === 'ownText') return Array.from(n.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
      if (b === 'html') { if (c !== undefined && c !== null) { n.innerHTML = String(c); return n; } return n.innerHTML ?? (n as unknown as Document).documentElement.innerHTML; }
      if (b === 'outerHtml') return n.outerHTML ?? (n as unknown as Document).documentElement.outerHTML;
      if (b === 'attr') { if (d !== undefined && d !== null) { n.setAttribute(c, String(d)); return n; } return n.getAttribute(c) || ''; }
      if (b === 'children') return Array.from(n.children);
      if (b === 'parent') return n.parentElement;
      if (b === 'nextElementSibling') return n.nextElementSibling;
      if (b === 'previousElementSibling') return n.previousElementSibling;
      if (b === 'remove') { n.remove(); return null; }
      if (b === 'before' || b === 'after') { if (c instanceof Node) { if (b === 'before') n.before(c); else n.after(c); } else n.insertAdjacentHTML(b === 'before' ? 'beforebegin' : 'afterend', String(c)); return n; }
      if (b === 'appendChild') { n.appendChild(c); return n; }
      if (b === 'appendText') { n.appendChild(document.createTextNode(String(c))); return n; }
      if (b === 'replaceWith') { n.replaceWith(c); return n; }
      if (b === 'tagName') return n.tagName?.toLowerCase() || '#document';
      throw new Error(`未支持的 Jsoup 方法：${b}`);
    }
    if (kind === 'state') {
      const entity = a === 'book' ? this.context.book : a === 'chapter' ? this.context.chapter : undefined;
      if (entity) {
        entity.variables ||= {};
        if (b === 'get' && Object.prototype.hasOwnProperty.call(entity.variables, c)) return entity.variables[c];
        if (b !== 'get') entity.variables[c] = b === 'delete' ? '' : d;
        if (!entity.url) return b === 'get' ? '' : d;
      } else if (a === 'book' || a === 'chapter') return '';
      const scope = a === 'book' ? `book:${this.context.book?.url || ''}` : a === 'chapter' ? `chapter:${this.context.chapter?.url || ''}` : a;
      const key = `${scope}:${c}`;
      if (b === 'get') { const entry = this.state[key]; return entry && (!entry.expires || entry.expires > Date.now()) ? entry.value : ''; }
      this.state[key] = { value: b === 'delete' ? '' : d, expires: e ? Date.now() + e * 1000 : undefined }; this.dirty.add(key); return d;
    }
    if (kind === 'url') { const url = /^https?:\/\//i.test(a) ? new URL(a) : new URL(a, b); return { href: url.href, origin: url.origin, protocol: url.protocol, host: url.host, hostname: url.hostname, pathname: url.pathname, search: url.search, hash: url.hash }; }
    if (kind === 'urlEncode') return formEncode(String(a), b);
    if (kind === 'encode') return encodeBytes(String(a), b);
    if (kind === 'decode') return new TextDecoder(b).decode(bytes(a));
    if (kind === 'digest') { const hash = (CryptoJS as unknown as Record<string, (v: CryptoJS.lib.WordArray) => CryptoJS.lib.WordArray>)[a]; if (!hash) throw new Error(`未知摘要算法 ${a}`); return hash(wordArray(b)).toString(); }
    if (kind === 'base64') { if (a === 'encode') return CryptoJS.enc.Base64.stringify(wordArray(b)); const data = fromWords(CryptoJS.enc.Base64.parse(String(b || '').replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/'))); return a === 'bytes' ? data : new TextDecoder(typeof c === 'string' ? c : 'utf-8').decode(new Uint8Array(data)); }
    if (kind === 'hex') { if (a === 'encode') return wordArray(b).toString(CryptoJS.enc.Hex); const data = fromWords(CryptoJS.enc.Hex.parse(b)); return a === 'bytes' ? data : new TextDecoder().decode(new Uint8Array(data)); }
    if (kind === 'crypto') {
      const [algorithm, mode = 'ECB', padding = 'PKCS5Padding'] = String(b).split('/');
      const cipher = { AES: CryptoJS.AES, DES: CryptoJS.DES, DESede: CryptoJS.TripleDES, TripleDES: CryptoJS.TripleDES }[algorithm];
      const modes: Record<string, any> = { CBC: CryptoJS.mode.CBC, ECB: CryptoJS.mode.ECB, CFB: CryptoJS.mode.CFB, OFB: CryptoJS.mode.OFB, CTR: CryptoJS.mode.CTR };
      const paddings: Record<string, any> = { PKCS5Padding: CryptoJS.pad.Pkcs7, PKCS7Padding: CryptoJS.pad.Pkcs7, NoPadding: CryptoJS.pad.NoPadding, ZeroPadding: CryptoJS.pad.ZeroPadding };
      if (!cipher || !modes[mode] || !paddings[padding]) throw new Error(`未支持的加密方式 ${b}`);
      const options = { mode: modes[mode], padding: paddings[padding], iv: d ? wordArray(d) : undefined };
      const data = a === 'encrypt' ? cipher.encrypt(wordArray(e), wordArray(c), options).ciphertext : cipher.decrypt(CryptoJS.lib.CipherParams.create({ ciphertext: typeof e === 'string' ? (/^[0-9a-f]+$/i.test(e) && e.length % 2 === 0 ? CryptoJS.enc.Hex.parse(e) : CryptoJS.enc.Base64.parse(e)) : wordArray(e) }), wordArray(c), options);
      if (data.sigBytes < 0) throw new Error('解密失败：密钥或填充不匹配');
      return f === 'bytes' ? fromWords(data) : data.toString(f === 'base64' ? CryptoJS.enc.Base64 : f === 'hex' ? CryptoJS.enc.Hex : CryptoJS.enc.Utf8);
    }
    if (kind === 'convert') return a === 'cn' ? toSimple(b) : toTraditional(b);
    if (kind === 'htmlText') return htmlText(a);
    if (kind === 'uuid') return createId();
    if (kind === 'number') return String(a).replace(/[零一二三四五六七八九]/g, n => String('零一二三四五六七八九'.indexOf(n)));
    if (kind === 'log') { if (this.logs.length < 100) { const text = String(a).slice(0, 1000); this.logs.push(text); const trace = this.context.trace; trace?.onEvent?.({ phase: trace.phase, time: Date.now(), type: 'log', text }); } return a; }
    if (kind === 'time') { const date = new Date(Number(a) + (c || 0) * 3600000); const utc = c !== undefined; const values: Record<string, string> = { yyyy: String(utc ? date.getUTCFullYear() : date.getFullYear()), MM: String((utc ? date.getUTCMonth() : date.getMonth()) + 1).padStart(2, '0'), dd: String(utc ? date.getUTCDate() : date.getDate()).padStart(2, '0'), HH: String(utc ? date.getUTCHours() : date.getHours()).padStart(2, '0'), mm: String(utc ? date.getUTCMinutes() : date.getMinutes()).padStart(2, '0'), ss: String(utc ? date.getUTCSeconds() : date.getSeconds()).padStart(2, '0') }; return String(b).replace(/yyyy|MM|dd|HH|mm|ss/g, key => values[key]); }
    throw new Error(`未支持的书源调用：${kind}`);
  }
}
