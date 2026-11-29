"use client";

import type { Message, Feature } from "@/lib/types";
import { useRouter } from "next/navigation";
import { draftsApi } from "@/lib/api";
import { buildResultDoc, downloadTextFile, resultFileName } from "@/lib/download";
import ConsistencyIssues from "@/components/ConsistencyIssues";

// 追问表单点击动作：重跑指定功能，或选定设定集后重跑一致性检查
export type ClarifyAction =
  | { kind: "feature"; feature: Feature; text: string }
  | { kind: "setting"; setId: string; text: string };

type Props = {
  messages: Message[];
  isStreaming: boolean;
  waitHint: string;
  onPickFeature: (f: "polish" | "consistency" | "deai") => void;
  onClarify: (action: ClarifyAction) => void;
};

export default function MessageList({ messages, isStreaming, waitHint, onPickFeature, onClarify }: Props) {
  const router = useRouter();

  if (typeof window !== "undefined") {
    setTimeout(() => {
      const container = document.getElementById("message-container");
      if (container) container.scrollTop = container.scrollHeight;
    }, 50);
  }

  return (
    <div id="message-container" className="flex-1 overflow-y-auto px-4 py-6">
      <div className="max-w-3xl mx-auto space-y-4">
        {messages.length === 0 && <EmptyHint onPickFeature={onPickFeature} />}
        {messages.map((msg) => (
          <MessageBubble
            key={msg.id}
            msg={msg}
            onWorkbench={async (feature: Feature, text: string, params: Record<string, unknown>) => {
              const draft = await draftsApi.create({ feature, text, fileIds: [], params });
              router.push(`/workbench?tab=${feature}&draft=${draft.id}`);
            }}
            onClarify={onClarify}
          />
        ))}
        {isStreaming && <TypingIndicator hint={waitHint} />}
      </div>
    </div>
  );
}

function EmptyHint({ onPickFeature }: { onPickFeature: (f: "polish" | "consistency" | "deai") => void }) {
  const entries: { f: "polish" | "consistency" | "deai"; icon: string; label: string; desc: string; color: string }[] = [
    { f: "polish", icon: "✍️", label: "文本修正润色", desc: "清理口头禅、错字、口语 → 书面表达", color: "hover:border-blue-400 hover:bg-blue-50/50" },
    { f: "consistency", icon: "🔍", label: "一致性检查", desc: "正文与设定集比对 + 受众毒点检查", color: "hover:border-amber-400 hover:bg-amber-50/50" },
    { f: "deai", icon: "✨", label: "去 AI 味润色", desc: "识别 AI 高频词 → 网文风重写", color: "hover:border-violet-400 hover:bg-violet-50/50" },
  ];

  return (
    <div className="flex flex-col items-center text-center pt-16 pb-8">
      <div className="text-5xl mb-4">📖</div>
      <h2 className="text-xl font-semibold text-slate-700 mb-2">开始新的创作对话</h2>
      <p className="text-slate-500 text-sm max-w-md">
        粘贴你的网文段落，或直接描述需要的帮助。我会自动识别需要哪项处理。
      </p>
      {/* 快捷功能入口 */}
      <div className="mt-8 grid grid-cols-3 gap-3 w-full max-w-2xl">
        {entries.map((e) => (
          <button
            key={e.f}
            onClick={() => onPickFeature(e.f)}
            className={`flex flex-col items-center gap-1.5 px-4 py-5 rounded-xl border border-slate-200 bg-white text-slate-700 transition ${e.color}`}
          >
            <span className="text-2xl">{e.icon}</span>
            <span className="text-sm font-medium">{e.label}</span>
            <span className="text-[11px] text-slate-400 leading-snug">{e.desc}</span>
          </button>
        ))}
      </div>
      <div className="mt-6 grid grid-cols-1 gap-2 max-w-md w-full">
        {[
          { t: "示例 · 帮我润色：那个我今天去超市，在见了老王……" },
          { t: "示例 · 检查这段正文和设定集有没有冲突" },
        ].map((s, i) => (
          <div key={i} className="text-xs text-slate-400 bg-slate-100 rounded-lg px-4 py-2 text-left">
            {s.t}
          </div>
        ))}
      </div>
    </div>
  );
}

