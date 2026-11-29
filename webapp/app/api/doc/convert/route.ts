// 文档转换（工作台入口）：上传 docx/pdf → 转换为目标格式 → 直接返回目标文件
// 实际实现复用 lib/doc/ops.ts，与对话入口共享同一套逻辑

import { convertDocBuffer, DocOpError, DOC_MIME, extOfDoc, type TargetFormat } from "@/lib/doc/ops";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    const target = ((form.get("target_format") as string) || "").trim().toLowerCase();

    if (!(file instanceof File)) {
      return Response.json({ ok: false, code: "FILE_PARSE_FAILED", message: "未上传文件" });
    }
    if (!["pdf", "docx"].includes(target)) {
      return Response.json({ ok: false, code: "FILE_UNSUPPORTED", message: "目标格式仅支持 pdf 或 docx" });
    }
    if (![".docx", ".pdf"].includes(extOfDoc(file.name))) {
      return Response.json({ ok: false, code: "FILE_UNSUPPORTED", message: "仅支持 .docx 或 .pdf 文件" });
    }
    if (file.size > 10 * 1024 * 1024) {
      return Response.json({ ok: false, code: "FILE_TOO_LARGE", message: "单文件不超过 10MB" });
    }

    const targetFormat = target as TargetFormat;
    const buf = Buffer.from(await file.arrayBuffer());
    const outBuf = await convertDocBuffer(buf, file.name, targetFormat);

    const baseName = file.name.replace(/\.(docx|pdf)$/i, "");
    const outName = `${baseName}_已转换.${targetFormat}`;
    return new Response(new Uint8Array(outBuf), {
      status: 200,
      headers: {
        "Content-Type": DOC_MIME[targetFormat],
        "Content-Disposition": `attachment; filename="${encodeURIComponent(outName)}"`,
      },
    });
  } catch (e) {
    if (e instanceof DocOpError) {
      return Response.json({ ok: false, code: e.code, message: e.message });
    }
    console.error("[api/doc/convert]", e);
    return Response.json(
      { ok: false, code: "SERVICE_UNAVAILABLE", message: "服务暂时不可用，请稍后重试。" },
      { status: 500 },
    );
  }
}
