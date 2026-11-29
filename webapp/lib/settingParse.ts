// 设定文件解析（纯字符串处理，前端展示条目列表供作者确认后保存）
// 对应 technical_design.md §9：按空行切分（≤800 字/条），首行做标题

import type { SettingEntry } from './types';

export function splitSettingEntries(text: string): { title: string; content: string }[] {
  return text
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean)
    .slice(0, 50)
    .map((b) => {
      const firstLine = (b.split('\n')[0] ?? '')
        .replace(/^[#\s\-*·]+/, '')
        .slice(0, 20);
      return {
        title: firstLine || '未命名条目',
        content: b.length > 800 ? b.slice(0, 800) : b,
      };
    });
}

// 从条目内容猜测类别
export function guessKind(text: string): SettingEntry['kind'] {
  if (/人物|主角|角色|性格|身高|年龄/.test(text)) return 'character';
  if (/世界观|门派|势力|朝廷|大陆|江湖|背景/.test(text)) return 'world';
  if (/剑|刀|兵器|宝物|法器|物品|丹药/.test(text)) return 'item';
  return 'other';
}
