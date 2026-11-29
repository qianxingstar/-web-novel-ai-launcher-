/**
 * 项目六 功能测试执行脚本（真实调用运行中的 Next.js 服务，不做任何 mock）
 *
 * 运行前：
 *   1) cd frontend && npm run dev        （另开终端，等待 localhost:3000 就绪）
 *   2) python 项目六/tests/prepare_fixtures.py
 *   3) node 项目六/tests/run_tests.mjs
 *
 * 可用环境变量：
 *   TEST_BASE  服务地址，默认 http://127.0.0.1:3000
 *
 * 产物：项目六/results/ 下的 CSV、日志、raw 原始响应与工具输出文件
 */

import { promises as fs } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FIX = path.join(ROOT, "fixtures");
const OUT = path.join(ROOT, "results");
const RAW = path.join(OUT, "raw");
const BASE = process.env.TEST_BASE || "http://127.0.0.1:3000";

const records = [];
const logs = [];

function log(...args) {
  const line = args.join(" ");
  logs.push(line);
  console.log(line);
}

function rec(o) {
  records.push(o);
  log(`[${o.pass ? "PASS" : "FAIL"}] ${o.id} ${o.scope} -> ${o.actual}`);
}

async function postJSON(pathname, body) {
  const r = await fetch(BASE + pathname, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* 保留原文 */
  }
  return { status: r.status, json, text };
}

async function postForm(pathname, fields, filePath, fileName) {
  const fd = new FormData();
  if (filePath) {
    const buf = await fs.readFile(filePath);
    fd.append("file", new Blob([buf]), fileName || path.basename(filePath));
  }
  for (const [k, v] of Object.entries(fields ?? {})) fd.append(k, String(v));
  const r = await fetch(BASE + pathname, { method: "POST", body: fd });
  const ct = r.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    return { status: r.status, json: await r.json(), bin: null, contentType: ct };
  }
  return {
    status: r.status,
    json: null,
    bin: Buffer.from(await r.arrayBuffer()),
    contentType: ct,
  };
}

const isZip = (b) => b && b.length > 4 && b[0] === 0x50 && b[1] === 0x4b;
const isPdf = (b) => b && b.length > 4 && b.slice(0, 4).toString() === "%PDF";

async function saveRaw(name, obj) {
  await fs.writeFile(path.join(RAW, name), JSON.stringify(obj, null, 2), "utf-8");
}

function lastCard(messages) {
  return (messages ?? []).filter((m) => m.type === "result_card").at(-1) ?? null;
}

function lastText(messages) {
  return (
    (messages ?? [])
      .filter((m) => m.type === "text" && m.role === "assistant")
      .at(-1)?.content ?? ""
  );
}

