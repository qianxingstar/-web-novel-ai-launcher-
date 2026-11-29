// 统一类型定义 —— 对应 technical_design.md §4

// polish / consistency / deai：LLM 文本功能（走 runFeature）
// format / convert：文档处理功能（走 /api/doc/*，需要上传文件）
export type Feature = 'polish' | 'consistency' | 'deai' | 'format' | 'convert';

// 仅 LLM 文本功能，用于工作台 Tab 和 runFeature 路由
export type LLMFeature = 'polish' | 'consistency' | 'deai';

// 受众标签（作者可添加/删除）
export type AudienceTag = {
  id: string;
  name: string;
  builtin?: boolean; // 内置标签：大陆主流、青少年
};

export type Message = {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  type: 'text' | 'file' | 'result_card' | 'clarify_form';
  content: MessageContent;
  createdAt: number;
};

export type MessageContent =
  | string
  | FileMessageContent
  | ResultCardContent
  | ClarifyFormContent;

export type FileMessageContent = {
  fileId: string;
  name: string;
  status: 'parsing' | 'parsed' | 'failed';
  purpose?: 'input' | 'setting' | null;
};

export type ResultCardContent = {
  feature: Feature;
  inputSummary: string;
  result?: unknown;
  errorCode?: string;
  message?: string;
  degraded?: boolean; // 模型不可用时由本地规则兜底生成
  docFile?: {
    // format / convert 的产物，供卡片渲染下载按钮
    id: string;
    name: string;
    url: string;
    size: number;
    detail: string; // 例如 "宋体 12磅 1.5倍行距 左对齐" 或 "docx → pdf"
  };
};

export type ClarifyFormContent = {
  reason: 'no_text' | 'no_setting' | 'clarify_feature';
  options?: { label: string; value: Feature }[];
  text?: string; // 触发追问的原文，供追问表单点击后重跑
  settingSets?: { id: string; name: string }[]; // no_setting 时可选的设定集列表
};

export type StoredFile = {
  id: string;
  name: string;
  mime: string;
  size: number;
  status: 'parsing' | 'parsed' | 'failed';
  purpose: 'input' | 'setting' | null;
  text?: string;
  storedName?: string; // 原始字节在 data/uploads 下的文件名（格式调整/转换需要）
  createdAt: number;
};

export type SettingSet = {
  id: string;
  name: string;
  entries: SettingEntry[];
  createdAt: number;
};

export type SettingEntry = {
  id: string;
  kind: 'character' | 'world' | 'item' | 'other';
  title: string;
  content: string;
};

export type Draft = {
  id: string;
  feature: Feature;
  text: string;
  fileIds: string[];
  params: Record<string, unknown>;
  createdAt: number;
};

// 功能参数
export type PolishParams = {
  strength?: 'light' | 'standard';
};

export type ConsistencyParams = {
  settingSetId?: string;
  audienceTag?: string; // 标签名称，'none' 表示不启用受众检查
};

export type DeaiParams = {
  style?: 'casual' | 'hotblood' | 'suspense' | 'generic';
};

export type FeatureParams = PolishParams & ConsistencyParams & DeaiParams;

// 润色结果
export type PolishResult = {
  revised: string;
  changes: { type: string; original: string; fixed: string; reason: string }[];
};

// 一致性检查结果：编号问题列表，每条 = 问题原文 + 原因说明
export type ConsistencyResult = {
  issues: { quote: string; reason: string }[];
  checkedEntities: string[];
};

// 去 AI 味结果
export type DeaiResult = {
  aiFeatures: { phrase: string; index: number }[];
  rewritten: string;
  changes: { original: string; rewritten: string; reason: string }[];
};

export type FeatureOutcome =
  | { ok: true; data: PolishResult | ConsistencyResult | DeaiResult; degraded?: boolean }
  | { ok: false; code: string; message: string };
