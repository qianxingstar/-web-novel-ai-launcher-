# 网文创作智能辅助工具 — 工具调用说明

本文档描述本项目所有功能的调用方式、API 契约与数据流转。

---

## 一、整体调用链

```
前端页面 (chat / workbench)
       │  fetch
       ▼
  lib/api.ts            ← 前端 HTTP 客户端（所有请求的统一封装）
       │  HTTP
       ▼
  app/api/*/route.ts    ← 8 个 Next.js Route Handlers
       │
       ▼
  lib/features/engine.ts  ← runFeature() 三大功能统一入口
       │
       ├──► lib/llm.ts            ← LLM 调用链（智谱 → Ollama → 规则兜底）
       └──► lib/features/fallback.ts  ← 规则兜底（LLM 失败时）
       │
       ▼
  lib/store.ts          ← JSON 文件持久化（data/*.json）
```

**核心原则**：对话界面和工作台**必须**调用同一个 `runFeature()`，不允许另写逻辑。

---

## 二、前端 API 客户端（lib/api.ts）

前端不直接 `fetch`，统一走 `lib/api.ts` 中封装的方法。每个对象对应一类资源：

| 对象 | 方法 | 对应后端 |
|---|---|---|
| `chatApi` | `send(body)` | `POST /api/chat` |
| `featuresApi` | `run(feature, body)` | `POST /api/features/:feature` |
| `messagesApi` | `list()` / `appendResultCard(content)` | `GET/POST /api/messages` |
| `filesApi` | `upload(file, purpose?)` | `POST /api/files` |
| `settingsApi` | `list()` / `create(name, entries)` | `GET/POST /api/setting-sets` |
| `audienceTagsApi` | `list()` / `add(name)` / `remove(id)` | `GET/POST/DELETE /api/audience-tags` |
| `draftsApi` | `create(d)` / `get(id)` / `remove(id)` | `GET/POST/DELETE /api/drafts` |
| `stateApi` | `getActiveSettingSetId()` / `setActiveSettingSetId(id)` | localStorage（前端本地） |

---

## 三、后端 API 端点一览

所有接口遵循统一约定：**业务异常也返回 HTTP 200**，通过响应体中的 `ok: false` + `code` + `message` 表达；只有服务端崩溃才返回 500。

### 1. POST /api/chat — 对话入口

**职责**：写用户消息 → 意图识别 → 命中功能走 `runFeature()` 写结果卡片，未命中走闲聊回复。

**请求体**：
```json
{
  "text": "帮我润色这段文字",
  "feature": "auto",          // 可选：'polish' | 'consistency' | 'deai' | 'auto'
  "fileIds": ["abc123"],      // 可选：上传过的文件 ID
  "settingSetId": "set_001",  // 可选：一致性检查时必传
  "retry": false              // 可选：追问表单点击重跑时为 true（不重复写用户消息）
}
```

**响应**：
```json
{
  "ok": true,
  "messages": [
    { "id": "...", "role": "user", "type": "text", "content": "..." },
    { "id": "...", "role": "assistant", "type": "result_card", "content": { ... } }
  ]
}
```

**assistant 消息的 type 有四种**：
| type | 含义 |
|---|---|
| `text` | 闲聊回复 |
| `file` | 文件上传状态 |
| `result_card` | 功能执行结果（含 `feature`、`result` 或 `errorCode`） |
| `clarify_form` | 追问表单（`reason: no_text / no_setting / clarify_feature`） |

**意图识别规则**（`lib/features/classify.ts`，纯正则）：
| 命中关键词 | 功能 |
|---|---|
| 清理 / 错字 / 口语 / 标点 / 转写 / 润色 / 修正 | polish |
| 设定冲突 / 矛盾 / 毒点 / 检查设定 / 一致性 | consistency |
| 去AI味 / 太像AI / 网文风 / AI味 | deai |
| 文本 > 200 字但未命中任何关键词 | 返回 `clarify_form` 让用户选功能 |
| 其他 | 闲聊 |

---

### 2. POST /api/features/:feature — 工作台直接调用

工作台不经过意图识别，直接指定功能。

**路径参数**：`feature` ∈ `polish` | `consistency` | `deai`

