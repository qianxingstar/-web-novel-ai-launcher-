# 网文创作智能辅助工具（MVP V1.0）技术设计文档（简化版）

| 项目 | 内容 |
| --- | --- |
| 对应产品文档 | product_design.md（MVP V1.0） |
| 技术栈 | Next.js (App Router) + TypeScript + JSON 文件存储 |
| 模型 | 智谱 GLM-4-Flash（免费，OpenAI 兼容接口）；备选 Ollama 本地模型 |
| 设计原则 | 只实现 MVP 必做项；单用户、无登录；不引入数据库、向量库、认证、测试框架等任何重设施 |

---

## 1. 技术选型

| 层 | 选型 | 理由 |
| --- | --- | --- |
| 框架 | Next.js App Router + TypeScript | 界面一 `/chat`、界面二 `/workbench` 两个路由；Route Handlers 直接当后端，前后端同仓 |
| UI | Tailwind CSS | 消息流、卡片、Tab 都是常规样式，不引入组件库也可完成 |
| LLM | 智谱 GLM-4-Flash（`openai` SDK 指向 `ZHIPU_BASE_URL`） | 免费、OpenAI 兼容，`.env` 已配置 |
| 备选 LLM | Ollama 本地 `qwen:1.8b` | 断网或智谱额度用尽时可切换 |
| 存储 | JSON 文件（`data/*.json`） | 单用户数据量小，零配置，删除文件即清空数据 |
| 文件解析 | mammoth（docx）+ unpdf（pdf） | 纯 JS，覆盖 txt/md/docx/pdf/json 五种格式 |

**明确不引入**：PostgreSQL / pgvector / Drizzle / Supabase / 任何登录认证 / Vercel AI SDK / LangChain / 向量检索 / 自动化测试框架（Vitest、Playwright）。MVP 用不上，全是负担。

## 2. 系统架构

```text
┌────────────────── Browser ──────────────────┐
│  /chat (界面一)        /workbench (界面二)    │
└───────────────────┬─────────────────────────┘
                    │ fetch (JSON)
┌───────────────────▼─────────────────────────┐
│        Next.js Route Handlers (/api/*)       │
│                    │                         │
│         ┌──────────▼──────────┐              │
│         │ 功能引擎 runFeature() │ ← 两界面共用 │
│         │ polish/consistency/  │              │
│         │ deai + 意图识别       │              │
│         └──────────┬──────────┘              │
│                    │                         │
│              callLLM()  ← 有界重试 + 总预算 + 降级链│
└────────────────────┼─────────────────────────┘
                     ▼
   智谱 GLM-4-Flash → 备选 Ollama → 规则兜底    data/*.json（本地读写）
```

**核心约束**：对话界面和功能工作台必须调用同一个 `runFeature()`，禁止为对话路径另写提示词或逻辑（对应产品文档 §7「一致性」）。

## 3. 目录结构

```text
app/
  chat/page.tsx                 # 界面一（单会话模式，无会话列表/新建）
  workbench/page.tsx            # 界面二（tab 由 query 控制）
  api/
    chat/route.ts               # POST 对话（含意图识别与功能分支，单会话固定 ID）
    messages/route.ts           # GET 拉取 / POST 追加消息（单会话，含「发送结果到对话」）
    features/[feature]/route.ts # POST 工作台三功能共用一个动态路由
    files/route.ts              # POST 上传并解析（正文 / 设定文件）
    setting-sets/route.ts       # GET 列表 / POST 创建（工作台上传设定文件录入）
    setting-sets/[id]/entries/route.ts    # POST 录入条目
    audience-tags/route.ts      # GET / POST / DELETE 受众标签库（作者添加/删除）
    drafts/route.ts             # POST 卡片跳转工作台的暂存
lib/
  store.ts                      # JSON 文件读写（唯一数据访问层）
  llm.ts                        # callLLM()：唯一模型调用入口（含重试）
  features/
    engine.ts                   # runFeature() 统一入口
    polish.ts / consistency.ts / deai.ts
    classify.ts                 # 关键词意图识别
    prompts.ts                  # 三份提示词 builder
    schemas.ts                  # 入参与输出 JSON 校验（zod 或手写）
  errors.ts                     # 错误码 ↔ 文案映射（唯一文案来源）
  files.ts                      # 文件解析
components/                     # MessageStream、ResultCard、ClarifyForm、Composer、工作台三个 Panel
data/                           # 运行后自动创建的 JSON 存储目录
```

