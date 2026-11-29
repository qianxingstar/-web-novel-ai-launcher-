// 对话入口：写用户消息 → 意图识别 → 命中功能走 runFeature() 写 result_card，
// 未命中走闲聊回复（单会话固定 ID）—— 对应 technical_design.md §2/§7
// retry=true 表示由追问表单点击触发重跑：不重复写用户消息，直接执行。

import { readMessages, writeMessages, readFiles, readSettings, readTags, newId, ensureSeeds } from '@/lib/store';
import { runFeature } from '@/lib/features/engine';
import { classifyIntent } from '@/lib/features/classify';
import { buildChatMessages } from '@/lib/features/prompts';
import { pickChatFallback } from '@/lib/features/fallback';
import { llmText } from '@/lib/llm';
import { errMsg } from '@/lib/errors';
import {
  formatDocxBuffer,
  convertDocBuffer,
  DocOpError,
  DOC_MIME,
  extOfDoc,
} from '@/lib/doc/ops';
import { readUploadBytes, saveDocOutput } from '@/lib/doc/files-store';
import { parseFormatOptions, describeFormatOptions, parseTargetFormat } from '@/lib/doc/parseParams';
import type { Message, Feature, FeatureParams, ClarifyFormContent } from '@/lib/types';

export const dynamic = 'force-dynamic';

const CONV_ID = 'default';
const DOCX_MIME = DOC_MIME.docx;

type ChatBody = {
  text?: string;
  feature?: Feature | 'auto';
  fileIds?: string[];
  settingSetId?: string;
  retry?: boolean;
};

