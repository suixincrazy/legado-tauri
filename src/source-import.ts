import type {Source} from './model';
import {convertLegacySource,isLegacySource} from './legacy-backup';

export function parseSources(text: string): Source[] {
  let value = JSON.parse(text);
  if (!Array.isArray(value)) value = [value];
  return value.map((item: Source) => {
    if(item&&isLegacySource(item))item=convertLegacySource(item);
    if (!item || typeof item.bookSourceName !== 'string' || !item.bookSourceName.trim() || typeof item.bookSourceUrl !== 'string') throw new Error('书源缺少名称或地址');
    if (!item.bookSourceUrl.trim()) throw new Error(`书源标识为空：${item.bookSourceName}`);
    for (const key of ['ruleSearch', 'ruleExplore', 'ruleBookInfo', 'ruleToc', 'ruleContent'] as const) {
      if (typeof item[key] === 'string') item[key] = JSON.parse(item[key] as unknown as string);
    }
    return { ...item, enabled: item.enabled !== false };
  });
}
export function mergeSourceImport(existing: Source[], incoming: Source[], overwrite: boolean, preserveState = true): Source[] {
  const current = new Map(existing.map(s => [s.bookSourceUrl, s]));
  const changes = new Map<string, Source>();
  for (const source of incoming) {
    const old = current.get(source.bookSourceUrl);
    if (old && !overwrite) continue;
    changes.set(source.bookSourceUrl, old && preserveState ? { ...source, enabled: old.enabled, enabledExplore: old.enabledExplore, customOrder: old.customOrder, bookSourceGroup: old.bookSourceGroup } : source);
  }
  return [...changes.values()];
}
