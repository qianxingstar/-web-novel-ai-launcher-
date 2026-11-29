// 设定集管理：GET 列表 / POST 创建（工作台上传设定文件确认条目后录入）—— 对应 technical_design.md §7

import { readSettings, writeSettings, newId, ensureSeeds } from '@/lib/store';
import type { SettingSet, SettingEntry } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  await ensureSeeds();
  const sets = await readSettings();
  return Response.json({ ok: true, sets });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      name?: string;
      entries?: Omit<SettingEntry, 'id'>[];
    };
    const set: SettingSet = {
      id: newId(),
      name: body.name?.trim() || '未命名设定集',
      entries: (body.entries ?? []).map((e) => ({ ...e, id: newId() })),
      createdAt: Date.now(),
    };
    const all = await readSettings();
    all.push(set);
    await writeSettings(all);
    return Response.json({ ok: true, set });
  } catch (e) {
    console.error('[api/setting-sets]', e);
    return Response.json({ ok: false, code: 'SERVICE_UNAVAILABLE', message: '服务暂时不可用，请稍后重试。' }, { status: 500 });
  }
}
