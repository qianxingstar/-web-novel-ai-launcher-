// 工作台三功能共用动态路由：直接透传参数给 runFeature() —— 对应 technical_design.md §7

import { runFeature } from '@/lib/features/engine';
import { errMsg } from '@/lib/errors';
import type { Feature, FeatureParams } from '@/lib/types';

export const dynamic = 'force-dynamic';

const FEATURES: Feature[] = ['polish', 'consistency', 'deai'];

export async function POST(req: Request, ctx: { params: Promise<{ feature: string }> }) {
  try {
    const { feature } = await ctx.params;
    if (!FEATURES.includes(feature as Feature)) {
      return Response.json({ ok: false, code: 'SERVICE_UNAVAILABLE', message: '未知功能' }, { status: 404 });
    }
    const body = (await req.json()) as { text?: string; fileIds?: string[]; params?: FeatureParams };
    const outcome = await runFeature({
      feature: feature as Feature,
      text: body.text,
      fileIds: body.fileIds,
      params: body.params,
    });
    // 统一契约：业务异常也走 200 + { ok:false, code, message }
    return Response.json(outcome);
  } catch (e) {
    console.error('[api/features]', e);
    return Response.json(
      { ok: false, code: 'SERVICE_UNAVAILABLE', message: errMsg('SERVICE_UNAVAILABLE') },
      { status: 500 },
    );
  }
}