## 4. 数据存储（JSON 文件）

单用户，所有结构不含 userId。`lib/store.ts` 提供 `readJSON(name, fallback)` / `writeJSON(name, data)`，写入先写临时文件再 rename，防止写到一半损坏。

```ts
// 单会话模式：无 conversations.json，conversationId 恒为 'default'

// data/messages.json —— 所有消息类型统一存储，按 conversationId（恒为 'default'）过滤
type Message = {
  id: string; conversationId: string;
  role: 'user' | 'assistant';
  type: 'text' | 'file' | 'result_card' | 'clarify_form';
  content: TextContent | FileContent | ResultCardContent | ClarifyFormContent;
  createdAt: number;
}
type ResultCardContent = {
  feature: 'polish' | 'consistency' | 'deai';
  inputSummary: string;              // 输入前 80 字
  result?: unknown;                  // 各功能结果，见 §5
  errorCode?: string; message?: string;  // 异常时填
}

// data/files.json
type StoredFile = {
  id: string; name: string; mime: string; size: number;
  status: 'parsing' | 'parsed' | 'failed';
  purpose: 'input' | 'setting' | null;
  text?: string;                     // 解析出的纯文本
  createdAt: number;
}

// data/settings.json —— 设定集与条目（支持上传设定文件解析录入）
type SettingSet = { id: string; name: string; entries: SettingEntry[]; createdAt: number }
type SettingEntry = { id: string; kind: 'character'|'world'|'item'|'other'; title: string; content: string }

// data/audience-tags.json —— 受众标签库，作者可添加/删除
type AudienceTag = { id: string; name: string; builtin?: boolean }   // 内置：大陆主流、青少年

// data/drafts.json —— 「在功能工作台打开」暂存，避免长文本进 URL
type Draft = { id: string; feature: string; text: string; fileIds: string[]; params: unknown; createdAt: number }
```

条目入库不做 embedding：**设定集规模小（几十条），一致性检查时把条目全文直接放进提示词**（见 §5.2），省去整个向量检索子系统。

## 5. 功能引擎

### 5.1 统一入口

```ts
// lib/features/engine.ts
type FeatureInput = {
  feature: 'polish' | 'consistency' | 'deai';
  text?: string;                     // ≤3000 字
  fileIds?: string[];                // ≤5 个，拼接解析后的文件文本
  params?: {
    strength?: 'light' | 'standard';                 // polish
    settingSetId?: string;                           // consistency
    audienceTag?: 'cn_mainstream' | 'teen' | 'none'; // consistency
    style?: 'casual' | 'hotblood' | 'suspense' | 'generic'; // deai
  };
}
type FeatureOutcome =
  | { ok: true; data: unknown }
  | { ok: false; code: string; message: string };    // message 取自 errors.ts

async function runFeature(input: FeatureInput): Promise<FeatureOutcome> {
  const text = await resolveText(input);   // 文本 + 文件拼接
  const guard = precheck(input, text);     // 空输入/过短/超长校验
  if (guard) return guard;
  // 分发到 polish / consistency / deai，每个功能 = 一次 callLLM
}
```

每个功能就是**一次 LLM 调用**：提示词里写死「只返回符合如下结构的 JSON」，拿到响应后 `JSON.parse` 并校验字段，解析失败视为本次尝试失败，占用一次重试额度（§6.2）。

### 5.2 三项功能实现

