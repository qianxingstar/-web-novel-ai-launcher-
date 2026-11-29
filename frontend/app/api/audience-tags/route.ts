// 受众标签库管理（作者添加 / 删除）—— 对应 technical_design.md §7

import { readTags, writeTags, newId, ensureSeeds } from '@/lib/store';
import type { AudienceTag } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  await ensureSeeds();
  const tags = await readTags();
  return Response.json({ ok: true, tags });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { name?: string };
    const name = body.name?.trim();
    if (!name) {
      return Response.json({ ok: false, code: 'SERVICE_UNAVAILABLE', message: '标签名不能为空' });
    }
    const all = await readTags();
    if (all.some((t) => t.name === name)) {
      return Response.json({ ok: false, code: 'SERVICE_UNAVAILABLE', message: '该标签已存在' });
    }
    const tag: AudienceTag = { id: newId(), name };
    all.push(tag);
    await writeTags(all);
    return Response.json({ ok: true, tag });
  } catch (e) {
    console.error('[api/audience-tags]', e);
    return Response.json({ ok: false, code: 'SERVICE_UNAVAILABLE', message: '服务暂时不可用，请稍后重试。' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const id = new URL(req.url).searchParams.get('id');
    if (!id) {
      return Response.json({ ok: false, code: 'SERVICE_UNAVAILABLE', message: '缺少 id' });
    }
    const all = await readTags();
    await writeTags(all.filter((t) => t.id !== id));
    return Response.json({ ok: true });
  } catch (e) {
    console.error('[api/audience-tags]', e);
    return Response.json({ ok: false, code: 'SERVICE_UNAVAILABLE', message: '服务暂时不可用，请稍后重试。' }, { status: 500 });
  }
}
