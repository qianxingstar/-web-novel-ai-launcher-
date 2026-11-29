"use client";

// 一致性检查结果（共享组件）：编号问题列表
// 每条 = 1. 问题原文引用 → 空一段 → 原因说明（依据设定集 / 受众标签 / 上文语境）

import type { ConsistencyResult } from "@/lib/types";

export default function ConsistencyIssues({ data }: { data: ConsistencyResult }) {
  const issues = data.issues ?? [];

  return (
    <div className="space-y-3">
      {data.checkedEntities?.length > 0 && (
        <div className="text-xs text-slate-500">涉及实体：{data.checkedEntities.join("、")}</div>
      )}
      {issues.length > 0 ? (
        <div className="space-y-3">
          {issues.map((iss, i) => (
            <div key={i} className="bg-white rounded-lg border border-amber-200 p-3">
              {/* 原文引用 */}
              <div className="text-sm text-slate-800 leading-relaxed">
                <span className="font-semibold text-amber-700 mr-1">{i + 1}.</span>
                <span className="text-slate-400 text-xs mr-1">原文：</span>
                <span className="italic">“{iss.quote}”</span>
              </div>
              {/* 空一段后写原因 */}
              <div className="mt-3 ml-5 text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-100 rounded px-2.5 py-2 whitespace-pre-wrap">
                {iss.reason}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
          ✅ 未检测到逻辑冲突与受众毒点，一致性检查通过。
        </div>
      )}
    </div>
  );
}
