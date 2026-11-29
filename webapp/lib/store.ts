// JSON 文件存储（唯一数据访问层）—— 对应 technical_design.md §3/§4
// 单用户，所有结构不含 userId；写入先写临时文件再 rename，防止写到一半损坏。

import { promises as fs } from 'fs';
import path from 'path';
import type { SettingSet, SettingEntry, AudienceTag } from './types';

const DATA_DIR = path.join(process.cwd(), 'data');

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export async function readJSON<T>(name: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(path.join(DATA_DIR, name), 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function writeJSON<T>(name: string, data: T): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const target = path.join(DATA_DIR, name);
  const tmp = target + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8');
  await fs.rename(tmp, target);
}

// 常用集合的便捷读写
export const readMessages = () => readJSON<import('./types').Message[]>('messages.json', []);
export const writeMessages = (v: import('./types').Message[]) => writeJSON('messages.json', v);
export const readFiles = () => readJSON<import('./types').StoredFile[]>('files.json', []);
export const writeFiles = (v: import('./types').StoredFile[]) => writeJSON('files.json', v);
export const readSettings = () => readJSON<SettingSet[]>('settings.json', []);
export const writeSettings = (v: SettingSet[]) => writeJSON('settings.json', v);
export const readTags = () => readJSON<AudienceTag[]>('audience-tags.json', []);
export const writeTags = (v: AudienceTag[]) => writeJSON('audience-tags.json', v);
export const readDrafts = () => readJSON<import('./types').Draft[]>('drafts.json', []);
export const writeDrafts = (v: import('./types').Draft[]) => writeJSON('drafts.json', v);

// 首次运行播种：内置受众标签 + 示例设定集（便于直接体验一致性检查）
let seeded = false;
export async function ensureSeeds(): Promise<void> {
  if (seeded) return;
  seeded = true;

  const tags = await readJSON<AudienceTag[]>('audience-tags.json', null as unknown as AudienceTag[]);
  if (tags === null) {
    await writeJSON('audience-tags.json', [
      { id: newId(), name: '大陆主流', builtin: true },
      { id: newId(), name: '青少年', builtin: true },
    ] satisfies AudienceTag[]);
  }

  const settings = await readJSON<SettingSet[]>('settings.json', null as unknown as SettingSet[]);
  if (settings === null) {
    const entries: SettingEntry[] = [
      {
        id: newId(),
        kind: 'character',
        title: '主角·张三',
        content:
          '主角张三，25岁，身高180cm，右手持一把名为"青云"的青钢长剑，性格刚正不阿，武功路数为全真剑法。',
      },
      {
        id: newId(),
        kind: 'world',
        title: '世界观·武林背景',
        content:
          '故事发生在虚构的"大明武林"，门派林立，正道以少林、武当、全真教为首，邪道有血煞宗、幽冥教。朝廷暗中掌控武林局势。',
      },
      {
        id: newId(),
        kind: 'item',
        title: '神兵·青云剑',
        content: '青云剑，千年寒铁铸造，剑身泛青光，削铁如泥，为全真教镇教之宝，后传至张三手中。',
      },
    ];
    await writeJSON('settings.json', [
      { id: newId(), name: '张三武侠设定集（示例）', entries, createdAt: Date.now() },
    ] satisfies SettingSet[]);
  }
}
