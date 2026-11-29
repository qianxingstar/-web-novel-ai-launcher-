// 规则兜底引擎 —— 对应 technical_design.md §6.3 第③层
// 模型完全不可用时，用本地规则产出可用的降级结果（引擎会标记 degraded，前端展示提示横幅）。
// 逻辑迁移自 demo 的模拟引擎，纯函数、无 IO。

import type { PolishResult, ConsistencyResult, DeaiResult, SettingSet } from '../types';

// ---------- 文本修正润色 ----------
// 返回 null 表示文本逻辑严重断裂（POLISH_INCOHERENT）
export function rulePolish(text: string, strength: 'light' | 'standard'): PolishResult | null {
  const sentenceCount = (text.match(/[。！？.!?]/g) ?? []).length;
  const charCount = text.replace(/\s/g, '').length;
  if (sentenceCount === 0 && charCount > 30) return null;

  const changes: PolishResult['changes'] = [];
  let revised = text;

  // 口头禅清理
  const fillers = ['嗯，', '啊，', '那个，', '那个', '呃，', '就是说'];
  for (const f of fillers) {
    if (revised.includes(f)) {
      revised = revised.split(f).join('');
      changes.push({ type: '口头禅', original: f, fixed: '', reason: '删除无意义口语填充' });
    }
  }

  // 常见错字
  const typos: [string, string, string][] = [
    ['在见', '再见', '同音错别字'],
    ['觉的', '觉得', '结构助词误用'],
    ['以经', '已经', '同音错别字'],
    ['做用', '作用', '同音错别字'],
    ['在次', '再次', '同音错别字'],
    ['消遥', '逍遥', '形近错别字'],
    ['作天', '昨天', '同音错别字'],
  ];
  for (const [wrong, right, reason] of typos) {
    if (revised.includes(wrong)) {
      revised = revised.split(wrong).join(right);
      changes.push({ type: '错字', original: wrong, fixed: right, reason });
    }
  }

  // 中英文之间补标点
  revised = revised.replace(/([\u4e00-\u9fa5])([A-Za-z0-9])/g, '$1，$2');
  revised = revised.replace(/([A-Za-z0-9])([\u4e00-\u9fa5])/g, '$1，$2');

  if (strength === 'standard') {
    const oralToFormal: [RegExp, string, string][] = [
      [/挺好的/g, '相当不错', '口语转书面'],
      [/搞/g, '处理', '口语转书面'],
      [/牛逼/g, '出色', '粗口转书面'],
    ];
    for (const [re, formal, reason] of oralToFormal) {
      if (re.test(revised)) {
        revised = revised.replace(re, formal);
        changes.push({ type: '口语', original: re.source, fixed: formal, reason });
      }
    }
  }

  revised = revised.replace(/\s+/g, ' ').trim();

  if (changes.length === 0) {
    changes.push({ type: '格式规整', original: '（全文）', fixed: revised, reason: '统一标点与格式' });
  }
  return { revised, changes };
}

// ---------- 一致性检查 ----------
function extractSentence(text: string, keywords: string[]): string {
  const parts = text.split(/(?<=[。！？!?])/).map((s) => s.trim()).filter(Boolean);
  for (const kw of keywords) {
    const hit = parts.find((p) => p.includes(kw));
    if (hit) return hit.slice(0, 120);
  }
  for (const kw of keywords) {
    const idx = text.indexOf(kw);
    if (idx !== -1) return text.slice(Math.max(0, idx - 20), idx + kw.length + 20).trim();
  }
  return keywords[0];
}

export function ruleConsistency(
  text: string,
  set: SettingSet,
  audienceTag?: string,
): ConsistencyResult {
  const allContent = set.entries.map((e) => e.content).join('');
  const issues: ConsistencyResult['issues'] = [];

  // 规则①：左手 vs 设定集"右手持剑"（设定冲突）
  if (/左手/.test(text) && /右手持剑|右手持|右手.{0,10}剑/.test(allContent)) {
    issues.push({
      quote: extractSentence(text, ['左手']),
      reason:
        '与设定集冲突：设定集中明确记载主角"右手持剑"，此处却写"左手"，与既定设定不一致。建议统一改为"右手"。',
    });
  }

  // 规则②：武士刀 vs 上文/设定集的剑（上文语境冲突）
  if (/武士刀/.test(text)) {
    const hasSwordContext =
      /右手|长剑|青钢|青云|拔剑|持剑/.test(text) || /青云|右手持剑|青钢长剑/.test(allContent);
    if (hasSwordContext) {
      issues.push({
        quote: extractSentence(text, ['武士刀']),
        reason:
          '与上文及设定集冲突：上文中主角使用的是长剑（右手持剑），此处却写"武士刀"，兵器名称前后不一致，且武侠世界观下出现武士刀与时代背景不符。建议改为设定中的佩剑。',
      });
    }
  }

  // 规则③：受众毒点（依据受众标签）
  const tag = audienceTag && audienceTag !== 'none' ? audienceTag : null;
  if (/毒贩|放他一马|放走了|网开一面/.test(text) && tag) {
    issues.push({
      quote: extractSentence(text, ['放他一马', '放走了', '毒贩', '网开一面']),
      reason: `按受众标签「${tag}」的价值观规则检查：不得美化违法犯罪行为，主角对毒贩"放他一马"缺乏合理动机，构成价值观毒点。建议增加主角将毒贩缉拿归案或依法处置的情节，或补充这样做的合理动机。`,
    });
  }

  const checkedEntities: string[] = [];
  for (const entry of set.entries) {
    const title = entry.title.split('·').pop() ?? entry.title;
    if (title && text.includes(title)) checkedEntities.push(title);
  }
  if (checkedEntities.length === 0) checkedEntities.push('（未匹配到设定实体，已做全文规则扫描）');

  return { issues, checkedEntities };
}

