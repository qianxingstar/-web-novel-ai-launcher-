// 上传并解析（正文 / 设定文件共用）—— 对应 technical_design.md §7/§9

import { readFiles, writeFiles, newId } from '@/lib/store';
import { validateFileMeta, extractText } from '@/lib/files';
import { saveUploadBytes } from '@/lib/doc/files-store';
import { errMsg } from '@/lib/errors';
import type { StoredFile } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get('file');
    const purpose = (form.get('purpose') as string | null) ?? null;
    if (!(file instanceof File)) {
      return Response.json({ ok: false, code: 'FILE_PARSE_FAILED', message: errMsg('FILE_PARSE_FAILED') });
    }

    try {
      validateFileMeta(file.name, file.size);
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'FILE_UNSUPPORTED';
      return Response.json({ ok: false, code, message: (e as Error).message });
    }

    let text: string;
    let buf: Buffer;
    try {
      buf = Buffer.from(await file.arrayBuffer());
      text = await extractText(file.name, buf);
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'FILE_PARSE_FAILED';
      return Response.json({ ok: false, code, message: (e as Error).message || errMsg(code) });
    }

    const id = newId();
    // 保存原始字节：格式调整/文档转换需要原件，不能只有解析文本
    const storedName = await saveUploadBytes(id, file.name, buf);

    const stored: StoredFile = {
      id,
      name: file.name,
      mime: file.type || 'application/octet-stream',
      size: file.size,
      status: 'parsed',
      purpose: purpose === 'setting' ? 'setting' : purpose === 'input' ? 'input' : null,
      text,
      storedName,
      createdAt: Date.now(),
    };
    const all = await readFiles();
    all.push(stored);
    await writeFiles(all);
    return Response.json({ ok: true, file: stored });
  } catch (e) {
    console.error('[api/files]', e);
    return Response.json(
      { ok: false, code: 'FILE_PARSE_FAILED', message: errMsg('FILE_PARSE_FAILED') },
      { status: 500 },
    );
  }
}
