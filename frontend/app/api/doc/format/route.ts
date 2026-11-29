// 格式调整（工作台入口）：上传 docx + 字体/字号/行距/对齐 → 直接返回调整后的 docx
// 实际实现复用 lib/doc/ops.ts，与对话入口共享同一套逻辑

import { formatDocxBuffer, DocOpError, type FormatOptions } from "@/lib/doc/ops";

export const dynamic = "force-dynamic";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    const fontName = (form.get("font_name") as string)?.trim() || "宋体";
    const fontSize = Number((form.get("font_size") as string) ?? "12") || 12;
    const lineSpacing = Number((form.get("line_spacing") as string) ?? "1.5") || 1.5;
    const rawAlign = ((form.get("alignment") as string) || "left").trim();
    const alignment: FormatOptions["alignment"] = (
      ["left", "center", "right", "justify"].includes(rawAlign) ? rawAlign : "left"
    ) as FormatOptions["alignment"];

    if (!(file instanceof File)) {
      return Response.json({ ok: false, code: "FILE_PARSE_FAILED", message: "未上传文件" });
    }
    if (!file.name.toLowerCase().endsWith(".docx")) {
      return Response.json({ ok: false, code: "FILE_UNSUPPORTED", message: "格式调整仅支持 .docx 文件" });
    }
    if (file.size > 10 * 1024 * 1024) {
      return Response.json({ ok: false, code: "FILE_TOO_LARGE", message: "单文件不超过 10MB" });
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const outBuf = await formatDocxBuffer(buf, file.name, {
      fontName,
      fontSize,
      lineSpacing,
      alignment,
    });

    const outName = file.name.replace(/\.docx$/i, "_已调整.docx");
    return new Response(new Uint8Array(outBuf), {
      status: 200,
      headers: {
        "Content-Type": DOCX_MIME,
        "Content-Disposition": `attachment; filename="${encodeURIComponent(outName)}"`,
      },
    });
  } catch (e) {
    if (e instanceof DocOpError) {
      return Response.json({ ok: false, code: e.code, message: e.message });
    }
    console.error("[api/doc/format]", e);
    return Response.json(
      { ok: false, code: "SERVICE_UNAVAILABLE", message: "服务暂时不可用，请稍后重试。" },
      { status: 500 },
    );
  }
}