**请求体**：
```json
{
  "text": "待处理文本（≤3000 字）",
  "fileIds": ["abc123"],
  "params": {
    "strength": "standard",
    "style": "generic",
    "settingSetId": "set_001",
    "audienceTag": "大陆主流"
  }
}
```

**响应**（`FeatureOutcome`）：
```json
// 成功
{ "ok": true, "data": { ... }, "degraded": false }
// 业务失败
{ "ok": false, "code": "POLISH_TEXT_TOO_SHORT", "message": "有效文本内容过少，请补充。" }
```

---

### 3. GET / POST /api/messages — 消息

| 方法 | 作用 |
|---|---|
| `GET` | 返回所有消息数组 |
| `POST` | 追加一条 assistant 消息（前端用于手动插结果卡片） |

---

### 4. POST /api/files — 文件上传解析

**请求**：`multipart/form-data`，字段 `file`（文件）+ 可选 `purpose`（`input` | `setting`）。

**支持格式**：txt / md / docx / pdf / json；单文件 ≤ 10MB，单次最多 5 个。

**响应**：
```json
{ "ok": true, "file": { "id": "...", "name": "...", "status": "parsed", "text": "解析出的纯文本" } }
```

---

### 5. GET / POST /api/setting-sets — 设定集

| 方法 | 作用 |
|---|---|
| `GET` | 返回所有设定集（含 entries） |
| `POST` | 创建设定集：`{ "name": "...", "entries": [{kind, title, content}] }` |

### 6. POST /api/setting-sets/:id/entries — 设定集条目

向指定设定集追加条目。

---

### 7. GET / POST / DELETE /api/audience-tags — 受众标签

| 方法 | 作用 |
|---|---|
| `GET` | 返回标签列表 |
| `POST` | 添加标签：`{ "name": "..." }` |
| `DELETE` | 删除：`?id=xxx` |

内置标签：`大陆主流`、`青少年`（`builtin: true`，不可删除）。

---

### 8. GET / POST / DELETE /api/drafts — 草稿

用于「对话结果卡片 → 跳工作台继续编辑」的场景。

| 方法 | 作用 |
|---|---|
| `POST` | 创建草稿：`{ feature, text, fileIds, params }`，返回带 `id` 的草稿 |
| `GET` | `?id=xxx` 取草稿内容 |
| `DELETE` | `?id=xxx` 删除草稿 |

---

## 四、三大功能详解（runFeature）

统一入口 `lib/features/engine.ts` 的 `runFeature({ feature, text, fileIds, params })`。

### 通用前置校验
| 条件 | 错误码 |
|---|---|
| 有效字符 < 3 | `EMPTY_INPUT` |
| 有效字符 > 3000 | `TEXT_TOO_LONG` |

### 1. polish — 文本修正润色

**参数**：`params.strength` ∈ `light` | `standard`（默认 `standard`）

**结果**（`PolishResult`）：
```json
{
  "revised": "润色后的完整文本",
  "changes": [
    { "type": "错字", "original": "在见", "fixed": "再见", "reason": "错别字" }
  ]
}
```

**业务错误码**：`POLISH_TEXT_TOO_SHORT`（去口头禅后 < 10 字）、`POLISH_INCOHERENT`

### 2. consistency — 世界观一致性检查

**参数**：`params.settingSetId`（必填）、`params.audienceTag`（受众标签名，`none` 表示不启用）

**结果**（`ConsistencyResult`）：
```json
{
  "issues": [
    { "quote": "张三左手持剑", "reason": "设定中张三为右手持剑" }
  ],
  "checkedEntities": ["张三", "青云剑"]
}
```

**业务错误码**：`CONSISTENCY_NO_SETTING_LIB`（未选设定集）、`CONSISTENCY_PASSED`（无冲突，算业务"通过"非失败）

### 3. deai — 去 AI 味润色

**参数**：`params.style` ∈ `casual` | `hotblood` | `suspense` | `generic`（默认 `generic`）

**结果**（`DeaiResult`）：
```json
{
  "aiFeatures": [
    { "phrase": "总而言之", "index": 42 }
  ],
  "rewritten": "改写后的网文风文本",
  "changes": [
    { "original": "总而言之", "rewritten": "说到底", "reason": "AI 高频词替换" }
  ]
}
```

**业务错误码**：`DEAI_TEXT_TOO_SHORT`、`DEAI_ALREADY_NATURAL`

