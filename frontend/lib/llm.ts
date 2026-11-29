// LLM 调用唯一入口 —— 对应 technical_design.md §6
// 失败分类 → 有界重试 + 总预算 → 降级链（智谱 → Ollama）→ 由引擎做规则兜底

import OpenAI from 'openai';

export type ChatMsg = { role: 'system' | 'user' | 'assistant'; content: string };

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;
const BUDGET_MS = 90_000; // 任务级总预算
const ATTEMPT_TIMEOUT_MS = 30_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const zhipuConfigured = () => !!process.env.ZHIPU_API_KEY;
const ollamaConfigured = () => !!process.env.OLLAMA_URL;

type Provider = { key: 'zhipu' | 'ollama'; baseURL: string; apiKey: string; model: string };

function providers(): Provider[] {
  const list: Provider[] = [];
  if (zhipuConfigured()) {
    list.push({
      key: 'zhipu',
      baseURL: process.env.ZHIPU_BASE_URL ?? 'https://open.bigmodel.cn/api/paas/v4/',
      apiKey: process.env.ZHIPU_API_KEY!,
      model: process.env.ZHIPU_MODEL_NAME ?? 'glm-4-flash',
    });
  } else {
    console.warn('[llm] ZHIPU_API_KEY 未配置，跳过主通道');
  }
  if (ollamaConfigured()) {
    list.push({
      key: 'ollama',
      baseURL: process.env.OLLAMA_URL!,
      apiKey: 'ollama',
      model: process.env.OLLAMA_MODEL_NAME ?? 'qwen:1.8b',
    });
  }
  return list;
}

function isRetryable(e: unknown): boolean {
  const err = e as { status?: number; parseFailure?: boolean; name?: string; retryable?: boolean };
  if (err.parseFailure || err.retryable) return true;
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return true;
  if (typeof err.status === 'number') return RETRYABLE_STATUS.has(err.status);
  return true; // 网络异常默认可重试
}

async function callOnce(p: Provider, messages: ChatMsg[]): Promise<string> {
  const client = new OpenAI({ baseURL: p.baseURL, apiKey: p.apiKey });
  const res = await client.chat.completions.create(
    { model: p.model, messages, temperature: 0.3 },
    { signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS) },
  );
  const content = res.choices[0]?.message?.content?.trim();
  if (!content) {
    throw Object.assign(new Error('empty response'), { retryable: true });
  }
  return content;
}

// 从模型输出中提取 JSON（容忍 markdown 代码块、前后缀文字）
export function extractJSON(raw: string): unknown {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.search(/[{[]/);
    if (start === -1) throw Object.assign(new Error('no json found'), { parseFailure: true });
    const open = trimmed[start];
    const close = open === '{' ? '}' : ']';
    const end = trimmed.lastIndexOf(close);
    if (end <= start) throw Object.assign(new Error('no json found'), { parseFailure: true });
    return JSON.parse(trimmed.slice(start, end + 1));
  }
}

// 单通道有界重试：指数退避 + 抖动 + 总预算；parse 抛错（JSON 解析失败）占用一次重试额度
async function boundedAttempt<T>(
  p: Provider,
  messages: ChatMsg[],
  parse: (raw: string) => T,
): Promise<T> {
  const deadline = Date.now() + BUDGET_MS;
  for (let attempt = 1; ; attempt++) {
    try {
      const raw = await callOnce(p, messages);
      return parse(raw);
    } catch (e) {
      if (!isRetryable(e)) throw e;
      const wait = Math.min(1000 * 2 ** attempt, 15_000) * (0.5 + Math.random());
      console.warn(`[llm] ${p.key} attempt ${attempt} failed: ${(e as Error).message}`);
      if (attempt >= MAX_ATTEMPTS || Date.now() + wait >= deadline) throw e;
      await sleep(wait);
    }
  }
}

// 降级链：主通道预算耗尽 → 备选只试一次 → 全部失败抛 LLM_UNAVAILABLE（引擎接手规则兜底）
export async function llmJSON<T>(
  messages: ChatMsg[],
  validate: (v: unknown) => T,
): Promise<T> {
  const parse = (raw: string): T => {
    try {
      return validate(extractJSON(raw));
    } catch (e) {
      throw Object.assign(new Error('json parse failed'), { parseFailure: true, cause: e });
    }
  };
  const ps = providers();
  if (ps.length === 0) throw new Error('LLM_UNAVAILABLE');
  for (let i = 0; i < ps.length; i++) {
    try {
      if (i === 0) return await boundedAttempt(ps[i], messages, parse);
      // 备选通道只尝试一次
      const raw = await callOnce(ps[i], messages);
      return parse(raw);
    } catch (e) {
      console.warn(`[llm] provider ${ps[i].key} exhausted: ${(e as Error).message}`);
    }
  }
  throw new Error('LLM_UNAVAILABLE');
}

// 纯文本调用（闲聊回复用），同样的重试与降级
export async function llmText(messages: ChatMsg[]): Promise<string> {
  const identity = (raw: string) => raw;
  const ps = providers();
  if (ps.length === 0) throw new Error('LLM_UNAVAILABLE');
  for (let i = 0; i < ps.length; i++) {
    try {
      if (i === 0) return await boundedAttempt(ps[i], messages, identity);
      return await callOnce(ps[i], messages);
    } catch (e) {
      console.warn(`[llm] provider ${ps[i].key} exhausted: ${(e as Error).message}`);
    }
  }
  throw new Error('LLM_UNAVAILABLE');
}