export async function POST(req: Request) {
  try {
    await ensureSeeds();
    const body = (await req.json()) as ChatBody;
    const text = (body.text ?? '').trim();

    // 解析文件文本
    const files = await readFiles();
    const fileRecs = (body.fileIds ?? [])
      .map((id) => files.find((f) => f.id === id))
      .filter((f): f is NonNullable<typeof f> => !!f);
    const effectiveText = [text, ...fileRecs.map((f) => f.text ?? '')].filter(Boolean).join('\n\n');

    const appended: Message[] = [];
    const appendMsg = async (m: Omit<Message, 'id' | 'createdAt'>): Promise<Message> => {
      const all = await readMessages();
      const full: Message = { ...m, id: newId(), createdAt: Date.now() };
      all.push(full);
      await writeMessages(all);
      appended.push(full);
      return full;
    };

    // 1. 用户消息（retry 时不重复写）
    if (!body.retry) {
      if (text) {
        await appendMsg({ conversationId: CONV_ID, role: 'user', type: 'text', content: text });
      } else if (fileRecs.length) {
        await appendMsg({
          conversationId: CONV_ID,
          role: 'user',
          type: 'text',
          content: `[上传了 ${fileRecs.length} 个文件]`,
        });
      }
      for (const f of fileRecs) {
        await appendMsg({
          conversationId: CONV_ID,
          role: 'user',
          type: 'file',
          content: { fileId: f.id, name: f.name, status: f.status, purpose: f.purpose },
        });
      }
    }

    // 2. 功能判定
    let feature: Feature | null =
      body.feature && body.feature !== 'auto' ? (body.feature as Feature) : null;
    if (!feature) {
      // 优先按用户输入判断意图：附件正文可能包含"格式"等词，会干扰判定
      const classified = classifyIntent(text || effectiveText);
      if (classified === 'clarify') {
        // >200 字未命中 → 追问表单
        await appendMsg({
          conversationId: CONV_ID,
          role: 'assistant',
          type: 'clarify_form',
          content: {
            reason: 'clarify_feature',
            options: [
              { label: '✍️ 文本修正润色', value: 'polish' },
              { label: '🔍 一致性检查', value: 'consistency' },
              { label: '✨ 去 AI 味润色', value: 'deai' },
            ],
            text: effectiveText,
          } satisfies ClarifyFormContent,
        });
        return Response.json({ ok: true, messages: appended });
      }
      if (classified === null) {
        // 闲聊：模型回复，失败走兜底话术
        let reply: string;
        try {
          reply = await llmText(buildChatMessages(effectiveText || '你好'));
        } catch {
          reply = pickChatFallback();
        }
        await appendMsg({ conversationId: CONV_ID, role: 'assistant', type: 'text', content: reply });
        return Response.json({ ok: true, messages: appended });
      }
      feature = classified;
    }

    // 文档处理：对话里直接执行（上传的原件字节已落盘）
    if (feature === 'format' || feature === 'convert') {
      const wants = feature === 'format' ? ['.docx'] : ['.docx', '.pdf'];
      const docFile = fileRecs.find((f) => f.storedName && wants.includes(extOfDoc(f.name)));

      if (!docFile) {
        await appendMsg({
          conversationId: CONV_ID,
          role: 'assistant',
          type: 'text',
          content:
            feature === 'format'
              ? '格式调整需要一份 .docx 文件。请点左下角 📎 上传 docx 后再发送（可顺便说明字体、字号、行距、对齐要求）。'
              : '文档转换需要一份 .docx 或 .pdf 文件。请点左下角 📎 上传后再发送（并说明要转成 PDF 还是 Word）。',
        });
        return Response.json({ ok: true, messages: appended });
      }

      const inputSummary = `[文件] ${docFile.name}`;
      try {
        const bytes = await readUploadBytes(docFile.storedName!);
        let outBuf: Buffer;
        let outName: string;
        let detail: string;
        let mime: string;

        if (feature === 'format') {
          const opts = parseFormatOptions(text);
          outBuf = await formatDocxBuffer(bytes, docFile.name, opts);
          outName = docFile.name.replace(/\.docx$/i, '_已调整.docx');
          detail = describeFormatOptions(opts);
          mime = DOCX_MIME;
        } else {
          const target = parseTargetFormat(text, extOfDoc(docFile.name));
          outBuf = await convertDocBuffer(bytes, docFile.name, target);
          outName = `${docFile.name.replace(/\.(docx|pdf)$/i, '')}_已转换.${target}`;
          detail = `${extOfDoc(docFile.name).slice(1)} → ${target}`;
          mime = DOC_MIME[target];
        }

        const saved = await saveDocOutput(outName, mime, outBuf);
        await appendMsg({
          conversationId: CONV_ID,
          role: 'assistant',
          type: 'result_card',
          content: {
            feature,
            inputSummary,
            docFile: {
              id: saved.id,
              name: saved.name,
              url: `/api/doc/download?id=${saved.id}`,
              size: saved.size,
              detail,
            },
          },
        });
      } catch (e) {
        const code = e instanceof DocOpError ? e.code : 'SERVICE_UNAVAILABLE';
        const message = e instanceof DocOpError ? e.message : errMsg(code);
        await appendMsg({
          conversationId: CONV_ID,
          role: 'assistant',
          type: 'result_card',
          content: { feature, inputSummary, errorCode: code, message },
        });
      }
      return Response.json({ ok: true, messages: appended });
    }

    // 3. 无文本 → 追问
    if (effectiveText.replace(/\s/g, '').length < 3) {
      await appendMsg({
        conversationId: CONV_ID,
        role: 'assistant',
        type: 'clarify_form',
        content: { reason: 'no_text' } satisfies ClarifyFormContent,
      });
      return Response.json({ ok: true, messages: appended });
    }

    // 4. consistency 参数检查：未选设定集 → 追问表单（列出可选设定集）
    if (feature === 'consistency') {
      const settings = await readSettings();
      const valid = body.settingSetId && settings.some((s) => s.id === body.settingSetId);
      if (!valid) {
        await appendMsg({
          conversationId: CONV_ID,
          role: 'assistant',
          type: 'clarify_form',
          content: {
            reason: 'no_setting',
            settingSets: settings.map((s) => ({ id: s.id, name: s.name })),
            text: effectiveText,
          } satisfies ClarifyFormContent,
        });
        return Response.json({ ok: true, messages: appended });
      }
    }

    // 5. 执行功能
    const params: FeatureParams = {};
    if (feature === 'consistency') {
      params.settingSetId = body.settingSetId;
      const tags = await readTags();
      params.audienceTag = tags[0]?.name ?? 'none';
    }
    const outcome = await runFeature({ feature, text: effectiveText, params });

    const inputSummary = text
      ? text.slice(0, 80)
      : fileRecs.length
        ? `[文件] ${fileRecs[0].name}`.slice(0, 80)
        : effectiveText.slice(0, 80);

    await appendMsg({
      conversationId: CONV_ID,
      role: 'assistant',
      type: 'result_card',
      content: outcome.ok
        ? { feature, inputSummary, result: outcome.data, degraded: outcome.degraded }
        : { feature, inputSummary, errorCode: outcome.code, message: outcome.message },
    });
    return Response.json({ ok: true, messages: appended });
  } catch (e) {
    console.error('[api/chat]', e);
    return Response.json(
      { ok: false, code: 'SERVICE_UNAVAILABLE', message: errMsg('SERVICE_UNAVAILABLE') },
      { status: 500 },
    );
  }
}