function TypingIndicator({ hint }: { hint: string }) {
  return (
    <div className="flex gap-3 items-start fade-in">
      <Avatar role="assistant" />
      <div className="bg-white border border-slate-200 rounded-2xl rounded-tl-sm px-4 py-3 shadow-sm">
        <div className="dot-pulse">
          <span></span>
          <span></span>
          <span></span>
        </div>
        {hint && <div className="text-[11px] text-slate-400 mt-1.5">{hint}</div>}
      </div>
    </div>
  );
}

function Avatar({ role }: { role: "user" | "assistant" }) {
  if (role === "user") {
    return (
      <div className="w-8 h-8 rounded-full bg-slate-700 text-white text-sm flex items-center justify-center shrink-0">
        我
      </div>
    );
  }
  return (
    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-white text-sm flex items-center justify-center shrink-0">
      AI
    </div>
  );
}

function MessageBubble({
  msg,
  onWorkbench,
  onClarify,
}: {
  msg: Message;
  onWorkbench: (feature: Feature, text: string, params: Record<string, unknown>) => void;
  onClarify: (action: ClarifyAction) => void;
}) {
  const isUser = msg.role === "user";

  if (msg.type === "result_card") {
    return (
      <div className="flex gap-3 items-start fade-in">
        <Avatar role="assistant" />
        <ResultCardBubble msg={msg} onWorkbench={onWorkbench} />
      </div>
    );
  }

  if (msg.type === "clarify_form") {
    return (
      <div className="flex gap-3 items-start fade-in">
        <Avatar role="assistant" />
        <ClarifyFormBubble msg={msg} onClarify={onClarify} />
      </div>
    );
  }

  if (msg.type === "file") {
    return (
      <div className={`flex gap-3 items-start fade-in ${isUser ? "flex-row-reverse" : ""}`}>
        <Avatar role={isUser ? "user" : "assistant"} />
        <FileBubble msg={msg} isUser={isUser} />
      </div>
    );
  }

  return (
    <div className={`flex gap-3 items-start fade-in ${isUser ? "flex-row-reverse" : ""}`}>
      <Avatar role={isUser ? "user" : "assistant"} />
      <div
        className={`max-w-[80%] px-4 py-2.5 rounded-2xl ${
          isUser
            ? "bg-indigo-600 text-white rounded-tr-sm"
            : "bg-white border border-slate-200 text-slate-800 rounded-tl-sm shadow-sm"
        }`}
      >
        <div className="whitespace-pre-wrap text-sm leading-relaxed prose-chat">
          {typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content)}
        </div>
      </div>
    </div>
  );
}

function FileBubble({ msg, isUser }: { msg: Message; isUser: boolean }) {
  const content = msg.content as { fileId: string; name: string; status: string } | string;
  if (typeof content === "string") return <div>{content}</div>;

  const statusMap: Record<string, { text: string; color: string }> = {
    parsing: { text: "解析中…", color: "text-amber-600 bg-amber-50" },
    parsed: { text: "已解析", color: "text-emerald-600 bg-emerald-50" },
    failed: { text: "解析失败", color: "text-red-600 bg-red-50" },
  };
  const s = statusMap[content.status] ?? statusMap.parsing;

  return (
    <div
      className={`max-w-[60%] px-4 py-2.5 rounded-2xl rounded-tl-sm shadow-sm border border-slate-200 bg-white ${
        isUser ? "rounded-tr-sm" : ""
      }`}
    >
      <div className="flex items-center gap-2">
        <span className="text-lg">📄</span>
        <span className="text-sm font-medium text-slate-700">{content.name}</span>
        <span className={`text-xs px-2 py-0.5 rounded ${s.color}`}>{s.text}</span>
      </div>
    </div>
  );
}

