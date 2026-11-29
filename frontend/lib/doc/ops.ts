// 文档格式调整 / 文档转换 —— 共享实现
// 工作台 Route Handler 与对话 /api/chat 都调用这里，保证两条入口行为一致。

import { promises as fs, statSync } from "fs";
import path from "path";
import os from "os";
import { spawn } from "child_process";

export type FormatOptions = {
  fontName: string;
  fontSize: number;
  lineSpacing: number;
  alignment: "left" | "center" | "right" | "justify";
};

export type TargetFormat = "pdf" | "docx";

export const DOC_MIME: Record<TargetFormat, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export function extOfDoc(name: string): string {
  const i = name.lastIndexOf(".");
  return i === -1 ? "" : name.slice(i).toLowerCase();
}

function findSoffice(): string {
  const candidates = [
    "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
    "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe",
    "/usr/bin/soffice",
    "/usr/bin/libreoffice",
    "soffice",
    "libreoffice",
  ];
  for (const c of candidates) {
    try {
      if (statSync(/*turbopackIgnore: true*/ c).isFile()) return c;
    } catch {
      // 不是绝对路径，交给 PATH 查找
    }
  }
  return "soffice";
}

type RunResult = { code: number; stderr: string; timedOut: boolean };

function run(cmd: string, args: string[], timeoutMs: number): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(/*turbopackIgnore: true*/ cmd, args, { windowsHide: true });
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
        /* ignore */
      }
    }, timeoutMs);
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stderr: e.message, timedOut: false });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stderr, timedOut });
    });
  });
}

export class DocOpError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

async function withTempDir<T>(prefix: string, fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await fs.mkdtemp(path.join(/*turbopackIgnore: true*/ os.tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// docx 格式调整（python-docx）
export async function formatDocxBuffer(
  input: Buffer,
  fileName: string,
  opts: FormatOptions,
  timeoutMs = 60_000,
): Promise<Buffer> {
  return withTempDir("docfmt_", async (dir) => {
    const inputPath = path.join(/*turbopackIgnore: true*/ dir, fileName);
    const outputPath = path.join(/*turbopackIgnore: true*/ dir, "out.docx");
    await fs.writeFile(inputPath, input);

    const scriptPath = path.join(/*turbopackIgnore: true*/ process.cwd(), "scripts", "format_docx.py");
    const result = await run(
      "python",
      [
        scriptPath,
        inputPath,
        outputPath,
        opts.fontName,
        String(opts.fontSize),
        String(opts.lineSpacing),
        opts.alignment,
      ],
      timeoutMs,
    );

    if (result.timedOut) {
      throw new DocOpError("FORMAT_FAILED", "格式调整超时，文件可能过大或包含复杂排版。");
    }
    if (result.code !== 0) {
      throw new DocOpError("FORMAT_FAILED", `格式调整失败：${result.stderr.slice(0, 300) || "执行出错"}`);
    }
    return fs.readFile(outputPath);
  });
}

// docx ↔ pdf 双向转换
export async function convertDocBuffer(
  input: Buffer,
  fileName: string,
  target: TargetFormat,
  timeoutMs = 120_000,
): Promise<Buffer> {
  const ext = extOfDoc(fileName).replace(".", "");
  if (!["docx", "pdf"].includes(ext)) {
    throw new DocOpError("FILE_UNSUPPORTED", "仅支持 .docx 或 .pdf 文件");
  }
  if (ext === target) {
    throw new DocOpError("FILE_UNSUPPORTED", "源文件与目标格式相同，无需转换");
  }

  return withTempDir("docconv_", async (dir) => {
    const inputPath = path.join(/*turbopackIgnore: true*/ dir, fileName);
    await fs.writeFile(inputPath, input);

    let result: RunResult;
    let outPath: string;

    if (ext === "docx" && target === "pdf") {
      // DOCX → PDF：LibreOffice
      const profileDir = path.join(/*turbopackIgnore: true*/ dir, "lo_profile");
      await fs.mkdir(profileDir, { recursive: true });
      const baseName = path.basename(fileName, path.extname(fileName));
      outPath = path.join(/*turbopackIgnore: true*/ dir, `${baseName}.pdf`);
      result = await run(
        findSoffice(),
        [
          "--headless",
          "--norestore",
          "--nofirststartwizard",
          `-env:UserInstallation=file:///${profileDir.replace(/\\/g, "/")}`,
          "--convert-to",
          "pdf",
          "--outdir",
          dir,
          inputPath,
        ],
        timeoutMs,
      );
    } else {
      // PDF → DOCX：python pdf2docx
      outPath = path.join(/*turbopackIgnore: true*/ dir, "out.docx");
      const scriptPath = path.join(/*turbopackIgnore: true*/ process.cwd(), "scripts", "pdf_to_docx.py");
      result = await run("python", [scriptPath, inputPath, outPath], timeoutMs);
    }

    if (result.timedOut) {
      throw new DocOpError("CONVERT_TIMEOUT", "转换超时（120秒），文档可能包含复杂排版。");
    }
    if (result.code !== 0) {
      throw new DocOpError("CONVERT_FAILED", `转换失败：${result.stderr.slice(0, 300) || "执行出错"}`);
    }
    try {
      return await fs.readFile(outPath);
    } catch {
      throw new DocOpError("CONVERT_FAILED", "转换完成但未找到输出文件。");
    }
  });
}