| 功能 | 实现 | 异常分支 |
| --- | --- | --- |
| 文本修正润色 | 一次调用，返回 `{ revised, changes: [{type, original, fixed, reason}] }`；`light` 只纠错标点，`standard` 追加口语转书面 | 有效字符 <10 → `POLISH_TEXT_TOO_SHORT`；模型自认无法完成返回 `{failed:true}` → `POLISH_INCOHERENT` |
| 一致性检查 | **无设定集时不调模型**，直接返回 `CONSISTENCY_NO_SETTING_LIB`。否则单次调用：正文 + 所选设定集全部条目 + 受众标签规则（内置标签用常量表，自定义标签仅注入名称，由模型按通用价值观常识执行）→ `{ issues: [{quote, reason}], checkedEntities: [] }`；提示词要求输出**编号问题列表**：每条先引用问题原文，空一段后给出原因（依据设定集条目 / 受众规则 / 上文语境，如"上文中说右手拿剑，出错段落写武士刀"）与建议；`issues` 为空时由引擎返回 `CONSISTENCY_PASSED` 文案 | 未选受众标签不阻断，结果附 `CONSISTENCY_NO_AUDIENCE` 提示 |
| 去 AI 味润色 | 一次调用，返回 `{ aiFeatures: [{phrase, index}], rewritten, changes: [] }`；`style` 注入提示词 | `aiFeatures` 为空 → `DEAI_ALREADY_NATURAL` |

受众规则维护为常量表注入提示词，不写死在自然语言长句里：

```ts
const AUDIENCE_RULES = {
  cn_mainstream: ['不得美化违法犯罪行为', '主角行为需有合理动机', '避免无差别暴力描写'],
  teen: ['避免血腥细节', '避免成瘾性物质描写'],
};
// 受众标签库支持作者自定义（data/audience-tags.json，可添加/删除）：
// 内置标签命中上表常量；自定义标签仅把名称注入提示词，
// 要求模型按通用内容安全常识执行价值观检查。
```

### 5.3 意图识别（仅对话路径，纯正则）

```ts
const RULES: [RegExp, string][] = [
  [/清理|错字|口语|标点|转写/, 'polish'],
  [/设定冲突|矛盾|毒点|检查设定/, 'consistency'],
  [/去AI味|太像AI|网文风/i, 'deai'],
];
// 命中 0 条且文本 >200 字 → 返回 clarify_form 卡片追问「需要我做哪项处理？」
// 命中多条 → 取首个，卡片标注「已按 X 处理」
```

## 6. LLM 调用与重试降级机制（重点）

免费模型（GLM-4-Flash）不稳定，**所有模型调用只走 `lib/llm.ts` 一个入口**。但不做「无限重试直到成功」——它会把上游的不确定性变成前端无限期的静止等待，还会掩盖配置错误与额度耗尽（重试一万次也不会好）。采用四层方案：**失败分类 → 有界重试 + 总预算 → 分级降级 → 前端可感知进度**，同时守住"不让用户看到赤裸报错"的底线。

### 6.1 先按失败模式分流

| 错误类型 | 动作 |
| --- | --- |
| 429 / 5xx / 连接超时 / 空响应 | 瞬态故障，进入有界退避重试；有 `Retry-After` 头时以它为准 |
| 400 / 401 / 403 / 404（模型名错误等） | 不可重试，直接抛出进入降级，不浪费配额 |
| JSON 解析失败（截断/格式漂移） | 视为本次尝试失败，占用一次重试额度 |
| 额度耗尽（响应语义可识别时） | 不重试，直接降级到备选通道 |

GLM-4-Flash 免费档有约 30 并发与 QPS 限制，高频会返回 429；额度耗尽时未必报 429，可能表现为"突然全部失败"——所以重试必须有界，并靠日志区分"偶尔抖动"还是"额度已尽"。

### 6.2 有界重试 + 指数退避 + 任务级总预算

最多 3 次尝试，间隔指数退避加随机抖动（避免限流后同时重试造成二次拥塞），**总预算 90 秒**，预算耗尽即进入降级，请求不允许在路由里无限挂起：

