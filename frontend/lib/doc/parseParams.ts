// 从对话文本里解析文档处理参数（用户说"用楷体四号字1.5倍行距居中排版"）
// 解析不到的走默认值，保证对话中不填参数也能直接执行。

import type { FormatOptions, TargetFormat } from "./ops";

const FONT_NAMES = [
  "微软雅黑",
  "思源黑体",
  "宋体",
  "黑体",
  "楷体",
  "仿宋",
  "隶书",
  "幼圆",
  "Times New Roman",
  "Arial",
  "Calibri",
];

// 中文字号 → 磅值
const CN_SIZES: Record<string, number> = {
  初号: 42,
  小初: 36,
  一号: 26,
  小一: 24,
  二号: 22,
  小二: 18,
  三号: 16,
  小三: 15,
  四号: 14,
  小四: 12,
  五号: 10.5,
  小五: 9,
  六号: 7.5,
};

export const DEFAULT_FORMAT_OPTIONS: FormatOptions = {
  fontName: "宋体",
  fontSize: 12,
  lineSpacing: 1.5,
  alignment: "left",
};

export function parseFormatOptions(text: string): FormatOptions {
  const opts: FormatOptions = { ...DEFAULT_FORMAT_OPTIONS };

  for (const f of FONT_NAMES) {
    if (text.includes(f)) {
      opts.fontName = f;
      break;
    }
  }

  // 中文字号：优先匹配"小四/小五"这类小号写法，再匹配"四号"
  let sizeMatched = false;
  const small = text.match(/小[初一二三四五六]/);
  if (small && CN_SIZES[small[0]] !== undefined) {
    opts.fontSize = CN_SIZES[small[0]];
    sizeMatched = true;
  } else {
    for (const [cn, pt] of Object.entries(CN_SIZES)) {
      if (cn.startsWith("小")) continue;
      if (text.includes(cn)) {
        opts.fontSize = pt;
        sizeMatched = true;
        break;
      }
    }
  }
  // 数字字号：14号 / 字号14 / 14磅
  if (!sizeMatched) {
    const m = text.match(/(\d+(?:\.\d+)?)\s*(?:号|磅|pt)/i);
    if (m) {
      const v = Number(m[1]);
      if (v >= 6 && v <= 72) opts.fontSize = v;
    }
  }

  // 行距：1.5倍 / 两倍
  const ls = text.match(/(\d(?:\.\d+)?)\s*倍/);
  if (ls) {
    const v = Number(ls[1]);
    if (v >= 1 && v <= 3) opts.lineSpacing = v;
  } else if (/双倍行距|两倍行距/.test(text)) {
    opts.lineSpacing = 2;
  } else if (/单倍行距/.test(text)) {
    opts.lineSpacing = 1;
  }

  if (/居中/.test(text)) opts.alignment = "center";
  else if (/右对齐/.test(text)) opts.alignment = "right";
  else if (/两端对齐/.test(text)) opts.alignment = "justify";
  else if (/左对齐/.test(text)) opts.alignment = "left";

  return opts;
}

export function describeFormatOptions(o: FormatOptions): string {
  const alignMap: Record<FormatOptions["alignment"], string> = {
    left: "左对齐",
    center: "居中",
    right: "右对齐",
    justify: "两端对齐",
  };
  return `${o.fontName} ${o.fontSize}磅 ${o.lineSpacing}倍行距 ${alignMap[o.alignment]}`;
}

// 目标格式：先看"转成 X"这类明确表达，再退回关键词，最后按源文件反向推导
export function parseTargetFormat(text: string, sourceExt: string): TargetFormat {
  const toWord =
    /(转|改|变|换)\s*(成|为|到)?\s*(word|docx)/i.test(text) || /(word|docx)\s*(格式|文件|版)/i.test(text);
  const toPdf =
    /(转|改|变|换)\s*(成|为|到)?\s*pdf/i.test(text) || /pdf\s*(格式|文件|版)/i.test(text);

  if (toWord && !toPdf) return "docx";
  if (toPdf && !toWord) return "pdf";

  const hasPdf = /pdf/i.test(text);
  const hasWord = /word|docx/i.test(text);
  if (hasWord && !hasPdf) return "docx";
  if (hasPdf && !hasWord) return "pdf";

  return sourceExt === ".pdf" ? "docx" : "pdf";
}