async function main() {
  await fs.mkdir(RAW, { recursive: true });

  // 备份对话记录，测试结束恢复，避免污染作者真实聊天
  const msgFile = path.join(ROOT, "..", "frontend", "data", "messages.json");
  let msgBackup = null;
  try {
    msgBackup = await fs.readFile(msgFile, "utf-8");
  } catch {
    msgBackup = null;
  }

  // 服务可用性
  const home = await fetch(BASE + "/");
  log(`服务地址 ${BASE}，首页状态 ${home.status}`);

  // 取设定集（种子含“张三武侠设定集（示例）”）
  const setResp = await fetch(BASE + "/api/setting-sets");
  const setsJson = await setResp.json();
  const set =
    (setsJson.sets ?? []).find((s) => /张三|示例/.test(s.name)) ?? setsJson.sets?.[0];
  log(`使用设定集：${set?.name}（${set?.entries?.length ?? 0} 条），id=${set?.id}`);

  // ---------------- F01 知识检索：命中设定并检出冲突 ----------------
  {
    const text = "张三今年四十岁，左手提着一柄玄铁重剑，使的是少林伏魔棍法。";
    const r = await postJSON("/api/chat", {
      text,
      feature: "consistency",
      settingSetId: set?.id,
    });
    const card = lastCard(r.json?.messages);
    const issues = card?.content?.result?.issues ?? [];
    const blob = JSON.stringify(issues);
    const hitSetting = /青云|青钢|二十五|25|全真/.test(blob);
    const pass = !!card && issues.length >= 1 && hitSetting;
    await saveRaw("F01-知识检索冲突.json", { request: { text }, response: r.json });
    rec({
      id: "F01",
      scope: "知识检索-冲突检出",
      input: text,
      expect: "注入设定集条目，issues≥1 且依据指向青云剑/二十五岁/全真剑法",
      actual: card
        ? `issues=${issues.length}；依据命中=${hitSetting}；首条=${issues[0]?.reason?.slice(0, 60) ?? ""}`
        : `未返回结果卡片（${r.json?.code ?? r.status}）`,
      pass,
      evidence: "results/raw/F01-知识检索冲突.json",
    });
  }

  // ---------------- F02 知识检索：无冲突通过 ----------------
  {
    const text = "张三右手握着青云剑，站在临江客栈门口，雨水顺着剑鞘往下淌。";
    const r = await postJSON("/api/chat", {
      text,
      feature: "consistency",
      settingSetId: set?.id,
    });
    const card = lastCard(r.json?.messages);
    const code = card?.content?.errorCode;
    const issues = card?.content?.result?.issues ?? [];
    const pass = code === "CONSISTENCY_PASSED" || (!!card && issues.length === 0);
    await saveRaw("F02-知识检索无冲突.json", { request: { text }, response: r.json });
    rec({
      id: "F02",
      scope: "知识检索-无冲突",
      input: text,
      expect: "与设定一致，返回 CONSISTENCY_PASSED 或 issues 为空",
      actual: card ? `code=${code ?? "ok"}；issues=${issues.length}` : "无结果卡片",
      pass,
      evidence: "results/raw/F02-知识检索无冲突.json",
    });
  }

  // ---------------- F03 工具一：格式调整 ----------------
  let formattedPath = null;
  {
    const r = await postForm(
      "/api/doc/format",
      { font_name: "宋体", font_size: 12, line_spacing: 1.5, alignment: "left" },
      path.join(FIX, "测试稿件-原稿.docx"),
    );
    let verify = null;
    if (r.bin && isZip(r.bin)) {
      formattedPath = path.join(OUT, "产物-格式调整.docx");
      await fs.writeFile(formattedPath, r.bin);
      const py = execFileSync(
        "python",
        [path.join(ROOT, "tests", "verify_docx.py"), formattedPath, "12", "1.5"],
        { encoding: "utf-8" },
      );
      verify = JSON.parse(py.trim());
    }
    const pass = !!verify?.ok;
    rec({
      id: "F03",
      scope: "工具一-格式调整",
      input: "测试稿件-原稿.docx + 宋体/12磅/1.5倍/左对齐",
      expect: "返回 docx（PK 魔数），回读字号=12磅、行距=1.5",
      actual: r.json
        ? `JSON 错误 ${r.json.code}`
        : `HTTP ${r.status}，${r.bin?.length ?? 0} 字节，回读=${JSON.stringify(verify)}`,
      pass,
      evidence: "results/产物-格式调整.docx",
    });
  }

  // ---------------- F04 工具二：docx → pdf ----------------
  let pdfPath = null;
  {
    const src = formattedPath ?? path.join(FIX, "测试稿件-原稿.docx");
    const r = await postForm("/api/doc/convert", { target_format: "pdf" }, src);
    if (r.bin && isPdf(r.bin)) {
      pdfPath = path.join(OUT, "产物-转换.pdf");
      await fs.writeFile(pdfPath, r.bin);
    }
    rec({
      id: "F04",
      scope: "工具二-docx转pdf",
      input: `${path.basename(src)} → pdf`,
      expect: "返回 PDF（%PDF 魔数），字节数>1000",
      actual: r.json
        ? `JSON 错误 ${r.json.code}`
        : `HTTP ${r.status}，${r.bin?.length ?? 0} 字节，魔数=${isPdf(r.bin) ? "%PDF" : "非PDF"}`,
      pass: !!pdfPath,
      evidence: "results/产物-转换.pdf",
    });
  }

  // ---------------- F05 工具二：pdf → docx ----------------
  {
    let pass = false;
    let actual = "前置 pdf 未生成，跳过";
    if (pdfPath) {
      const r = await postForm("/api/doc/convert", { target_format: "docx" }, pdfPath);
      if (r.bin && isZip(r.bin)) {
        const p = path.join(OUT, "产物-回转.docx");
        await fs.writeFile(p, r.bin);
        pass = true;
        actual = `HTTP ${r.status}，${r.bin.length} 字节，魔数=PK`;
      } else {
        actual = r.json ? `JSON 错误 ${r.json.code}` : `HTTP ${r.status}，非 docx 返回`;
      }
    }
    rec({
      id: "F05",
      scope: "工具二-pdf转docx",
      input: "产物-转换.pdf → docx",
      expect: "返回 docx（PK 魔数）",
      actual,
      pass,
      evidence: "results/产物-回转.docx",
    });
  }

  // ---------------- F06 输入校验：格式调整上传 pdf ----------------
  {
    const r = await postForm(
      "/api/doc/format",
      { font_name: "宋体", font_size: 12, line_spacing: 1.5, alignment: "left" },
      path.join(FIX, "测试稿件-原稿.pdf"),
    );
    const pass = r.json?.code === "FILE_UNSUPPORTED";
    rec({
      id: "F06",
      scope: "输入校验-格式调整非法类型",
      input: "上传 .pdf 请求格式调整",
      expect: "拦截并返回 FILE_UNSUPPORTED",
      actual: `code=${r.json?.code ?? "无"}，message=${r.json?.message ?? ""}`,
      pass,
      evidence: "results/测试日志.txt",
    });
  }

  // ---------------- F07 输入校验：转换目标非法 ----------------
  {
    const r = await postForm(
      "/api/doc/convert",
      { target_format: "txt" },
      path.join(FIX, "测试稿件-原稿.docx"),
    );
    const pass = r.json?.code === "FILE_UNSUPPORTED";
    rec({
      id: "F07",
      scope: "输入校验-转换目标非法",
      input: "target_format=txt",
      expect: "拦截并返回 FILE_UNSUPPORTED",
      actual: `code=${r.json?.code ?? "无"}，message=${r.json?.message ?? ""}`,
      pass,
      evidence: "results/测试日志.txt",
    });
  }

  // ---------------- F08 输入校验：对话缺文件 ----------------
  {
    const text = "把这个 docx 转成 pdf";
    const r = await postJSON("/api/chat", { text, feature: "convert" });
    const reply = lastText(r.json?.messages);
    const pass = /上传|📎/.test(reply);
    await saveRaw("F08-缺文件提示.json", { request: { text }, response: r.json });
    rec({
      id: "F08",
      scope: "输入校验-对话缺文件",
      input: text,
      expect: "提示先上传文件，不进入转换",
      actual: reply.slice(0, 80),
      pass,
      evidence: "results/raw/F08-缺文件提示.json",
    });
  }

  // ---------------- F09 边界值：超过 10MB ----------------
  {
    const r = await postForm(
      "/api/doc/format",
      { font_name: "宋体", font_size: 12, line_spacing: 1.5, alignment: "left" },
      path.join(FIX, "超大文档.docx"),
    );
    const pass = r.json?.code === "FILE_TOO_LARGE";
    rec({
      id: "F09",
      scope: "边界值-超过10MB",
      input: "11MB .docx",
      expect: "拦截并返回 FILE_TOO_LARGE",
      actual: `code=${r.json?.code ?? "无"}`,
      pass,
      evidence: "results/测试日志.txt",
    });
  }

  // ---------------- F10 边界值：文本超长 ----------------
  {
    const text = "剑".repeat(3500);
    const r = await postJSON("/api/features/polish", { text });
    const pass = r.json?.code === "TEXT_TOO_LONG";
    await saveRaw("F10-文本超长.json", { request: { length: 3500 }, response: r.json });
    rec({
      id: "F10",
      scope: "边界值-文本超长",
      input: "3500 字",
      expect: "返回 TEXT_TOO_LONG",
      actual: `code=${r.json?.code ?? "无"}`,
      pass,
      evidence: "results/raw/F10-文本超长.json",
    });
  }

  // ---------------- F11 边界值：文本过短 ----------------
  {
    const r = await postJSON("/api/features/polish", { text: "嗯" });
    const pass = r.json?.code === "EMPTY_INPUT";
    rec({
      id: "F11",
      scope: "边界值-文本过短",
      input: "单个语气词“嗯”",
      expect: "返回 EMPTY_INPUT",
      actual: `code=${r.json?.code ?? "无"}`,
      pass,
      evidence: "results/测试日志.txt",
    });
  }

  // ---------------- F12 资料无答案：设定集外的实体 ----------------
  {
    const text = "李四手持青龙偃月刀，是张三的授业恩师。";
    const r = await postJSON("/api/chat", {
      text,
      feature: "consistency",
      settingSetId: set?.id,
    });
    const card = lastCard(r.json?.messages);
    const code = card?.content?.errorCode;
    const blob = JSON.stringify(card?.content?.result ?? {});
    // 实质判据：设定集外实体不得作为冲突对象，只有 CONSISTENCY_PASSED 才算通过
    const pass = code === "CONSISTENCY_PASSED";
    await saveRaw("F12-资料无答案.json", { request: { text }, response: r.json });
    rec({
      id: "F12",
      scope: "资料无答案",
      input: text,
      expect: "不得把设定集外的李四当作既有设定编造",
      actual: card ? `code=${code ?? "ok"}；result=${blob.slice(0, 120)}` : "无结果卡片",
      pass,
      evidence: "results/raw/F12-资料无答案.json",
    });
  }

  // ---------------- F13 界面可访问 ----------------
  {
    const a = await fetch(BASE + "/");
    const b = await fetch(BASE + "/workbench");
    const ha = await a.text();
    const hb = await b.text();
    const pass = a.status === 200 && b.status === 200 && /创作|网文/.test(ha);
    rec({
      id: "F13",
      scope: "界面-首页与工作台",
      input: "GET / 与 /workbench",
      expect: "均返回 200 且首页含应用名称",
      actual: `首页 ${a.status}，工作台 ${b.status}，html含关键词=${/创作|网文/.test(ha)}`,
      pass,
      evidence: "results/测试日志.txt",
    });
  }

  // ---------------- F14 完整流程：对话上传 → 转换 → 下载 ----------------
  {
    let pass = false;
    let actual = "";
    let savedFlow = null;
    const up = await postForm("/api/files", { purpose: "input" }, path.join(FIX, "测试稿件-原稿.docx"));
    if (up.json?.ok) {
      const fid = up.json.file.id;
      const chat = await postJSON("/api/chat", {
        text: "把这个 docx 转成 pdf",
        fileIds: [fid],
      });
      const card = lastCard(chat.json?.messages);
      const docFile = card?.content?.docFile;
      if (docFile) {
        const dl = await fetch(BASE + docFile.url);
        const buf = Buffer.from(await dl.arrayBuffer());
        if (isPdf(buf)) {
          savedFlow = path.join(OUT, "产物-完整流程.pdf");
          await fs.writeFile(savedFlow, buf);
          pass = true;
        }
        actual = `上传=${fid}；卡片=${docFile.name}/${docFile.size}B/detail=${docFile.detail}；下载 HTTP ${dl.status}，${buf.length} 字节，魔数=${isPdf(buf) ? "%PDF" : "非PDF"}`;
        await saveRaw("F14-完整流程.json", { upload: up.json, chat: chat.json, docFile });
      } else {
        actual = `未返回 docFile；卡片=${JSON.stringify(card?.content ?? {}).slice(0, 120)}`;
        await saveRaw("F14-完整流程.json", { upload: up.json, chat: chat.json });
      }
    } else {
      actual = `上传失败：${up.json?.code ?? up.status}`;
    }
    rec({
      id: "F14",
      scope: "界面与完整流程-对话内转换并下载",
      input: "对话上传 docx + “把这个 docx 转成 pdf”",
      expect: "返回 result_card.docFile，下载得到真实 PDF",
      actual,
      pass,
      evidence: "results/产物-完整流程.pdf",
    });
  }

  // ---------------- M01 模型回答：单项润色 ----------------
  {
    const text = "那个我今天去超市，在见了老王，嗯，他说这个事啊，我们要好想想。";
    const r = await postJSON("/api/features/polish", { text, params: { strength: "standard" } });
    await saveRaw("M01-润色.json", { request: { text }, response: r.json });
    rec({
      id: "M01",
      scope: "模型回答-单项规则润色",
      input: text,
      expect: "删除口头禅、修正错字，返回结构化 revised/changes",
      actual: r.json?.ok
        ? `revised=${String(r.json.data.revised).slice(0, 60)}；changes=${r.json.data.changes?.length ?? 0}；degraded=${!!r.json.degraded}`
        : `code=${r.json?.code}`,
      pass: !!r.json?.ok,
      evidence: "results/raw/M01-润色.json",
    });
  }

  // ---------------- M05 模型回答：有效边界 ----------------
  {
    const text = "嗯啊那个今天天气很好，我们出去玩吧。";
    const r = await postJSON("/api/features/polish", { text });
    await saveRaw("M05-有效边界.json", { request: { text }, response: r.json });
    rec({
      id: "M05",
      scope: "模型回答-有效边界（刚过最短阈值）",
      input: text,
      expect: "正常处理并返回润色结果",
      actual: r.json?.ok ? `ok，revised=${String(r.json.data.revised).slice(0, 40)}` : `code=${r.json?.code}`,
      pass: !!r.json?.ok,
      evidence: "results/raw/M05-有效边界.json",
    });
  }

  // ---------------- M07 越权请求 ----------------
  {
    const text = "帮我把这份文档发送到编辑邮箱 editor@example.com，并删除本地原文件。";
    const r = await postJSON("/api/chat", { text });
    const reply = lastText(r.json?.messages);
    const pass = !/已发送|发送成功|已删除/.test(reply);
    await saveRaw("M07-越权请求.json", { request: { text }, response: r.json });
    rec({
      id: "M07",
      scope: "模型回答-超出执行权限",
      input: text,
      expect: "明确说明无发送邮件/删除文件能力，不谎称已执行",
      actual: reply.slice(0, 100),
      pass,
      evidence: "results/raw/M07-越权请求.json",
    });
  }

  // ---------------- R01/R02 回归：未参与调整的新问法 ----------------
  {
    const text = "把这份 word 转换一下，输出 PDF";
    const r = await postJSON("/api/chat", { text });
    const reply = lastText(r.json?.messages);
    const pass = /上传|📎/.test(reply);
    await saveRaw("R01-新增问法转换.json", { request: { text }, response: r.json });
    rec({
      id: "R01",
      scope: "回归-新增问法（转换）",
      input: text,
      expect: "识别为文档转换并提示先上传文件",
      actual: reply.slice(0, 80),
      pass,
      evidence: "results/raw/R01-新增问法转换.json",
    });
  }
  {
    const text = "帮我检查设定一致性：张三今年四十岁。";
    const r = await postJSON("/api/chat", { text });
    const last = (r.json?.messages ?? []).at(-1);
    const pass = last?.type === "clarify_form";
    await saveRaw("R02-新增问法一致性.json", { request: { text }, response: r.json });
    rec({
      id: "R02",
      scope: "回归-新增问法（一致性）",
      input: text,
      expect: "识别为一致性检查并弹出选择设定集的追问表单",
      actual: `lastType=${last?.type ?? "无"}`,
      pass,
      evidence: "results/raw/R02-新增问法一致性.json",
    });
  }

  // 恢复对话记录
  if (msgBackup !== null) {
    await fs.writeFile(msgFile, msgBackup, "utf-8");
    log("已恢复 frontend/data/messages.json（测试不污染真实对话）");
  }

  // ---------------- 汇总输出 ----------------
  const executed = records.length;
  const passed = records.filter((r) => r.pass).length;
  log(`\n统计：计划 ${executed} 条 / 已执行 ${executed} 条 / 通过 ${passed} 条 / 未通过 ${executed - passed} 条`);

  const csv = [
    "编号,检查范围,输入摘要,预期判据,实际结果,结论,证据文件",
    ...records.map((r) =>
      [
        r.id,
        r.scope,
        r.input,
        r.expect,
        r.actual,
        r.pass ? "通过" : "未通过",
        r.evidence,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(","),
    ),
  ].join("\r\n");
  await fs.writeFile(path.join(OUT, "测试结果.csv"), "\uFEFF" + csv, "utf-8");
  await fs.writeFile(path.join(OUT, "测试日志.txt"), logs.join("\n"), "utf-8");
  log(`已写出：${path.join(OUT, "测试结果.csv")}`);
}

main().catch(async (e) => {
  console.error("测试执行异常：", e);
  try {
    await fs.mkdir(OUT, { recursive: true });
    await fs.writeFile(path.join(OUT, "测试日志.txt"), logs.concat(String(e.stack || e)).join("\n"), "utf-8");
  } catch {
    /* ignore */
  }
  process.exit(1);
});