```ts
// lib/llm.ts
import OpenAI from 'openai';

const client = new OpenAI({ apiKey: process.env.ZHIPU_API_KEY, baseURL: process.env.ZHIPU_BASE_URL });
const MODEL = process.env.ZHIPU_MODEL_NAME ?? 'glm-4-flash';

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;
const BUDGET_MS = 90_000;              // 任务级总预算
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function callOnce(messages: {role: string; content: string}[]): Promise<string> {
  const res = await client.chat.completions.create(
    { model: MODEL, messages, temperature: 0.3, response_format: { type: 'json_object' } },
    { signal: AbortSignal.timeout(30_000) },        // 单次尝试 30 秒超时
  );
  const content = res.choices[0]?.message?.content;
  if (!content) throw Object.assign(new Error('empty response'), { retryable: true });
  return content;
}

export async function callLLM(messages: {role: string; content: string}[]): Promise<string> {
  const deadline = Date.now() + BUDGET_MS;
  for (let attempt = 1; ; attempt++) {
    try {
      return await callOnce(messages);
    } catch (e: any) {
      if (e.status && !RETRYABLE_STATUS.has(e.status)) throw e;   // 不可重试，立即出界
      const retryAfter = Number(e.headers?.['retry-after']);
      const base = retryAfter ? retryAfter * 1000 : Math.min(1000 * 2 ** attempt, 15_000);
      const wait = base * (0.5 + Math.random());                  // 指数退避 + 抖动
      console.warn(`[llm] attempt ${attempt} failed: ${e.message}`); // 日志：区分抖动还是额度尽
      if (attempt >= MAX_ATTEMPTS || Date.now() + wait >= deadline) throw new Error('LLM_BUDGET_EXHAUSTED');
      await sleep(wait);
    }
  }
}
```

### 6.3 降级链：有出口，而不是"重试到死"

主通道预算耗尽后不死磕同一个模型，按顺序降级，每一层都记录在日志里：

```text
① 智谱 GLM-4-Flash   主通道，§6.2 有界重试
        │ 预算耗尽 / 不可重试错误
        ▼
② Ollama qwen:1.8b   本地备选，只尝试一次（baseURL/model 切到 OLLAMA_*）
        │ 仍失败
        ▼
③ 规则兜底            返回结构化降级结果，保留用户输入，不丢文本
```

兜底由本地规则引擎产出（逻辑与 demo 验证过的模拟规则一致），结果带 `degraded: true` 标记，前端在结果卡片上展示「模型暂不可用，以下为本地规则兜底结果」提示横幅：

- 润色：清理口头禅 / 常见错字映射 / 标点规整（standard 档追加口语转书面）
- 一致性检查：内置冲突规则（左手 vs 设定"右手持剑"、武士刀 vs 上文剑语境、毒点 vs 受众标签规则）
- 去 AI 味：AI 高频词检测 + 按文风替换表重写
- 闲聊：引导话术（介绍三项功能与关键词用法）

仅当规则也无法产出时才返回错误（`POLISH_INCOHERENT` / `CONSISTENCY_PASSED` / `DEAI_ALREADY_NATURAL` / `MODEL_DEGRADED`），仍是 `{ ok:false, code, message }` 契约，用户看到的是一个可行动的状态，而不是永远转圈的 loading。

### 6.4 前端：从"静止 loading"改为"可感知进度"

架构不变（非流式、一次性返回），前端只加一个计时器，按已等待时长切换提示文案：

| 已等待 | 提示 |
| --- | --- |
| 0–15 秒 | 「正在处理…」 |
| 15–45 秒 | 「免费模型响应较慢，仍在等待，请勿关闭页面」 |
| 降级中 | 「主模型暂不可用，正在尝试本地备选…」 |
| 兜底返回 | 显示 §6.3 对应文案，输入保留在输入框中 |

### 6.5 部署与 Batch API 说明（非 MVP 行动项）

- **本地 `npm run dev`**：上述机制直接可用，无额外限制。
- **若部署到 Serverless（Vercel 等）**：Route Handler 有 10–60 秒执行上限，函数可能在重试中途被平台掐断。届时改为：路由内只做一次短预算尝试，失败返回 `{ code: 'PENDING_RETRY' }`，由前端驱动下一轮请求——每次 HTTP 请求都是短生命周期，不会撞平台上限。MVP 本地演示可暂不实现，但文档中标记此约束。
- **智谱 Batch API**：免费且无并发限制，但异步节奏（提交文件→轮询）不匹配工作台"提交后等结果"的交互场景，不用于当前三项功能；未来做"批量章节扫描"类离线任务时再评估。

