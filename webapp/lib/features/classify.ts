// 意图识别（仅对话路径，纯正则）—— 对应 technical_design.md §5.3

import type { Feature } from '../types';

const RULES: [RegExp, Feature][] = [
  [/清理|错字|口语|标点|转写|润色|修正/i, 'polish'],
  [/设定冲突|矛盾|毒点|检查设定|一致性/i, 'consistency'],
  [/去AI味|太像AI|网文风|AI味/i, 'deai'],
  [/格式|字体|字号|行距|对齐|排版|样式|调格式/i, 'format'],
  // 兼容“转成 pdf / 转 pdf / 转成word”等带空格与“成/为”的写法（实测缺陷修复）
  [/转换|转\s*(?:成|为|到)?\s*(?:pdf|word|docx)|pdf\s*转|docx\s*转|格式转换|互转/i, 'convert'],
];

export function classifyIntent(text: string): Feature | 'clarify' | null {
  for (const [re, feat] of RULES) {
    if (re.test(text)) return feat;
  }
  // 文本足够长但没命中关键词 → 需要追问
  if (text.replace(/\s/g, '').length > 200) return 'clarify';
  return null; // 闲聊
}
