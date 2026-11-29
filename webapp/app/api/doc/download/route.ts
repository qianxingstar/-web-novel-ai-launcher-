// 下载格式调整 / 文档转换的产物（对话卡片里的下载按钮走这里）

import { getDocOutput, readDocOutputBytes } from "@/lib/doc/files-store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) {
    return Response.json({ ok: false, code: "FILE_PARSE_FAILED", message: "缺少文件 ID" }, { status: 400 });
  }

  const out = await getDocOutput(id);
  if (!out) {
    return Response.json({ ok: false, code: "FILE_PARSE_FAILED", message: "文件不存在或已过期" }, { status: 404 });
  }

  const buf = await readDocOutputBytes(out);
  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": out.mime,
      "Content-Length": String(buf.length),
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(out.name)}`,
    },
  });
}
