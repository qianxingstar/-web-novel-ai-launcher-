// 前端 API client —— 替代 demo 的 mockApi，全部走真实 Route Handlers
// stateApi（激活设定集偏好）保留在 localStorage，随请求传给服务端

import type {
  Message,
  ResultCardContent,
  StoredFile,
  SettingSet,
  SettingEntry,
  AudienceTag,
  Draft,
  Feature,
  FeatureOutcome,
} from './types';

// ---------- fetch 帮手 ----------
async function jsonRes<T>(res: Response): Promise<T> {
  const data = (await res.json()) as T & { ok?: boolean; message?: string };
  return data;
}

async function postJSON<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return jsonRes<T>(res);
}

async function getJSON<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-store' });
  return jsonRes<T>(res);
}

// ---------- 对话（服务端完整编排：意图识别 + 功能执行） ----------
export type ChatSendBody = {
  text?: string;
  feature?: Feature | 'auto';
  fileIds?: string[];
  settingSetId?: string;
  retry?: boolean;
};
export type ChatSendResult =
  | { ok: true; messages: Message[] }
  | { ok: false; code: string; message: string };

export const chatApi = {
  send: (body: ChatSendBody) => postJSON<ChatSendResult>('/api/chat', body),
};

// ---------- 功能（工作台） ----------
export const featuresApi = {
  run: (feature: Feature, body: { text: string; fileIds?: string[]; params?: Record<string, unknown> }) =>
    postJSON<FeatureOutcome>(`/api/features/${feature}`, body),
};

// ---------- 消息 ----------
export const messagesApi = {
  list: async (): Promise<Message[]> => {
    const r = await getJSON<{ ok: boolean; messages: Message[] }>('/api/messages');
    return r.messages ?? [];
  },
  appendResultCard: async (content: ResultCardContent): Promise<Message> => {
    const r = await postJSON<{ ok: boolean; message: Message }>('/api/messages', {
      role: 'assistant',
      type: 'result_card',
      content,
    });
    return r.message;
  },
};

// ---------- 文件 ----------
export const filesApi = {
  upload: async (file: File, purpose?: 'input' | 'setting'): Promise<StoredFile> => {
    const form = new FormData();
    form.append('file', file);
    if (purpose) form.append('purpose', purpose);
    const res = await fetch('/api/files', { method: 'POST', body: form });
    const r = await jsonRes<{ ok: boolean; file?: StoredFile; message?: string }>(res);
    if (!r.ok || !r.file) throw new Error(r.message ?? '文件上传失败');
    return r.file;
  },
};

// ---------- 设定集 ----------
export const settingsApi = {
  list: async (): Promise<SettingSet[]> => {
    const r = await getJSON<{ ok: boolean; sets: SettingSet[] }>('/api/setting-sets');
    return r.sets ?? [];
  },
  create: async (name: string, entries: Omit<SettingEntry, 'id'>[]): Promise<SettingSet> => {
    const r = await postJSON<{ ok: boolean; set: SettingSet }>('/api/setting-sets', { name, entries });
    return r.set;
  },
};

// ---------- 受众标签 ----------
export const audienceTagsApi = {
  list: async (): Promise<AudienceTag[]> => {
    const r = await getJSON<{ ok: boolean; tags: AudienceTag[] }>('/api/audience-tags');
    return r.tags ?? [];
  },
  add: async (name: string): Promise<void> => {
    const r = await postJSON<{ ok: boolean; message?: string }>('/api/audience-tags', { name });
    if (!r.ok) throw new Error(r.message ?? '添加失败');
  },
  remove: async (id: string): Promise<void> => {
    await fetch(`/api/audience-tags?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};

// ---------- 草稿（卡片跳工作台） ----------
export const draftsApi = {
  create: async (d: Omit<Draft, 'id' | 'createdAt'>): Promise<Draft> => {
    const r = await postJSON<{ ok: boolean; draft: Draft }>('/api/drafts', d);
    return r.draft;
  },
  get: async (id: string): Promise<Draft | null> => {
    const r = await getJSON<{ ok: boolean; draft: Draft | null }>(
      `/api/drafts?id=${encodeURIComponent(id)}`,
    );
    return r.draft;
  },
  remove: async (id: string): Promise<void> => {
    await fetch(`/api/drafts?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
};

// ---------- 文档处理（格式调整 / 文档转换） ----------
export type FormatParams = {
  fontName: string;
  fontSize: number;
  lineSpacing: number;
  alignment: 'left' | 'center' | 'right' | 'justify';
};

async function uploadAndDownload(
  url: string,
  file: File,
  extra: Record<string, string>,
): Promise<void> {
  const form = new FormData();
  form.append('file', file);
  for (const [k, v] of Object.entries(extra)) form.append(k, v);
  const res = await fetch(url, { method: 'POST', body: form });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { message?: string };
    throw new Error(data.message ?? '处理失败');
  }
  // 解析下载文件名
  const cd = res.headers.get('Content-Disposition') ?? '';
  const m = cd.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)/i);
  let filename = m ? decodeURIComponent(m[1]) : file.name;
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const docApi = {
  format: (file: File, params: FormatParams) =>
    uploadAndDownload('/api/doc/format', file, {
      font_name: params.fontName,
      font_size: String(params.fontSize),
      line_spacing: String(params.lineSpacing),
      alignment: params.alignment,
    }),
  convert: (file: File, targetFormat: 'pdf' | 'docx') =>
    uploadAndDownload('/api/doc/convert', file, { target_format: targetFormat }),
};

// ---------- 本地偏好（激活设定集，随 chat 请求传给服务端） ----------
const LS_KEY = 'activeSettingSetId';
function readLS<T>(fallback: T): T {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
export const stateApi = {
  getActiveSettingSetId: (): string | null => readLS<string | null>(null),
  setActiveSettingSetId: (id: string | null) => localStorage.setItem(LS_KEY, JSON.stringify(id)),
};
