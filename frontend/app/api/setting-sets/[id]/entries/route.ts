// 向已有设定集追加条目 —— 对应 technical_design.md §3

import { readSettings, writeSettings, newId } from '@/lib/store';
import type { SettingEntry } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const body = (await req.json()) as { entries?: Omit<SettingEntry, 'id'>[] };
    const all = await readSettings();
    const set = all.find((s) => s.id === id);
    if (!set) {
      return Response.json({ ok: false, code: 'SERVICE_UNAVAILABLE', message: '设定集不存在' }, { status: 404 });
    }
    const added = (body.entries ?? []).map((e) => ({ ...e, id: newId() }));
    set.entries.push(...added);
    await writeSettings(all);
    return Response.json({ ok: true, set });
  } catch (e) {
    console.error('[api/setting-sets/entries]', e);
    return Response.json({ ok: false, code: 'SERVICE_UNAVAILABLE', message: '服务暂时不可用，请稍后重试。' }, { status: 500 });
  }
}
