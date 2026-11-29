// GET 拉取 / POST 追加消息（单会话，含「发送结果到对话」）—— 对应 technical_design.md §7

import { readMessages, writeMessages, newId } from '@/lib/store';
import type { Message } from '@/lib/types';

export const dynamic = 'force-dynamic';

const CONV_ID = 'default';

export async function GET() {
  const all = await readMessages();
  const messages = all
    .filter((m) => m.conversationId === CONV_ID)
    .sort((a, b) => a.createdAt - b.createdAt);
  return Response.json({ ok: true, messages });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { role?: string; type?: string; content?: unknown };
    if (!body.type || !body.content) {
      return Response.json({ ok: false, code: 'SERVICE_UNAVAILABLE', message: '参数缺失' });
    }
    const all = await readMessages();
    const msg: Message = {
      id: newId(),
      conversationId: CONV_ID,
      role: body.role === 'user' ? 'user' : 'assistant',
      type: body.type as Message['type'],
      content: body.content as Message['content'],
      createdAt: Date.now(),
    };
    all.push(msg);
    await writeMessages(all);
    return Response.json({ ok: true, message: msg });
  } catch (e) {
    console.error('[api/messages]', e);
    return Response.json({ ok: false, code: 'SERVICE_UNAVAILABLE', message: '服务暂时不可用，请稍后重试。' }, { status: 500 });
  }
}
