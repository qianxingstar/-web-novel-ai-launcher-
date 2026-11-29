"use client";

import { useState, useRef } from "react";
import type { Feature } from "@/lib/types";
import { filesApi } from "@/lib/api";

type Props = {
  onSend: (text: string, feature: Feature | "auto", fileRefs?: { id: string; name: string }[]) => void;
  disabled: boolean;
  pendingFeature: Feature | "auto";
  onFeatureChange: (f: Feature | "auto") => void;
};

const CHIP_OPTIONS: { value: Feature | "auto"; label: string; icon: string }[] = [
  { value: "auto", label: "自动识别", icon: "🤖" },
  { value: "polish", label: "文本修正润色", icon: "✍️" },
  { value: "consistency", label: "一致性检查", icon: "🔍" },
  { value: "deai", label: "去 AI 味", icon: "✨" },
  { value: "format", label: "格式调整", icon: "📐" },
  { value: "convert", label: "文档转换", icon: "🔄" },
];

export default function Composer({ onSend, disabled, pendingFeature, onFeatureChange }: Props) {
  const [text, setText] = useState("");
  const [uploading, setUploading] = useState(false);
  const [attached, setAttached] = useState<{ id: string; name: string }[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSend = () => {
    if (disabled) return;
    const trimmed = text.trim();
    if (!trimmed && attached.length === 0) return;
    onSend(trimmed, pendingFeature, attached);
    setText("");
    setAttached([]);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (attached.length + files.length > 5) {
      alert("单次最多5个文件。");
      return;
    }
    setUploading(true);
    try {
      const results: { id: string; name: string }[] = [];
      for (const file of Array.from(files)) {
        const stored = await filesApi.upload(file, "input");
        results.push({ id: stored.id, name: stored.name });
      }
      setAttached((prev) => [...prev, ...results]);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="border-t border-slate-200 bg-white shrink-0">
      <div className="max-w-3xl mx-auto px-4">
        {/* 功能芯片栏 */}
        <div className="pt-3 pb-2 flex items-center gap-3">
          <span className="text-xs text-slate-400 shrink-0">功能</span>
          <div className="flex gap-1.5 overflow-x-auto">
            {CHIP_OPTIONS.map((o) => {
              const active = pendingFeature === o.value;
              return (
                <button
                  key={o.value}
                  onClick={() => onFeatureChange(o.value)}
                  className={`px-3 py-1.5 text-xs rounded-full border transition whitespace-nowrap ${
                    active
                      ? "bg-slate-800 text-white border-slate-800"
                      : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
                  }`}
                >
                  {o.icon} {o.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 附件预览 */}
        {attached.length > 0 && (
          <div className="pb-2 flex flex-wrap gap-1.5">
            {attached.map((a) => (
              <div
                key={a.id}
                className="flex items-center gap-1 px-2 py-1 bg-slate-100 rounded text-xs text-slate-600"
              >
                📄 {a.name}
                <button
                  onClick={() => setAttached((prev) => prev.filter((x) => x.id !== a.id))}
                  className="hover:text-red-500 ml-1"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}

        {/* 输入框 */}
        <div className="pb-2 flex gap-2.5 items-end">
          {/* 上传按钮 */}
          <div className="relative shrink-0 pb-0.5">
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={disabled || uploading}
              className="w-10 h-10 rounded-xl border border-slate-300 text-slate-500 hover:bg-slate-50 flex items-center justify-center transition disabled:opacity-50 text-lg"
              title="上传文件（txt/md/docx/pdf/json）"
            >
              {uploading ? (
                <div className="w-4 h-4 border-2 border-slate-300 border-t-slate-600 rounded-full animate-spin" />
              ) : (
                "📎"
              )}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".txt,.md,.docx,.pdf,.json,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/json"
              className="hidden"
              onChange={(e) => handleFiles(e.target.files)}
            />
          </div>

          {/* 文本输入 */}
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="粘贴文本或描述你的需求…  (Enter 发送，Shift+Enter 换行)"
            rows={2}
            disabled={disabled}
            className="flex-1 resize-none border border-slate-200 rounded-xl px-4 py-2.5 text-sm leading-relaxed text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-400 focus:border-transparent disabled:bg-slate-50"
          />

          {/* 发送按钮 */}
          <button
            onClick={handleSend}
            disabled={disabled || (!text.trim() && attached.length === 0)}
            className="h-10 px-5 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-500 transition disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            {disabled ? "处理中…" : "发送"}
          </button>
        </div>

        {/* 提示 */}
        <div className="pb-2.5 text-center text-[11px] text-slate-400">
          支持 .txt .md .docx .pdf .json · 单文件 ≤10MB · 单次 ≤5 个 · 3000 字以内
        </div>
      </div>
    </div>
  );
}
