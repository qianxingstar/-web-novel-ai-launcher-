// 三份功能提示词 + 闲聊提示词 builder —— 对应 technical_design.md §5.2

import type { ChatMsg } from '../llm';
import type { SettingEntry } from '../types';

export const SYS_JSON =
  '你是网文创作辅助引擎。严格只输出一个 JSON 对象，不要输出任何解释、markdown 代码块标记或多余文字。';

// 受众规则常量表（内置标签命中常量；自定义标签仅注入名称）
const AUDIENCE_RULES: Record<string, string[]> = {
  cn_mainstream: ['不得美化违法犯罪行为', '主角行为需有合理动机', '避免无差别暴力描写'],
  teen: ['避免血腥细节', '避免成瘾性物质描写'],
};

function audienceRuleText(tag: string): string {
  if (/大陆主流|主流/.test(tag)) {
    return `受众标签「${tag}」规则：\n${AUDIENCE_RULES.cn_mainstream.map((r) => `- ${r}`).join('\n')}`;
  }
  if (/青少年|teen/i.test(tag)) {
    return `受众标签「${tag}」规则：\n${AUDIENCE_RULES.teen.map((r) => `- ${r}`).join('\n')}`;
  }
  return `受众标签「${tag}」：请按该受众群体的通用价值观常识检查内容适宜性。`;
}

// ---------- 文本修正润色 ----------
export function buildPolishMessages(
  text: string,
  strength: 'light' | 'standard',
): ChatMsg[] {
  const requirement =
    strength === 'standard'
      ? '3. 在不改变原意的前提下，把口语表达转为书面表达；'
      : '3. 只做纠错与标点，不改变表达风格；';
  return [
    { role: 'system', content: SYS_JSON },
    {
      role: 'user',
      content: `请对以下文本做修正润色。要求：
1. 删除"嗯、啊、那个"等无意义口头禅与重复词；
2. 结合上下文修正同音错别字、方言错字，补全标点，修复明显语病；
${requirement}
若文本逻辑严重断裂无法完成，输出 {"failed": true}。
只输出 JSON（下方示例仅演示结构，你必须输出针对【待处理文本】的真实处理结果，禁止照抄示例内容）：
{"revised":"<把待处理文本完整修订后填入这里>","changes":[{"type":"错字","original":"<待处理文本中的原句片段>","fixed":"<修正后片段>","reason":"<修改原因>"}]}

【待处理文本】
${text}`,
    },
  ];
}

// ---------- 世界观一致性检查 ----------
export function buildConsistencyMessages(
  text: string,
  entries: SettingEntry[],
  audienceTag?: string,
): ChatMsg[] {
  const settingBlock = entries
    .map((e) => `【${e.title}】${e.content}`)
    .join('\n');
  const audienceBlock = audienceTag && audienceTag !== 'none' ? `\n${audienceRuleText(audienceTag)}` : '';
  return [
    { role: 'system', content: SYS_JSON },
    {
      role: 'user',
      content: `请对正文做世界观设定一致性检查${audienceTag && audienceTag !== 'none' ? '与受众价值观（毒点）检查' : ''}。

【设定集】
${settingBlock}
${audienceBlock}
【检查要求】
- 将正文与设定集逐条比对，输出逻辑冲突；同时结合正文上文语境检查前后矛盾（如上文中说右手拿剑，出错段落写武士刀）。
- 只有“事实性矛盾”才算 issue：年龄、性别、武器、身份、门派、地点等设定项在正文与设定集之间互相排斥。设定集未收录的信息、细节不够详细、“建议补充更多描写”这类内容一律不算冲突。
- 若正文与设定一致，或设定集根本未覆盖该信息，issues 必须为空数组，不得为了凑数而输出问题。
- issues 为空数组表示未检测到冲突。
- 每条 issue 的 quote 引用问题原文（尽量为完整句子）；reason 先写依据（设定集条目 / 受众规则 / 上文语境），再说明冲突点，最后给出修改建议。
- checkedEntities 列出正文中涉及并已核对的设定实体名。

只输出 JSON（下方示例仅演示结构，你必须输出针对【正文】的真实检查结果，禁止照抄示例内容）：
{"issues":[{"quote":"<从正文中原样引用的问题句子>","reason":"<依据（设定集条目/受众规则/上文语境）+ 冲突说明 + 修改建议>"}],"checkedEntities":["<正文中已核对的实体名>"]}

【正文】
${text}`,
    },
  ];
}

// ---------- 去 AI 味润色 ----------
const STYLE_DESC: Record<string, string> = {
  casual: '轻松吐槽：多用短句、口语化、带一点调侃语气',
  hotblood: '热血战斗：节奏快、动词有力、情绪饱满',
  suspense: '悬疑冷峻：冷静克制、留白多、信息逐步释放',
  generic: '通用网文：自然流畅、短句为主、口语化表达',
};

export function buildDeaiMessages(
  text: string,
  style: 'casual' | 'hotblood' | 'suspense' | 'generic',
): ChatMsg[] {
  return [
    { role: 'system', content: SYS_JSON },
    {
      role: 'user',
      content: `请对以下文本做"去 AI 味"润色。要求：
1. 识别 AI 高频词与句式（如"总而言之""不可否认""宛如一幅美丽的画卷""毫无疑问"等）；
2. 保留核心剧情与原意，改为短句、具体动作、口语化表达；
3. 目标文风：${STYLE_DESC[style] ?? STYLE_DESC.generic}；
4. 若未发现明显 AI 特征，aiFeatures 返回空数组并把原文轻度润顺后作为 rewritten。

只输出 JSON（下方示例仅演示结构，你必须输出针对【待处理文本】的真实处理结果，禁止照抄示例内容）：
{"aiFeatures":[{"phrase":"<待处理文本中出现的AI高频词>","index":0}],"rewritten":"<重写后的完整文本>","changes":[{"original":"<待处理文本中的原句片段>","rewritten":"<重写后片段>","reason":"<修改原因>"}]}

【待处理文本】
${text}`,
    },
  ];
}

// ---------- 闲聊 ----------
export function buildChatMessages(text: string): ChatMsg[] {
  return [
    {
      role: 'system',
      content:
        '你是"网文创作助手"。用简体中文简短友好地回复作者。你可以做三件事：文本修正润色、世界观设定一致性检查、去AI味润色。若作者的问题与创作无关，礼貌引导回创作话题。不要输出 JSON。',
    },
    { role: 'user', content: text },
  ];
}