### 6.6 日志最小集

每次重试与降级都 `console.warn` 一条：`[llm] attempt N failed: 原因`、`[llm] fallback to ollama`、`[llm] degraded: code`。没有这一步，无法判断系统在"偶尔抖动"还是"额度已尽"。

## 7. 接口设计

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| POST | `/api/chat` | 对话入口：写用户消息 → 意图识别 → 命中功能走 `runFeature()` 写 result_card，未命中走闲聊回复（单会话） |
| GET/POST | `/api/messages` | 拉取 / 追加消息（单会话，含「发送结果到对话」） |
| POST | `/api/features/[feature]` | 工作台三功能，直接透传参数给 `runFeature()` |
| POST | `/api/files` | 上传并解析，写 files.json（正文 / 设定文件共用） |
| GET/POST | `/api/setting-sets`、`POST /api/setting-sets/[id]/entries` | 设定集管理（支持上传设定文件解析为条目、作者确认后创建） |
| GET/POST/DELETE | `/api/audience-tags` | 受众标签库管理（作者添加 / 删除） |
| POST | `/api/drafts` | 结果卡片跳工作台的输入暂存 |

**统一契约**：业务异常一律 `200 + { ok:false, code, message }`，前端按 code 渲染文案，不触发重试；只有路由崩溃才返回 500，顶层 try/catch 兜底为 `SERVICE_UNAVAILABLE`。

## 8. 前端设计

- `/chat`：**单栏居中布局，无左侧栏**（单会话模式，无会话列表与新建对话）。顶部栏：设定集状态下拉 + 「工作台」入口按钮（`whitespace-nowrap` 防换行裁切）；消息流按 `type` 渲染文本 / 文件 / 结果卡片 / 追问卡片，内容区 `max-w-3xl` 居中限宽；空状态提供三个功能快捷卡片（点击预置功能芯片）；底部输入区与消息流同宽对齐（上传、功能芯片、多行输入、发送）。结果卡片操作：复制 / 下载 .md / 在工作台打开。
- `/workbench`：三个 Tab（polish / consistency / deai），左侧输入与参数、右侧结果展示 + 复制 / 下载文档按钮；顶部「返回对话」「发送结果到对话」。一致性 Tab 支持上传设定文件解析为条目、作者编辑标题确认后新建设定集；受众标签以芯片呈现，支持添加 / 删除。
- 一致性检查结果渲染为**编号问题列表**（区别于 polish / deai 的修订稿输出）：每条先原文引用，空一段后原因说明；polish / deai 渲染修订稿/重写稿 + 修改说明表。
- 下载文档：前端把结果拼为 Markdown（`lib/download.ts`），Blob + `<a download>` 触发浏览器导出 .md 文件。
- 状态全部用 `useState` + `fetch` 管理，不引入状态库；消息流提交后重新 GET 一次即可（非流式）。
- 「在功能工作台打开」：POST `/api/drafts` 存输入与参数 → `router.push('/workbench?tab=X&draft=id')` → 工作台挂载时拉取填充，长文本不进 URL。
- 「发送结果到对话」：POST 一条 `role:'assistant', type:'result_card'` 消息后跳回 `/chat`。

## 9. 文件处理

```ts
const MAX_SIZE = 10 * 1024 * 1024, MAX_COUNT = 5;
const ALLOWED = ['text/plain','text/markdown','application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/json'];
```

- docx 用 mammoth、pdf 用 unpdf，其余直接按 utf-8 读。
- 格式不符 → `FILE_UNSUPPORTED`；超限 → `FILE_TOO_LARGE`；解析抛异常 → 状态记 `failed`，提示 `FILE_PARSE_FAILED`。
- 设定库录入：解析出的文本按空行/标题切分（≤800 字/条），前端展示条目列表，用户勾选确认后写入 settings.json。**不做 LLM 抽取**（MVP 省略，用户可手动编辑标题）。

