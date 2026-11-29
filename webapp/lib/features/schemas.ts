// 功能输出 JSON 校验（手写，不引入 zod）—— 对应 technical_design.md §3 schemas.ts
// 宽松校验：必填主字段缺失才判失败，数组字段缺省补 []。

import type { PolishResult, ConsistencyResult, DeaiResult } from '../types';

function asRecord(v: unknown): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    throw new Error('invalid shape');
  }
  return v as Record<string, unknown>;
}

// 小模型可能照抄提示词模板，输出占位符 —— 视为解析失败，占用重试额度
const PLACEHOLDERS = new Set([
  '修订后的完整文本',
  '重写后的完整文本',
  '原文片段',
  '修改后',
  '修改原因',
  '问题原文',
  '依据 + 冲突说明 + 修改建议',
  'AI高频词',
  '实体名',
]);

function assertNotPlaceholder(value: unknown, field: string): void {
  if (typeof value !== 'string') return;
  const t = value.trim();
  if (
    PLACEHOLDERS.has(t) ||
    /^<.+>$/.test(t) || // 整串都是 <...> 模板占位
    /<待处理文本|<从正文|<依据|<修改后|<重写后|<正文中|<AI高频词|<把待处理|<原文/.test(t)
  ) {
    throw Object.assign(new Error(`placeholder output in ${field}`), { parseFailure: true });
  }
}

function strArr(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

export function validatePolish(v: unknown): PolishResult {
  const r = asRecord(v);
  if (r.failed === true) throw new Error('model reported failure');
  if (typeof r.revised !== 'string' || !r.revised.trim()) throw new Error('missing revised');
  assertNotPlaceholder(r.revised, 'revised');
  const changes = Array.isArray(r.changes) ? r.changes : [];
  return {
    revised: r.revised,
    changes: changes.map((c) => {
      const o = (typeof c === 'object' && c !== null ? c : {}) as Record<string, unknown>;
      return {
        type: typeof o.type === 'string' ? o.type : '修改',
        original: typeof o.original === 'string' ? o.original : '',
        fixed: typeof o.fixed === 'string' ? o.fixed : '',
        reason: typeof o.reason === 'string' ? o.reason : '',
      };
    }),
  };
}

export function validateConsistency(v: unknown): ConsistencyResult {
  const r = asRecord(v);
  const issues = Array.isArray(r.issues) ? r.issues : [];
  return {
    issues: issues.map((i) => {
      const o = (typeof i === 'object' && i !== null ? i : {}) as Record<string, unknown>;
      assertNotPlaceholder(o.quote, 'issues[].quote');
      assertNotPlaceholder(o.reason, 'issues[].reason');
      return {
        quote: typeof o.quote === 'string' ? o.quote : '',
        reason: typeof o.reason === 'string' ? o.reason : '',
      };
    }),
    checkedEntities: strArr(r.checkedEntities),
  };
}

export function validateDeai(v: unknown): DeaiResult {
  const r = asRecord(v);
  if (typeof r.rewritten !== 'string' || !r.rewritten.trim()) throw new Error('missing rewritten');
  assertNotPlaceholder(r.rewritten, 'rewritten');
  const aiFeatures = Array.isArray(r.aiFeatures) ? r.aiFeatures : [];
  const changes = Array.isArray(r.changes) ? r.changes : [];
  return {
    aiFeatures: aiFeatures.map((f, i) => {
      const o = (typeof f === 'object' && f !== null ? f : {}) as Record<string, unknown>;
      return {
        phrase: typeof o.phrase === 'string' ? o.phrase : '',
        index: typeof o.index === 'number' ? o.index : i,
      };
    }),
    rewritten: r.rewritten,
    changes: changes.map((c) => {
      const o = (typeof c === 'object' && c !== null ? c : {}) as Record<string, unknown>;
      return {
        original: typeof o.original === 'string' ? o.original : '',
        rewritten: typeof o.rewritten === 'string' ? o.rewritten : '',
        reason: typeof o.reason === 'string' ? o.reason : '',
      };
    }),
  };
}