function ResultCardBubble({
  msg,
  onWorkbench,
}: {
  msg: Message;
  onWorkbench: (feature: Feature, text: string, params: Record<string, unknown>) => void;
}) {
  const content = msg.content as {
    feature: Feature;
    inputSummary: string;
    result?: unknown;
    errorCode?: string;
    message?: string;
    degraded?: boolean;
    docFile?: { id: string; name: string; url: string; size: number; detail: string };
  };

  const featureLabel: Record<string, { label: string; icon: string; color: string }> = {
    polish: { label: "文本修正润色", icon: "✍️", color: "border-blue-300 bg-blue-50/50" },
    consistency: { label: "一致性检查", icon: "🔍", color: "border-amber-300 bg-amber-50/50" },
    deai: { label: "去 AI 味润色", icon: "✨", color: "border-violet-300 bg-violet-50/50" },
    format: { label: "格式调整", icon: "📐", color: "border-teal-300 bg-teal-50/50" },
    convert: { label: "文档转换", icon: "🔄", color: "border-cyan-300 bg-cyan-50/50" },
  };
  const meta = featureLabel[content.feature] ?? {
    label: String(content.feature),
    icon: "📄",
    color: "border-slate-300 bg-slate-50",
  };

  const isError = !!content.errorCode;
  const result = content.result as any;

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
  };

  const download = () => {
    if (!result) return;
    downloadTextFile(
      resultFileName(content.feature),
      buildResultDoc(content.feature, result, content.inputSummary)
    );
  };

  return (
    <div className={`w-full rounded-xl border ${meta.color} shadow-sm overflow-hidden`}>
      {/* 卡片头 */}
      <div className="px-4 py-2.5 bg-white/70 border-b border-slate-200 flex items-center gap-2">
        <span>{meta.icon}</span>
        <span className="text-sm font-semibold text-slate-800">{meta.label}</span>
        <span className="text-xs text-slate-400 ml-auto truncate max-w-[50%]">{content.inputSummary}</span>
      </div>

      {/* 结果区 */}
      <div className="p-4">
        {isError ? (
          <div className="bg-white border border-slate-200 rounded-lg p-3 text-sm text-slate-600">
            ⚠️ {content.message}
          </div>
        ) : content.docFile ? (
          <DocFileView docFile={content.docFile} />
        ) : content.feature === "polish" && result ? (
          <PolishView result={result} copy={copy} />
        ) : content.feature === "consistency" && result ? (
          <ConsistencyIssues data={result} />
        ) : content.feature === "deai" && result ? (
          <DeaiView result={result} copy={copy} />
        ) : (
          <div className="text-sm text-slate-500">（暂无结果）</div>
        )}
        {content.degraded && !isError && (
          <div className="mt-3 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
            ⚠️ 模型暂不可用，以上为本地规则兜底结果，仅供参考。
          </div>
        )}
      </div>

      {/* 操作按钮 */}
      {!isError && content.docFile && (
        <div className="px-4 pb-3 flex gap-2 flex-wrap">
          <a
            href={content.docFile.url}
            className="px-3 py-1.5 text-xs font-medium bg-slate-800 text-white rounded-lg hover:bg-slate-700 transition"
          >
            ⬇️ 下载文件
          </a>
        </div>
      )}
      {!isError && !content.docFile && (
        <div className="px-4 pb-3 flex gap-2 flex-wrap">
          <button
            onClick={() =>
              result &&
              copy(
                content.feature === "polish"
                  ? result.revised
                  : content.feature === "deai"
                    ? result.rewritten
                    : JSON.stringify(result, null, 2)
              )
            }
            className="px-3 py-1.5 text-xs font-medium bg-slate-800 text-white rounded-lg hover:bg-slate-700 transition"
          >
            📋 复制结果
          </button>
          <button
            onClick={download}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition"
          >
            ⬇️ 下载文档
          </button>
          <button
            onClick={() => onWorkbench(content.feature, content.inputSummary, {})}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition"
          >
            🛠️ 在工作台打开
          </button>
        </div>
      )}
    </div>
  );
}

function DocFileView({
  docFile,
}: {
  docFile: { id: string; name: string; url: string; size: number; detail: string };
}) {
  const sizeText =
    docFile.size >= 1024 * 1024
      ? `${(docFile.size / 1024 / 1024).toFixed(2)} MB`
      : `${(docFile.size / 1024).toFixed(1)} KB`;

  return (
    <div className="bg-white rounded-lg border border-slate-200 p-3 flex items-center gap-3">
      <span className="text-2xl">📄</span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-slate-800 truncate">{docFile.name}</div>
        <div className="text-xs text-slate-400 mt-0.5">
          {sizeText} · {docFile.detail}
        </div>
      </div>
      <a
        href={docFile.url}
        className="shrink-0 px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-500 transition"
      >
        下载
      </a>
    </div>
  );
}

