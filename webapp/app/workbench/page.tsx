"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { Feature, AudienceTag, SettingSet, SettingEntry, FeatureOutcome } from "@/lib/types";
import {
  featuresApi,
  settingsApi,
  messagesApi,
  draftsApi,
  filesApi,
  audienceTagsApi,
  stateApi,
  docApi,
} from "@/lib/api";
import { splitSettingEntries, guessKind } from "@/lib/settingParse";
import { useWaitHint } from "@/lib/useWaitHint";
import { buildResultDoc, downloadTextFile, resultFileName } from "@/lib/download";
import ConsistencyIssues from "@/components/ConsistencyIssues";

type Tab = Feature;

const TABS: { key: Tab; label: string; icon: string; desc: string }[] = [
  { key: "polish", label: "文本修正润色", icon: "✍️", desc: "清理口头禅、错字、口语 → 书面表达" },
  { key: "consistency", label: "世界观一致性检查", icon: "🔍", desc: "正文与设定集比对 + 受众毒点检查" },
  { key: "deai", label: "去 AI 味润色", icon: "✨", desc: "识别 AI 高频词 → 网文风重写" },
  { key: "format", label: "格式调整", icon: "📐", desc: "上传 .docx，统一字体/字号/行距/对齐" },
  { key: "convert", label: "文档转换", icon: "🔄", desc: ".docx ↔ .pdf 双向互转" },
];

function WorkbenchInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const draftId = searchParams.get("draft") ?? "";
  const [tab, setTab] = useState<Tab>((searchParams.get("tab") as Tab) ?? "polish");

  const [inputText, setInputText] = useState("");
  const [loading, setLoading] = useState(false);
  const [outcome, setOutcome] = useState<FeatureOutcome | null>(null);
  const waitHint = useWaitHint(loading);

  // 设定集
  const [settingSets, setSettingSets] = useState<SettingSet[]>([]);
  const [selectedSetId, setSelectedSetId] = useState<string>("");
  const [pendingEntries, setPendingEntries] = useState<{ title: string; content: string }[] | null>(null);
  const [newSetName, setNewSetName] = useState("");

  // 受众标签（作者可添加/删除）
  const [tags, setTags] = useState<AudienceTag[]>([]);
  const [audienceTag, setAudienceTag] = useState<string>("none");
  const [addingTag, setAddingTag] = useState(false);
  const [newTagName, setNewTagName] = useState("");

  // 其它参数
  const [polishStrength, setPolishStrength] = useState<"light" | "standard">("standard");
  const [deaiStyle, setDeaiStyle] = useState<"casual" | "hotblood" | "suspense" | "generic">("generic");

  // 文档处理（format / convert）
  const [docFile, setDocFile] = useState<File | null>(null);
  const [fontName, setFontName] = useState("宋体");
  const [fontSize, setFontSize] = useState(12);
  const [lineSpacing, setLineSpacing] = useState(1.5);
  const [alignment, setAlignment] = useState<"left" | "center" | "right" | "justify">("left");
  const [convertTarget, setConvertTarget] = useState<"pdf" | "docx">("pdf");
  const [docStatus, setDocStatus] = useState<"idle" | "processing" | "done" | "error">("idle");
  const [docError, setDocError] = useState("");

  // 初始化：设定集 / 标签 / 草稿
  useEffect(() => {
    (async () => {
      const sets = await settingsApi.list();
      setSettingSets(sets);
      const saved = stateApi.getActiveSettingSetId();
      const initial = saved && sets.some((s) => s.id === saved) ? saved : sets[0]?.id ?? "";
      setSelectedSetId(initial);

      const tagList = await audienceTagsApi.list();
      setTags(tagList);
      setAudienceTag(tagList[0]?.name ?? "none");

      if (draftId) {
        const d = await draftsApi.get(draftId);
        if (d && d.id === draftId) {
          const p = (d.params ?? {}) as Record<string, unknown>;
          setTab(d.feature as Tab);
          setInputText(d.text);
          if (d.feature === "consistency" && p.settingSetId) {
            setSelectedSetId(p.settingSetId as string);
          }
          if (d.feature === "consistency" && typeof p.audienceTag === "string") {
            setAudienceTag(p.audienceTag);
          }
          draftsApi.remove(draftId);
        }
      }
    })();
  }, [draftId]);

  // ========== 受众标签管理 ==========
  const handleAddTag = async () => {
    const name = newTagName.trim();
    if (!name) return;
    if (tags.some((t) => t.name === name)) {
      alert("该标签已存在");
      return;
    }
    await audienceTagsApi.add(name);
    setTags(await audienceTagsApi.list());
    setNewTagName("");
    setAddingTag(false);
  };

  const handleRemoveTag = async (id: string) => {
    const target = tags.find((t) => t.id === id);
    await audienceTagsApi.remove(id);
    setTags(await audienceTagsApi.list());
    if (target && audienceTag === target.name) setAudienceTag("none");
  };

  // ========== 设定文件上传录入 ==========
  const handleSettingFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const stored = await filesApi.upload(file, "setting");
    const entries = splitSettingEntries(stored.text ?? "");
    if (entries.length === 0) {
      alert("未解析出有效条目，请检查文件内容（条目之间需空行分隔）");
      return;
    }
    setPendingEntries(entries);
    setNewSetName(file.name.replace(/\.[^.]+$/, "") + "（设定集）");
    e.target.value = "";
  };

  const handleSaveSettingSet = async () => {
    if (!pendingEntries?.length) return;
    const entries: Omit<SettingEntry, "id">[] = pendingEntries.map((e) => ({
      kind: guessKind(e.title + e.content),
      title: e.title,
      content: e.content,
    }));
    const created = await settingsApi.create(newSetName.trim() || "未命名设定集", entries);
    const list = await settingsApi.list();
    setSettingSets(list);
    setSelectedSetId(created.id);
    stateApi.setActiveSettingSetId(created.id);
    setPendingEntries(null);
    setNewSetName("");
  };

  // ========== 执行功能 ==========
  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const stored = await filesApi.upload(file, "input");
    setInputText((prev) => (prev ? prev + "\n\n" + (stored.text ?? "") : stored.text ?? ""));
  };

  const handleRun = useCallback(async () => {
    if (loading) return;

    // 文档处理功能（format / convert）
    if (tab === "format" || tab === "convert") {
      if (!docFile) return;
      setDocStatus("processing");
      setDocError("");
      try {
        if (tab === "format") {
          await docApi.format(docFile, { fontName, fontSize, lineSpacing, alignment });
        } else {
          await docApi.convert(docFile, convertTarget);
        }
        setDocStatus("done");
      } catch (e) {
        setDocError((e as Error).message || "处理失败");
        setDocStatus("error");
      }
      return;
    }

    // LLM 文本功能（polish / consistency / deai）
    if (!inputText.trim()) return;
    setLoading(true);
    setOutcome(null);

    const params: Record<string, unknown> = {};
    if (tab === "polish") params.strength = polishStrength;
    if (tab === "consistency") {
      params.settingSetId = selectedSetId || undefined;
      params.audienceTag = audienceTag;
    }
    if (tab === "deai") params.style = deaiStyle;

    const result = await featuresApi.run(tab, { text: inputText, params });
    setOutcome(result);
    setLoading(false);
  }, [tab, inputText, loading, polishStrength, selectedSetId, audienceTag, deaiStyle, docFile, fontName, fontSize, lineSpacing, alignment, convertTarget]);

  const handleCopy = async () => {
    if (!outcome?.ok) return;
    const data = outcome.data as any;
    const text =
      tab === "polish" ? data.revised : tab === "deai" ? data.rewritten : JSON.stringify(data, null, 2);
    await navigator.clipboard.writeText(text);
  };

  const handleDownload = () => {
    if (!outcome?.ok) return;
    downloadTextFile(resultFileName(tab), buildResultDoc(tab, outcome.data, inputText.slice(0, 80)));
  };

  const handleSendToChat = async () => {
    if (!outcome?.ok) return;
    const data = outcome.data as any;
    const summary =
      tab === "polish" ? data.revised : tab === "deai" ? data.rewritten : JSON.stringify(data, null, 2);
    await messagesApi.appendResultCard({
      feature: tab,
      inputSummary: summary.slice(0, 80),
      result: data,
      degraded: outcome.degraded,
    });
    router.push("/chat");
  };

  return (
    <div className="h-full flex flex-col bg-slate-50">
      {/* 顶部栏 */}
      <header className="h-14 border-b border-slate-200 bg-white flex items-center px-6 gap-3 shrink-0">
        <button
          onClick={() => router.push("/chat")}
          className="px-3 py-1.5 text-xs font-medium bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 transition flex items-center gap-1"
        >
          ← 返回对话
        </button>
        <h1 className="text-base font-semibold text-slate-800">🛠️ 功能工作台</h1>
        <div className="flex-1" />
        <button
          onClick={handleCopy}
          disabled={!outcome?.ok || tab === "format" || tab === "convert"}
          className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition disabled:opacity-40"
        >
          📋 复制结果
        </button>
        <button
          onClick={handleDownload}
          disabled={!outcome?.ok || tab === "format" || tab === "convert"}
          className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition disabled:opacity-40"
        >
          ⬇️ 下载文档
        </button>
        <button
          onClick={handleSendToChat}
          disabled={!outcome?.ok || tab === "format" || tab === "convert"}
          className="px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-500 transition disabled:opacity-40 flex items-center gap-1"
        >
          发送结果到对话 ↗
        </button>
      </header>

      {/* Tab 栏 */}
      <div className="border-b border-slate-200 bg-white px-6 flex gap-1">
        {TABS.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              onClick={() => {
                setTab(t.key);
                setOutcome(null);
                setDocFile(null);
                setDocStatus("idle");
                setDocError("");
              }}
              className={`px-4 py-3 text-sm font-medium border-b-2 transition flex items-center gap-2 ${
                active ? "border-indigo-600 text-indigo-600" : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              <span>{t.icon}</span>
              {t.label}
            </button>
          );
        })}
      </div>

      {/* 双栏主体 */}
      <div className="flex-1 flex min-h-0">
        {/* 左侧：输入 + 参数 */}
        <div className="w-1/2 border-r border-slate-200 bg-white p-6 overflow-y-auto">
          <div className="text-xs text-slate-500 mb-4">{TABS.find((t) => t.key === tab)?.desc}</div>

          {/* ========== 文档处理功能（format / convert）输入区 ========== */}
          {(tab === "format" || tab === "convert") && (
            <>
              <div className="mb-4">
                <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 cursor-pointer transition">
                  📁 选择文件
                  <input
                    type="file"
                    className="hidden"
                    accept={tab === "format" ? ".docx" : ".docx,.pdf"}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        setDocFile(f);
                        setDocStatus("idle");
                        setDocError("");
                      }
                      e.target.value = "";
                    }}
                  />
                </label>
                {docFile && (
                  <div className="mt-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                    📄 {docFile.name} <span className="text-slate-400">({(docFile.size / 1024).toFixed(1)} KB)</span>
                  </div>
                )}
              </div>

              {tab === "format" && (
                <>
                  <ParamGroup label="字体">
                    <input
                      value={fontName}
                      onChange={(e) => setFontName(e.target.value)}
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                      placeholder="如：宋体、微软雅黑、Times New Roman"
                    />
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {["宋体", "微软雅黑", "黑体", "楷体", "Arial", "Times New Roman"].map((f) => (
                        <button
                          key={f}
                          onClick={() => setFontName(f)}
                          className={`px-2 py-0.5 text-[11px] rounded border transition ${
                            fontName === f
                              ? "bg-indigo-600 text-white border-indigo-600"
                              : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </ParamGroup>

                  <ParamGroup label="字号（磅）">
                    <input
                      type="number"
                      min={6}
                      max={72}
                      value={fontSize}
                      onChange={(e) => setFontSize(Number(e.target.value) || 12)}
                      className="w-24 border border-slate-200 rounded-lg px-3 py-2 text-sm"
                    />
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {[9, 10.5, 12, 14, 16, 18, 22].map((s) => (
                        <button
                          key={s}
                          onClick={() => setFontSize(s)}
                          className={`px-2 py-0.5 text-[11px] rounded border transition ${
                            fontSize === s
                              ? "bg-indigo-600 text-white border-indigo-600"
                              : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
                          }`}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </ParamGroup>

                  <ParamGroup label="行距（倍数）">
                    <div className="flex gap-2">
                      {[1.0, 1.25, 1.5, 1.75, 2.0, 2.5].map((s) => (
                        <button
                          key={s}
                          onClick={() => setLineSpacing(s)}
                          className={`px-3 py-1.5 text-xs rounded-lg border transition ${
                            lineSpacing === s
                              ? "bg-indigo-600 text-white border-indigo-600"
                              : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
                          }`}
                        >
                          {s} 倍
                        </button>
                      ))}
                    </div>
                  </ParamGroup>

                  <ParamGroup label="对齐方式">
                    <div className="flex gap-2">
                      {(
                        [
                          { value: "left", label: "⬅ 左对齐" },
                          { value: "center", label: "⬌ 居中" },
                          { value: "right", label: "➡ 右对齐" },
                          { value: "justify", label: "☰ 两端对齐" },
                        ] as const
                      ).map((o) => (
                        <button
                          key={o.value}
                          onClick={() => setAlignment(o.value)}
                          className={`px-3 py-1.5 text-xs rounded-lg border transition ${
                            alignment === o.value
                              ? "bg-indigo-600 text-white border-indigo-600"
                              : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
                          }`}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                  </ParamGroup>
                </>
              )}

              {tab === "convert" && (
                <ParamGroup label="目标格式">
                  <div className="flex gap-2">
                    {(
                      [
                        { value: "pdf", label: "PDF", desc: "docx → pdf" },
                        { value: "docx", label: "Word", desc: "pdf → docx" },
                      ] as const
                    ).map((o) => (
                      <button
                        key={o.value}
                        onClick={() => setConvertTarget(o.value)}
                        className={`flex-1 px-3 py-2 text-xs rounded-lg border transition text-left ${
                          convertTarget === o.value
                            ? "bg-indigo-600 text-white border-indigo-600"
                            : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
                        }`}
                      >
                        <div className="font-medium">{o.label}</div>
                        <div className={`text-[10px] ${convertTarget === o.value ? "text-indigo-200" : "text-slate-400"}`}>
                          {o.desc}
                        </div>
                      </button>
                    ))}
                  </div>
                  {docFile && (
                    <div className="mt-2 text-[11px] text-slate-400">
                      当前文件：{docFile.name}
                      {docFile.name.toLowerCase().endsWith(convertTarget) && (
                        <span className="text-amber-600 ml-1">（源文件已是目标格式）</span>
                      )}
                    </div>
                  )}
                </ParamGroup>
              )}
            </>
          )}

          {/* ========== LLM 文本功能输入区 ========== */}
          {tab !== "format" && tab !== "convert" && (
            <>
              {/* 正文文件上传 */}
              <div className="mb-4">
                <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 cursor-pointer transition">
                  📎 上传正文文件
                  <input type="file" className="hidden" accept=".txt,.md,.docx,.pdf,.json" onChange={handleFile} />
                </label>
              </div>

              {/* 文本输入 */}
              <div className="mb-4">
                <label className="block text-xs font-medium text-slate-600 mb-1">正文文本</label>
                <textarea
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={
                    tab === "polish"
                      ? "粘贴需要润色的文本…"
                      : tab === "consistency"
                        ? "粘贴正文（会与选定的设定集比对）…"
                        : "粘贴需要去 AI 味的文本…"
                  }
                  rows={10}
                  className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none font-mono"
                />
                <div className="text-[11px] text-slate-400 mt-1 text-right">{inputText.length} 字符 / 3000 上限</div>
              </div>
            </>
          )}

          {/* ========== 参数面板 ========== */}
          {tab === "polish" && (
            <ParamGroup label="润色强度">
              <div className="flex gap-2">
                {[
                  { value: "light", label: "轻度（只纠错标点、口头禅）" },
                  { value: "standard", label: "标准（追加口语转书面）" },
                ].map((o) => (
                  <button
                    key={o.value}
                    onClick={() => setPolishStrength(o.value as any)}
                    className={`px-3 py-1.5 text-xs rounded-lg border transition ${
                      polishStrength === o.value
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </ParamGroup>
          )}

          {tab === "consistency" && (
            <>
              {/* 设定文件上传录入 */}
              <ParamGroup label="上传设定文件录入">
                <div className="border border-dashed border-slate-300 rounded-lg p-3 bg-slate-50">
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer transition">
                      📁 选择设定文件
                      <input type="file" className="hidden" accept=".txt,.md,.json,.docx,.pdf" onChange={handleSettingFile} />
                    </label>
                    <span className="text-[11px] text-slate-400">解析后按空行切分条目，确认后保存为设定集</span>
                  </div>

                  {pendingEntries && (
                    <div className="mt-3 space-y-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-500 shrink-0">设定集名称：</span>
                        <input
                          value={newSetName}
                          onChange={(e) => setNewSetName(e.target.value)}
                          className="flex-1 text-xs border border-slate-200 rounded px-2 py-1"
                        />
                      </div>
                      <div className="text-xs text-slate-500">
                        解析出 {pendingEntries.length} 条，可编辑标题后确认：
                      </div>
                      <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                        {pendingEntries.map((en, i) => (
                          <div key={i} className="bg-white border border-slate-200 rounded p-2">
                            <input
                              value={en.title}
                              onChange={(e) => {
                                const next = [...pendingEntries];
                                next[i] = { ...next[i], title: e.target.value };
                                setPendingEntries(next);
                              }}
                              className="w-full text-xs font-medium border-b border-slate-100 pb-1 mb-1 focus:outline-none"
                            />
                            <div className="text-[11px] text-slate-500 line-clamp-2">{en.content}</div>
                          </div>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={handleSaveSettingSet}
                          className="px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-500 transition"
                        >
                          ✅ 确认保存为设定集
                        </button>
                        <button
                          onClick={() => setPendingEntries(null)}
                          className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-600 rounded-lg hover:bg-slate-50 transition"
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </ParamGroup>

              {/* 设定集选择 */}
              <ParamGroup label="设定集选择（必选）">
                {settingSets.length === 0 ? (
                  <div className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg p-2">
                    暂无设定集，请先上传设定文件录入
                  </div>
                ) : (
                  <select
                    value={selectedSetId}
                    onChange={(e) => {
                      setSelectedSetId(e.target.value);
                      stateApi.setActiveSettingSetId(e.target.value || null);
                    }}
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm"
                  >
                    {settingSets.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}（{s.entries.length} 条）
                      </option>
                    ))}
                  </select>
                )}
              </ParamGroup>

              {/* 受众标签（可添加/删除） */}
              <ParamGroup label="受众标签（可选，可添加/删除）">
                <div className="flex flex-wrap gap-2 items-center">
                  {tags.map((t) => {
                    const active = audienceTag === t.name;
                    return (
                      <span
                        key={t.id}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-full border transition ${
                          active
                            ? "bg-amber-500 text-white border-amber-500"
                            : "bg-white text-slate-600 border-slate-200"
                        }`}
                      >
                        <button onClick={() => setAudienceTag(active ? "none" : t.name)}>
                          {t.name}
                          {t.builtin && <span className="ml-1 opacity-60">默认</span>}
                        </button>
                        <button
                          onClick={() => handleRemoveTag(t.id)}
                          title="删除标签"
                          className={`hover:text-red-500 ${active ? "text-white/80" : "text-slate-400"}`}
                        >
                          ✕
                        </button>
                      </span>
                    );
                  })}
                  <button
                    onClick={() => setAudienceTag("none")}
                    className={`px-2.5 py-1 text-xs rounded-full border transition ${
                      audienceTag === "none"
                        ? "bg-slate-700 text-white border-slate-700"
                        : "bg-white text-slate-500 border-slate-200 hover:border-slate-400"
                    }`}
                  >
                    不启用
                  </button>
                  {addingTag ? (
                    <span className="inline-flex items-center gap-1">
                      <input
                        autoFocus
                        value={newTagName}
                        onChange={(e) => setNewTagName(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && handleAddTag()}
                        placeholder="标签名称"
                        className="w-24 text-xs border border-slate-300 rounded px-2 py-1"
                      />
                      <button onClick={handleAddTag} className="text-xs text-emerald-600 hover:underline">
                        确定
                      </button>
                      <button
                        onClick={() => {
                          setAddingTag(false);
                          setNewTagName("");
                        }}
                        className="text-xs text-slate-400 hover:underline"
                      >
                        取消
                      </button>
                    </span>
                  ) : (
                    <button
                      onClick={() => setAddingTag(true)}
                      className="px-2.5 py-1 text-xs rounded-full border border-dashed border-slate-300 text-slate-500 hover:border-amber-400 hover:text-amber-600 transition"
                    >
                      ＋ 添加标签
                    </button>
                  )}
                </div>
              </ParamGroup>
            </>
          )}

          {tab === "deai" && (
            <ParamGroup label="目标文风">
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: "casual", label: "😎 轻松吐槽" },
                  { value: "hotblood", label: "🔥 热血战斗" },
                  { value: "suspense", label: "🌙 悬疑冷峻" },
                  { value: "generic", label: "📖 通用网文" },
                ].map((o) => (
                  <button
                    key={o.value}
                    onClick={() => setDeaiStyle(o.value as any)}
                    className={`px-3 py-2 text-xs rounded-lg border transition ${
                      deaiStyle === o.value
                        ? "bg-violet-600 text-white border-violet-600"
                        : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </ParamGroup>
          )}

          {/* 执行按钮 */}
          <button
            onClick={handleRun}
            disabled={
              loading ||
              docStatus === "processing" ||
              (tab === "format" || tab === "convert" ? !docFile : !inputText.trim())
            }
            className="mt-4 w-full py-2.5 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-500 transition disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {loading || docStatus === "processing" ? (
              <>
                <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                处理中…
              </>
            ) : (
              <>🚀 开始处理</>
            )}
          </button>
        </div>

        {/* 右侧：结果 */}
        <div className="flex-1 bg-slate-50 p-6 overflow-y-auto">
          <ResultPanel
            tab={tab}
            outcome={outcome}
            loading={loading}
            waitHint={waitHint}
            docStatus={docStatus}
            docError={docError}
          />
        </div>
      </div>
    </div>
  );
}

function ParamGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <label className="block text-xs font-medium text-slate-600 mb-2">{label}</label>
      {children}
    </div>
  );
}

// ===========================================
// 结果面板
// ===========================================
function ResultPanel({
  tab,
  outcome,
  loading,
  waitHint,
  docStatus,
  docError,
}: {
  tab: Tab;
  outcome: FeatureOutcome | null;
  loading: boolean;
  waitHint: string;
  docStatus: "idle" | "processing" | "done" | "error";
  docError: string;
}) {
  // 文档处理功能的结果展示
  if (tab === "format" || tab === "convert") {
    if (docStatus === "processing") {
      return (
        <div className="h-full flex flex-col items-center justify-center text-center">
          <div className="w-10 h-10 border-4 border-slate-200 border-t-indigo-500 rounded-full animate-spin mb-4" />
          <div className="text-sm text-slate-600">正在处理文件，请稍候…</div>
          <div className="text-xs text-slate-400 mt-1">{tab === "convert" ? "LibreOffice 转换中，大文件可能需要较长时间" : "正在应用格式设置"}</div>
        </div>
      );
    }
    if (docStatus === "done") {
      return (
        <div className="max-w-xl mx-auto mt-10">
          <div className="bg-white border border-emerald-200 rounded-xl p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-xl">✅</div>
              <div>
                <div className="font-medium text-slate-800">处理完成</div>
                <div className="text-xs text-slate-400">{tab === "format" ? "格式调整完成，文件已自动下载" : "文档转换完成，文件已自动下载"}</div>
              </div>
            </div>
            <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-4 text-sm text-emerald-800">
              📥 文件已自动下载到您的浏览器下载目录。如需再次处理，请重新选择文件。
            </div>
          </div>
        </div>
      );
    }
    if (docStatus === "error") {
      return (
        <div className="max-w-xl mx-auto mt-10">
          <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center text-xl">⚠️</div>
              <div>
                <div className="font-medium text-slate-800">处理失败</div>
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm text-slate-700">
              {docError}
            </div>
          </div>
        </div>
      );
    }
    // idle
    return (
      <div className="h-full flex flex-col items-center justify-center text-center text-slate-400">
        <div className="text-5xl mb-4">{tab === "format" ? "📐" : "🔄"}</div>
        <div className="text-sm">在左侧上传文件，点击「开始处理」</div>
        <div className="text-xs mt-1">{tab === "format" ? "支持 .docx 文件" : "支持 .docx ↔ .pdf 互转"}</div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center">
        <div className="w-10 h-10 border-4 border-slate-200 border-t-indigo-500 rounded-full animate-spin mb-4" />
        <div className="text-sm text-slate-600">{waitHint || "正在处理…"}</div>
        <div className="text-xs text-slate-400 mt-1">GLM-4-Flash 免费模型，繁忙时自动降级</div>
      </div>
    );
  }

  if (!outcome) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center text-slate-400">
        <div className="text-5xl mb-4">📄</div>
        <div className="text-sm">在左侧输入文本，点击「开始处理」</div>
        <div className="text-xs mt-1">结果将显示在这里，完成后可复制 / 下载文档</div>
      </div>
    );
  }

  if (!outcome.ok) {
    return (
      <div className="max-w-xl mx-auto mt-10">
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center text-xl">⚠️</div>
            <div>
              <div className="font-medium text-slate-800">处理未完成</div>
              <div className="text-xs text-slate-400">错误码：{outcome.code}</div>
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm text-slate-700">
            {outcome.message}
          </div>
        </div>
      </div>
    );
  }

  const data = outcome.data as any;

  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      {outcome.degraded && (
        <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          ⚠️ 模型暂不可用，以下为本地规则兜底结果，仅供参考。
        </div>
      )}
      {tab === "polish" && <PolishResult data={data} />}
      {tab === "consistency" && <ConsistencyResultPanel data={data} />}
      {tab === "deai" && <DeaiResult data={data} />}
    </div>
  );
}

function PolishResult({ data }: { data: any }) {
  return (
    <>
      <Section title="修订稿" icon="📝">
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 whitespace-pre-wrap text-sm text-slate-800 leading-relaxed">
          {data.revised}
        </div>
      </Section>
      <Section title={`修改说明（${data.changes?.length ?? 0} 项）`} icon="📋">
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="text-left px-3 py-2 w-16">类型</th>
                <th className="text-left px-3 py-2">原文</th>
                <th className="text-left px-3 py-2">修正</th>
                <th className="text-left px-3 py-2">原因</th>
              </tr>
            </thead>
            <tbody>
              {(data.changes ?? []).map((c: any, i: number) => (
                <tr key={i} className="border-t border-slate-100">
                  <td className="px-3 py-2 text-slate-500">{c.type}</td>
                  <td className="px-3 py-2 text-red-600 line-through">{c.original}</td>
                  <td className="px-3 py-2 text-emerald-700">{c.fixed}</td>
                  <td className="px-3 py-2 text-slate-500">{c.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}

// 一致性检查结果：编号问题列表（区别于其它功能的修订稿输出）
function ConsistencyResultPanel({ data }: { data: any }) {
  return (
    <Section
      title={`检测结果（${data.issues?.length ?? 0} 条问题）`}
      icon={data.issues?.length > 0 ? "⚠️" : "✅"}
    >
      <ConsistencyIssues data={data} />
    </Section>
  );
}

function DeaiResult({ data }: { data: any }) {
  return (
    <>
      {data.aiFeatures?.length > 0 && (
        <Section title={`识别到的 AI 特征（${data.aiFeatures.length} 处）`} icon="🔍">
          <div className="flex flex-wrap gap-1.5">
            {data.aiFeatures.map((f: any, i: number) => (
              <span key={i} className="text-xs px-2 py-1 bg-red-50 text-red-700 rounded border border-red-200">
                {f.phrase}
              </span>
            ))}
          </div>
        </Section>
      )}
      <Section title="重写稿" icon="📝">
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 whitespace-pre-wrap text-sm text-slate-800 leading-relaxed">
          {data.rewritten}
        </div>
      </Section>
      <Section title={`修改说明（${data.changes?.length ?? 0} 项）`} icon="📋">
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="divide-y divide-slate-100">
            {(data.changes ?? []).map((c: any, i: number) => (
              <div key={i} className="flex gap-3 px-3 py-2 text-xs items-center">
                <span className="text-red-600 line-through shrink-0 max-w-[200px] truncate">{c.original}</span>
                <span className="text-slate-400">→</span>
                <span className="text-emerald-700 shrink-0 max-w-[200px] truncate">{c.rewritten}</span>
                <span className="text-slate-400 ml-auto">{c.reason}</span>
              </div>
            ))}
          </div>
        </div>
      </Section>
    </>
  );
}

function Section({ title, icon, children }: { title: string; icon: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-4 py-2.5 border-b border-slate-100 flex items-center gap-2 bg-slate-50/50">
        <span>{icon}</span>
        <span className="text-sm font-semibold text-slate-800">{title}</span>
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

export default function WorkbenchPage() {
  return (
    <Suspense fallback={<div className="h-full flex items-center justify-center text-slate-400">加载中…</div>}>
      <WorkbenchInner />
    </Suspense>
  );
}