// ---------- 去 AI 味 ----------
const AI_PHRASES = [
  '总而言之',
  '不可否认',
  '毫无疑问',
  '众所周知',
  '值得一提的是',
  '需要指出的是',
  '在这个充满挑战与机遇的世界里',
  '宛如一幅美丽的画卷',
  '不禁让人深思',
  '这无疑是',
  '综上所述',
  '由此可见',
  '不难发现',
  '令人印象深刻',
];

const STYLE_LABEL: Record<string, string> = {
  casual: '轻松吐槽',
  hotblood: '热血战斗',
  suspense: '悬疑冷峻',
  generic: '通用网文',
};

// 返回 'natural' 表示未检测到 AI 特征（DEAI_ALREADY_NATURAL）
export function ruleDeai(
  text: string,
  style: 'casual' | 'hotblood' | 'suspense' | 'generic',
): DeaiResult | 'natural' {
  const found: { phrase: string; index: number }[] = [];
  for (const phrase of AI_PHRASES) {
    let idx = text.indexOf(phrase);
    while (idx !== -1) {
      found.push({ phrase, index: idx });
      idx = text.indexOf(phrase, idx + phrase.length);
    }
  }

  const hasWebNovel = /猛地|蓦然|旋即|霎时|骤然|陡然|不禁|竟然|居然|咬牙|冷笑|怒喝/.test(text);
  if (found.length === 0 && hasWebNovel) return 'natural';

  const replaceMap: Record<string, Record<string, string>> = {
    casual: { 总而言之: '说穿了就是', 不可否认: '得承认', 毫无疑问: '那还用说', 众所周知: '大家都知道', 综上所述: '说白了', 由此可见: '一看就知道' },
    hotblood: { 总而言之: '事到如今', 不可否认: '没错！', 毫无疑问: '那是当然！', 众所周知: '江湖传言', 综上所述: '说到底', 由此可见: '足以说明' },
    suspense: { 总而言之: '说到底', 不可否认: '不得不说', 毫无疑问: '恐怕', 众所周知: '鲜为人知的是', 综上所述: '因此', 由此可见: '这说明' },
    generic: { 总而言之: '', 不可否认: '', 毫无疑问: '', 众所周知: '', 值得一提的是: '', 需要指出的是: '', 在这个充满挑战与机遇的世界里: '这天地之间', 宛如一幅美丽的画卷: '如同水墨一般', 综上所述: '', 由此可见: '可见', 不难发现: '细看之下' },
  };

  const map = replaceMap[style] ?? replaceMap.generic;
  let rewritten = text;
  const changes: DeaiResult['changes'] = [];
  for (const phrase of new Set(found.map((f) => f.phrase))) {
    const replacement = map[phrase];
    if (replacement !== undefined) {
      const before = rewritten;
      rewritten = rewritten.split(phrase).join(replacement);
      if (before !== rewritten) {
        changes.push({
          original: phrase,
          rewritten: replacement || '（删除）',
          reason: replacement ? `改为${STYLE_LABEL[style] ?? '通用'}风格表达` : '删除 AI 腔套话',
        });
      }
    }
  }
  rewritten = rewritten.replace(/\s+/g, ' ').trim();

  if (found.length === 0 && changes.length === 0) {
    return 'natural';
  }
  return { aiFeatures: found, rewritten, changes };
}

// ---------- 闲聊兜底 ----------
export const CHAT_FALLBACK_REPLIES = [
  '这个问题我需要更多信息～你是想让我帮你润色这段文字、检查设定一致性，还是去掉 AI 腔？',
  '好的，我已经收到了你的请求。可以在输入框上方的功能芯片里选择具体处理类型，或者直接用关键词描述（如「帮我润色」「检查设定冲突」等）。',
  '如果你有一段具体的网文文本，可以直接粘贴过来，我会自动识别需要的处理方式。',
];

export function pickChatFallback(): string {
  return CHAT_FALLBACK_REPLIES[Math.floor(Math.random() * CHAT_FALLBACK_REPLIES.length)];
}
