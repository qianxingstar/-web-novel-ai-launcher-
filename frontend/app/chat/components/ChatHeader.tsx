"use client";

// 顶部栏：标题 + 设定集状态 + 工作台入口（单会话）

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { SettingSet } from "@/lib/types";
import { settingsApi, stateApi } from "@/lib/api";

export default function ChatHeader() {
  const router = useRouter();
  const [sets, setSets] = useState<SettingSet[]>([]);
  const [activeId, setActiveId] = useState<string>("");

  useEffect(() => {
    (async () => {
      const list = await settingsApi.list();
      setSets(list);
      const saved = stateApi.getActiveSettingSetId();
      const initial =
        saved && list.some((s) => s.id === saved) ? saved : list[0]?.id ?? "";
      setActiveId(initial);
      stateApi.setActiveSettingSetId(initial || null);
    })();
  }, []);

  const handlePickSet = (id: string) => {
    setActiveId(id);
    stateApi.setActiveSettingSetId(id || null);
  };

  const currentSet = sets.find((s) => s.id === activeId);

  return (
    <header className="h-14 border-b border-slate-200 bg-white flex items-center gap-3 px-5 shrink-0">
      <h2 className="text-base font-semibold text-slate-800 whitespace-nowrap shrink-0">
        AI 对话
      </h2>

      <div className="flex-1" />

      {/* 设定集状态 */}
      <div className="flex items-center gap-2 shrink-0 min-w-0">
        <span className="text-xs text-slate-400 whitespace-nowrap">设定集</span>
        <select
          value={activeId}
          onChange={(e) => handlePickSet(e.target.value)}
          className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-300 max-w-[240px] truncate cursor-pointer"
        >
          <option value="">未选择</option>
          {sets.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}（{s.entries.length} 条）
            </option>
          ))}
        </select>
        {currentSet && (
          <span className="hidden md:inline text-[11px] text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 whitespace-nowrap">
            ✓ 已选择
          </span>
        )}
      </div>

      {/* 工作台入口 */}
      <button
        onClick={() => router.push("/workbench")}
        className="shrink-0 whitespace-nowrap px-4 py-2 text-sm font-medium bg-slate-800 text-white rounded-lg hover:bg-slate-700 transition"
      >
        🛠️ 工作台
      </button>
    </header>
  );
}
