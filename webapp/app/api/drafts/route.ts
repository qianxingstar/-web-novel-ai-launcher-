// 「在功能工作台打开」暂存，避免长文本进 URL —— 对应 technical_design.md §7/§8

import { readDrafts, writeDrafts, newId } from '@/lib/store';
import type { Draft } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Omit<Draft, 'id' | 'createdAt'>;
    const draft: Draft = { ...body, id: newId(), createdAt: Date.now() };
    const all = await readDrafts();
    all.push(draft);
    // 暂存只保留最近 20 条，避免无限增长
    await writeDrafts(all.slice(-20));
    return Response.json({ ok: true, draft });
  } catch (e) {
    console.error('[api/drafts]', e);
    return Response.json({ ok: false, code: 'SERVICE_UNAVAILABLE', message: '服务暂时不可用，请稍后重试。' }, { status: 500 });
  }
}

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get('id');
  const all = await readDrafts();
  const draft = id ? all.find((d) => d.id === id) ?? null : null;
  return Response.json({ ok: true, draft });
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get('id');
  if (id) {
    const all = await readDrafts();
    await writeDrafts(all.filter((d) => d.id !== id));
  }
  return Response.json({ ok: true });
}