---

## 五、LLM 调用链（lib/llm.ts）

`llmJSON(messages, validator)` 是所有功能调用模型的统一方法，内部采用**三级降级链**：

```
1. 智谱 GLM-4-Flash（主）
   ├── 3 次重试，指数退避 + 抖动
   ├── 单次 AbortSignal 30s 超时
   └── 总预算 90s
        │ 失败
        ▼
2. Ollama qwen:1.8b（次）
   └── 仅尝试 1 次
        │ 失败
        ▼
3. 规则兜底（lib/features/fallback.ts）
   └── 返回结果带 degraded: true 标记
```

**校验层**（`lib/features/schemas.ts`）：LLM 返回的 JSON 不仅验证结构，还会**拒绝占位符**（如 `<待处理文本>`、`<把...填入这里>`），防止小模型照抄 prompt 模板。校验失败计入重试预算。

---

## 六、数据存储（lib/store.ts）

所有数据以 JSON 文件形式持久化到 `frontend/data/` 目录：

| 文件 | 内容 |
|---|---|
| `messages.json` | 对话消息 |
| `files.json` | 上传文件的解析文本 |
| `settings.json` | 设定集 |
| `audience-tags.json` | 受众标签 |
| `drafts.json` | 草稿 |

**写入策略**：先写 `.tmp` 临时文件，再 `rename` 覆盖，防止写到一半损坏。

**首次播种**（`ensureSeeds()`）：自动创建内置受众标签（大陆主流、青少年）和示例设定集「张三武侠设定集」，便于直接体验一致性检查。

---

## 七、错误码速查（lib/errors.ts）

| 错误码 | 文案 |
|---|---|
| `EMPTY_INPUT` | 请输入需要处理的文本。 |
| `TEXT_TOO_LONG` | 文本超过 3000 字上限，请分段处理。 |
| `POLISH_TEXT_TOO_SHORT` | 有效文本内容过少，请补充。 |
| `POLISH_INCOHERENT` | 文本逻辑严重断裂，无法完成润色，建议重新输入。 |
| `CONSISTENCY_NO_SETTING_LIB` | 未检测到设定库资料，请先录入人物卡或设定集再进行比对。 |
| `CONSISTENCY_PASSED` | 未检测到逻辑冲突与受众毒点，一致性检查通过。 |
| `DEAI_TEXT_TOO_SHORT` | 有效文本内容过少，请补充。 |
| `DEAI_ALREADY_NATURAL` | 文本自然度较高，无需大幅润色。 |
| `FILE_UNSUPPORTED` | 暂不支持该格式，请使用 txt、md、docx、pdf 或 json。 |
| `FILE_TOO_LARGE` | 单文件不超过10MB，单次最多5个文件。 |
| `FILE_PARSE_FAILED` | 文件解析失败，请检查格式或改为粘贴文本。 |
| `SERVICE_UNAVAILABLE` | 服务暂时不可用，请稍后重试。 |

---

## 八、典型调用流程示例

### 示例 A：对话中触发润色

```
用户输入："帮我润色这段：在见的时候..."
  │
  ▼
POST /api/chat  { text: "帮我润色这段：在见的时候...", feature: "auto" }
  │
  ├─ classifyIntent() 命中「润色」→ feature = polish
  ├─ runFeature({ feature: 'polish', text })
  │    └─ llmJSON() → 智谱返回 { revised, changes }
  └─ 写入 result_card 消息
  │
  ▼
前端渲染结果卡片（润色对比 + 修改原因）
```

### 示例 B：工作台直接做一致性检查

```
用户在工作台选设定集 + 粘贴文本 + 点「检查」
  │
  ▼
POST /api/features/consistency
  { text: "...", params: { settingSetId: "set_001", audienceTag: "大陆主流" } }
  │
  └─ runFeature() → 比对设定集 entries → 返回 issues 列表
  │
  ▼
前端渲染问题编号列表
```

### 示例 C：对话结果跳工作台

```
1. 对话中 polish 结果卡片 → 点「在工作台编辑」
2. POST /api/drafts  { feature:'polish', text, params } → 拿到 draftId
3. 跳转 /workbench?draftId=xxx
4. 工作台 GET /api/drafts?id=xxx 回填文本和参数
```
