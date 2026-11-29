// 结果文档导出：把各功能结果拼为 Markdown 并触发浏览器下载

import type { Feature, PolishResult, ConsistencyResult, DeaiResult } from './types';

export function resultFileName(feature: Feature): string {
  const map: Record<Feature, string> = {
    polish: '文本修正润色结果.md',
    consistency: '一致性检查报告.md',
    deai: '去AI味润色结果.md',
    format: '格式调整结果.docx',
    convert: '文档转换结果',
  };
  return map[feature] ?? '结果.md';
}

export function buildResultDoc(
  feature: Feature,
  data: PolishResult | ConsistencyResult | DeaiResult,
  inputSummary?: string
): string {
  const lines: string[] = [];
  const header = inputSummary ? `> 输入摘要：${inputSummary}\n` : '';

  if (feature === 'polish') {
    const d = data as PolishResult;
    lines.push('# 文本修正润色结果', '', header, '## 修订稿', '', d.revised, '');
    lines.push('## 修改说明', '');
    for (const c of d.changes ?? []) {
      lines.push(`- [${c.type}] ${c.original} → ${c.fixed || '（删除）'}（${c.reason}）`);
    }
  } else if (feature === 'consistency') {
    const d = data as ConsistencyResult;
    lines.push('# 世界观一致性检查报告', '', header);
    lines.push(`共检测到 ${(d.issues ?? []).length} 条问题：`, '');
    (d.issues ?? []).forEach((iss, i) => {
      lines.push(`${i + 1}. 【原文】${iss.quote}`, '');
      lines.push(`   【原因】${iss.reason}`, '');
    });
    if (d.checkedEntities?.length) {
      lines.push(`涉及实体：${d.checkedEntities.join('、')}`, '');
    }
  } else {
    const d = data as DeaiResult;
    lines.push('# 去 AI 味润色结果', '', header);
    if (d.aiFeatures?.length) {
      lines.push('## 识别到的 AI 特征', '');
      for (const f of d.aiFeatures) lines.push(`- ${f.phrase}`);
      lines.push('');
    }
    lines.push('## 重写稿', '', d.rewritten, '');
    lines.push('## 修改说明', '');
    for (const c of d.changes ?? []) {
      lines.push(`- ${c.original} → ${c.rewritten || '（删除）'}（${c.reason}）`);
    }
  }

  return lines.join('\n');
}

export function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
