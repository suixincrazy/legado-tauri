// Speech address scripts share the segment runtime without changing RSS requests.
function __makeSpeechRequest(template, resolved = false) {
  function bounded(value) {
    if (typeof value !== 'string') throw new Error('HTTP 朗读请求脚本需要返回文本');
    if (!value || value.length > 65536) throw new Error('HTTP 朗读请求为空或超过 64 Ki 字符');
    return value;
  }
  function expand(text) {
    return text.replace(/\{\{([\s\S]*?)\}\}/g, (_, code) => {
      const value = (0, eval)(code);
      return value == null ? '' : String(value);
    });
  }
  const raw = bounded(template.trim()), pattern = /<js>([\s\S]*?)<\/js>|@js:([\s\S]*)/gi;
  let value = raw, end = 0, matched = false, match;
  while (!resolved && (match = pattern.exec(raw))) {
    const before = raw.slice(end, match.index).trim();
    if (before) value = bounded(before.split('@result').join(value));
    result = value;
    value = bounded((0, eval)(match[2] ?? match[1]));
    end = pattern.lastIndex;
    matched = true;
  }
  if (matched) {
    const tail = raw.slice(end).trim();
    // Only original template fragments execute expressions; generated text stays data.
    if (tail) value = tail.split('@result').map(expand).join(value);
  } else if (!resolved) value = expand(raw);
  bounded(value);
  const split = value.search(/,\s*\{/), options = split < 0 ? {} : JSON.parse(value.slice(split + 1));
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new Error('HTTP 朗读请求选项需要 JSON 对象');
  for (const name of Object.keys(options)) if (!['method', 'body', 'header', 'headers', 'charset', 'js', 'retry'].includes(name)) throw new Error('HTTP 朗读暂不支持请求选项：' + name);
  const retry = options.retry === undefined ? 0 : options.retry;
  if (typeof retry !== 'number' || !Number.isSafeInteger(retry) || retry > 3) throw new Error('HTTP 朗读 retry 必须为整数且最多 3 次');
  delete options.retry;
  let address = split < 0 ? value : value.slice(0, split);
  if (Object.prototype.hasOwnProperty.call(options, 'js')) {
    if (typeof options.js !== 'string' || options.js.length > 65536) throw new Error('HTTP 朗读 js 选项需要脚本文本');
    const absolute = new URL(address, baseUrl);
    if (!/^https?:$/.test(absolute.protocol) || absolute.username || absolute.password) throw new Error('HTTP 朗读需要无内嵌账号的 HTTP(S) 地址');
    result = absolute.href;
    baseUrl = absolute.origin;
    address = bounded((0, eval)(options.js));
    delete options.js;
  }
  return Object.assign(__makeRequest(address + ',' + JSON.stringify(options), undefined, true), retry > 0 ? {retry} : {});
}
