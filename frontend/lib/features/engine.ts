// 功能引擎统一入口 —— 对应 technical_design.md §5
// 对话界面与功能工作台必须调用同一个 runFeature()，禁止另写逻辑。

import { readFiles, readSettings } from '../store';
import { llmJSON } from '../llm';
import { errMsg } from '../errors';
import { buildPolishMessages, buildConsistencyMessages, buildDeaiMessages } from './prompts';
import { validatePolish, validateConsistency, validateDeai } from './schemas';
import { rulePolish, ruleConsistency, ruleDeai } from './fallback';
import type {
  Feature,
  FeatureOutcome,
  FeatureParams,
  PolishResult,
  ConsistencyResult,
  DeaiResult,
  SettingSet,
} from '../types';

export type FeatureInput = {
  feature: Feature;
  text?: string; // ≤3000 字
  fileIds?: string[]; // ≤5 个，拼接解析后的文件文本
  params?: FeatureParams;
};

const MAX_TEXT = 3000;

// 拼接正文 + 解析后的文件文本
export async function resolveText(input: FeatureInput): Promise<string> {
  const parts = [input.text?.trim() ?? ''];
  if (input.fileIds?.length) {
    const files = await readFiles();
    for (const id of input.fileIds) {
      const f = files.find((x) => x.id === id);
      if (f?.text) parts.push(f.text);
    }
  }
  return parts.filter(Boolean).join('\n\n');
}

export async function runFeature(input: FeatureInput): Promise<FeatureOutcome> {
  const text = await resolveText(input);
  const stripped = text.replace(/\s/g, '');

  // 通用前置校验
  if (!stripped || stripped.length < 3) {
    return { ok: false, code: 'EMPTY_INPUT', message: errMsg('EMPTY_INPUT') };
  }
  if (stripped.length > MAX_TEXT) {
    return { ok: false, code: 'TEXT_TOO_LONG', message: errMsg('TEXT_TOO_LONG') };
  }
  // 去掉口头禅后的有效长度（与 demo 口径一致）
  const effectiveLen = stripped.replace(/[嗯啊那个的了是]/g, '').length;

  switch (input.feature) {
    case 'polish':
      return runPolish(text, effectiveLen, input.params ?? {});
    case 'consistency':
      return runConsistency(text, input.params ?? {});
    case 'deai':
      return runDeai(text, effectiveLen, input.params ?? {});
    default:
      return { ok: false, code: 'SERVICE_UNAVAILABLE', message: errMsg('SERVICE_UNAVAILABLE') };
  }
}

// ---------- 文本修正润色 ----------
async function runPolish(
  text: string,
  effectiveLen: number,
  params: FeatureParams,
): Promise<FeatureOutcome> {
  if (effectiveLen < 10) {
    return { ok: false, code: 'POLISH_TEXT_TOO_SHORT', message: errMsg('POLISH_TEXT_TOO_SHORT') };
  }
  const strength = params.strength ?? 'standard';
  try {
    const data = await llmJSON<PolishResult>(
      buildPolishMessages(text, strength),
      validatePolish,
    );
    return { ok: true, data };
  } catch (e) {
    console.warn(`[engine] polish 模型不可用，走规则兜底: ${(e as Error).message}`);
    const fb = rulePolish(text, strength);
    if (!fb) {
      return { ok: false, code: 'POLISH_INCOHERENT', message: errMsg('POLISH_INCOHERENT') };
    }
    return { ok: true, data: fb, degraded: true };
  }
}

// ---------- 世界观一致性检查 ----------

// 过滤“建议补充 / 细节缺失”类误报：理由里没有明确矛盾词时不算冲突（实测 F02 缺陷修复）
function isNoiseIssue(reason: string): boolean {
  const hasConflictWord = /矛盾|冲突|不符|不一致|错误|违规/.test(reason);
  if (hasConflictWord) return false;
  return /一致|未提及|建议(补充|增加|完善|明确)/.test(reason);
}

async function runConsistency(text: string, params: FeatureParams): Promise<FeatureOutcome> {
  const settings = await readSettings();
  let set: SettingSet | null = null;
  if (params.settingSetId) {
    set = settings.find((s) => s.id === params.settingSetId) ?? null;
  }
  if (!set) {
    return { ok: false, code: 'CONSISTENCY_NO_SETTING_LIB', message: errMsg('CONSISTENCY_NO_SETTING_LIB') };
  }

  const audienceTag = params.audienceTag;
  try {
    const data = await llmJSON<ConsistencyResult>(
      buildConsistencyMessages(text, set.entries, audienceTag),
      validateConsistency,
    );
    data.issues = data.issues.filter((i) => !isNoiseIssue(i.reason));
    if (data.issues.length === 0) {
      return { ok: false, code: 'CONSISTENCY_PASSED', message: errMsg('CONSISTENCY_PASSED') };
    }
    return { ok: true, data };
  } catch (e) {
    console.warn(`[engine] consistency 模型不可用，走规则兜底: ${(e as Error).message}`);
    const fb = ruleConsistency(text, set, audienceTag);
    if (fb.issues.length === 0) {
      return { ok: false, code: 'CONSISTENCY_PASSED', message: errMsg('CONSISTENCY_PASSED') };
    }
    return { ok: true, data: fb, degraded: true };
  }
}

// ---------- 去 AI 味润色 ----------
async function runDeai(
  text: string,
  effectiveLen: number,
  params: FeatureParams,
): Promise<FeatureOutcome> {
  if (effectiveLen < 10) {
    return { ok: false, code: 'DEAI_TEXT_TOO_SHORT', message: errMsg('DEAI_TEXT_TOO_SHORT') };
  }
  const style = params.style ?? 'generic';
  try {
    const data = await llmJSON<DeaiResult>(buildDeaiMessages(text, style), validateDeai);
    if (data.aiFeatures.length === 0 && data.rewritten.replace(/\s/g, '') === text.replace(/\s/g, '')) {
      return { ok: false, code: 'DEAI_ALREADY_NATURAL', message: errMsg('DEAI_ALREADY_NATURAL') };
    }
    return { ok: true, data };
  } catch (e) {
    console.warn(`[engine] deai 模型不可用，走规则兜底: ${(e as Error).message}`);
    const fb = ruleDeai(text, style);
    if (fb === 'natural') {
      return { ok: false, code: 'DEAI_ALREADY_NATURAL', message: errMsg('DEAI_ALREADY_NATURAL') };
    }
    return { ok: true, data: fb, degraded: true };
  }
}