## 10. 异常与文案映射

`lib/errors.ts` 为唯一文案来源，前后端共用：

| Code | 文案 |
| --- | --- |
| POLISH_TEXT_TOO_SHORT | 有效文本内容过少，请补充。 |
| POLISH_INCOHERENT | 文本逻辑严重断裂，无法完成润色，建议重新输入。 |
| EMPTY_INPUT | 请输入需要处理的文本。 |
| TEXT_TOO_LONG | 文本超过 3000 字上限，请分段处理。 |
| CONSISTENCY_NO_SETTING_LIB | 未检测到设定库资料，请先录入人物卡或设定集再进行比对。 |
| CONSISTENCY_NO_AUDIENCE | 未选择受众标签，将仅执行设定逻辑检查。 |
| CONSISTENCY_PASSED | 未检测到逻辑冲突与受众毒点，一致性检查通过。 |
| DEAI_ALREADY_NATURAL | 文本自然度较高，无需大幅润色。 |
| DEAI_TEXT_TOO_SHORT | 有效文本内容过少，请补充。 |
| FILE_UNSUPPORTED | 暂不支持该格式，请使用 txt、md、docx、pdf 或 json。 |
| FILE_TOO_LARGE | 单文件不超过10MB，单次最多5个文件。 |
| FILE_PARSE_FAILED | 文件解析失败，请检查格式或改为粘贴文本。 |
| SERVICE_UNAVAILABLE | 服务暂时不可用，请稍后重试。 |
| MODEL_DEGRADED | 模型暂不可用，已切换备选或保留输入，请稍后重试。 |
| CLARIFY_NEED_TEXT | 请粘贴需要处理的文本。 |
| CLARIFY_NEED_FEATURE | 需要我做哪项处理？ |

## 11. 非功能要求与验收

| 要求 | 实现 |
| --- | --- |
| 3000 字上限 | 入参校验硬限制，超出即拒绝 |
| 响应时间 | 免费模型不稳定，不承诺 10 秒；以 §6 有界重试（90 秒预算）+ 降级链兜底，前端按等待时长切换进度提示 |
| 结果可编辑 | 输出只读 + 复制按钮，不写回输入框 |
| 双界面一致 | 单一 `runFeature()`，对话路径只做意图识别与卡片包装 |
| 数据隔离 | 简化为本地单用户；所有数据在 `data/` 目录，删除即清除（产品文档的账号隔离需求在报告中说明此简化） |
| 稳定性 | 所有路由顶层 try/catch，异常输入不白屏 |

**验收方式**：不写自动化测试，按产品文档 §6 手动过一遍 T1–T8、U1–U10 并截图存档。每条用例核对：功能结果是否符合预期、异常文案是否与 §10 一致。

## 12. 环境变量与运行

```bash
# .env（`.env` 已创建；ZHIPU_API_KEY 留空时自动跳过主通道、走降级链）
ZHIPU_API_KEY=            # 填入智谱 API Key 后即启用真实模型调用
ZHIPU_BASE_URL=https://open.bigmodel.cn/api/paas/v4/
ZHIPU_MODEL_NAME=glm-4-flash
OLLAMA_URL=http://127.0.0.1:11434/v1        # 备选（本机已检测到 Ollama 时自动启用）
OLLAMA_MODEL_NAME=qwen:1.8b
```

本地运行：`npm install && npm run dev`，访问 `http://localhost:3000/chat`。切换本地模型时把 `lib/llm.ts` 的 baseURL/model 换成 OLLAMA_* 即可（可在代码里加一个 `LLM_PROVIDER` 开关）。

## 13. 明确不做

| 不做 | 原因 |
| --- | --- |
| 数据库 / ORM / 向量库 | JSON 文件足够支撑单用户 MVP |
| Embedding 检索 | 设定集条目直接全量进提示词 |
| 登录 / 多账号 | 本地单用户作业 |
| 流式输出 | 一次性返回即可，省掉 SSE |
| 自动化测试框架 | 手动验收 T1–T8、U1–U7 |
| 部署运维 | 本地 `npm run dev` 演示 |