function PolishView({ result, copy }: { result: any; copy: (t: string) => void }) {
  return (
    <div className="space-y-3">
      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <div className="px-3 py-1.5 bg-slate-50 text-xs text-slate-500 border-b border-slate-200 flex justify-between items-center">
          <span>修订稿</span>
          <button onClick={() => copy(result.revised)} className="text-indigo-600 hover:text-indigo-700">
            复制
          </button>
        </div>
        <div className="p-3 text-sm text-slate-800 whitespace-pre-wrap">{result.revised}</div>
      </div>
      <details className="bg-white rounded-lg border border-slate-200">
        <summary className="px-3 py-2 text-xs text-slate-500 cursor-pointer hover:bg-slate-50">
          修改说明（{result.changes?.length ?? 0} 项）
        </summary>
        <div className="px-3 pb-2 text-xs space-y-1">
          {(result.changes ?? []).map((c: any, i: number) => (
            <div key={i} className="flex gap-2">
              <span className="text-slate-400 shrink-0 w-12">{c.type}</span>
              <span className="text-red-600 line-through">{c.original}</span>
              <span className="text-slate-400">→</span>
              <span className="text-emerald-700">{c.fixed}</span>
              <span className="text-slate-400 ml-auto">{c.reason}</span>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

function DeaiView({ result, copy }: { result: any; copy: (t: string) => void }) {
  return (
    <div className="space-y-3">
      {result.aiFeatures?.length > 0 && (
        <div className="bg-white rounded-lg border border-slate-200 p-3">
          <div className="text-xs text-slate-500 mb-1">
            识别到的 AI 特征（{result.aiFeatures.length} 处）
          </div>
          <div className="flex flex-wrap gap-1.5">
            {result.aiFeatures.map((f: any, i: number) => (
              <span
                key={i}
                className="text-xs px-2 py-0.5 bg-red-50 text-red-700 rounded border border-red-200"
              >
                {f.phrase}
              </span>
            ))}
          </div>
        </div>
      )}
      <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
        <div className="px-3 py-1.5 bg-slate-50 text-xs text-slate-500 border-b border-slate-200 flex justify-between items-center">
          <span>重写稿</span>
          <button onClick={() => copy(result.rewritten)} className="text-indigo-600 hover:text-indigo-700">
            复制
          </button>
        </div>
        <div className="p-3 text-sm text-slate-800 whitespace-pre-wrap">{result.rewritten}</div>
      </div>
      <details className="bg-white rounded-lg border border-slate-200">
        <summary className="px-3 py-2 text-xs text-slate-500 cursor-pointer hover:bg-slate-50">
          修改说明（{result.changes?.length ?? 0} 项）
        </summary>
        <div className="px-3 pb-2 text-xs space-y-1">
          {(result.changes ?? []).map((c: any, i: number) => (
            <div key={i} className="flex gap-2 flex-wrap">
              <span className="text-red-600 line-through">{c.original}</span>
              <span className="text-slate-400">→</span>
              <span className="text-emerald-700">{c.rewritten}</span>
              <span className="text-slate-400 ml-auto">{c.reason}</span>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

function ClarifyFormBubble({ msg, onClarify }: { msg: Message; onClarify: (action: ClarifyAction) => void }) {
  const content = msg.content as {
    reason: "no_text" | "no_setting" | "clarify_feature";
    options?: { label: string; value: Feature }[];
    text?: string;
    settingSets?: { id: string; name: string }[];
  };

  return (
    <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl rounded-tl-sm shadow-sm p-4">
      <div className="text-sm text-slate-700 mb-3 flex items-center gap-2">
        <span className="text-lg">🤔</span>
        {content.reason === "no_text" && "请粘贴需要处理的文本～"}
        {content.reason === "no_setting" && "一致性检查需要先选择一个设定集："}
        {content.reason === "clarify_feature" && "检测到你粘贴了一段文本，需要我做哪项处理？"}
      </div>

      {/* 功能选项（点击直接重跑，不重复发消息） */}
      {content.options && content.options.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {content.options.map((o) => (
            <button
              key={o.value}
              onClick={() => onClarify({ kind: "feature", feature: o.value, text: content.text ?? "" })}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-slate-50 text-slate-700 hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-700 transition"
            >
              {o.label}
            </button>
          ))}
        </div>
      )}

      {/* 设定集选项 */}
      {content.reason === "no_setting" && (
        content.settingSets && content.settingSets.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {content.settingSets.map((s) => (
              <button
                key={s.id}
                onClick={() => onClarify({ kind: "setting", setId: s.id, text: content.text ?? "" })}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-slate-50 text-slate-700 hover:border-amber-400 hover:bg-amber-50 hover:text-amber-700 transition"
              >
                📚 {s.name}
              </button>
            ))}
          </div>
        ) : (
          <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
            暂无设定集，请先到「工作台 → 一致性检查」上传设定文件录入，或直接粘贴设定文本。
          </div>
        )
      )}
    </div>
  );
}
