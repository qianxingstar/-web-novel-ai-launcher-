// 错误码 ↔ 文案映射（唯一文案来源）—— 对应 technical_design.md §10

export const ERRORS: Record<string, string> = {
  POLISH_TEXT_TOO_SHORT: '有效文本内容过少，请补充。',
  POLISH_INCOHERENT: '文本逻辑严重断裂，无法完成润色，建议重新输入。',
  EMPTY_INPUT: '请输入需要处理的文本。',
  TEXT_TOO_LONG: '文本超过 3000 字上限，请分段处理。',
  CONSISTENCY_NO_SETTING_LIB: '未检测到设定库资料，请先录入人物卡或设定集再进行比对。',
  CONSISTENCY_NO_AUDIENCE: '未选择受众标签，将仅执行设定逻辑检查。',
  CONSISTENCY_PASSED: '未检测到逻辑冲突与受众毒点，一致性检查通过。',
  DEAI_ALREADY_NATURAL: '文本自然度较高，无需大幅润色。',
  DEAI_TEXT_TOO_SHORT: '有效文本内容过少，请补充。',
  FILE_UNSUPPORTED: '暂不支持该格式，请使用 txt、md、docx、pdf 或 json。',
  FILE_TOO_LARGE: '单文件不超过10MB，单次最多5个文件。',
  FILE_PARSE_FAILED: '文件解析失败，请检查格式或改为粘贴文本。',
  FORMAT_FAILED: '文档格式调整失败，请检查文件后重试。',
  CONVERT_FAILED: '文档转换失败，请检查文件后重试。',
  CONVERT_TIMEOUT: '转换超时（120秒），文档可能包含复杂排版。',
  SERVICE_UNAVAILABLE: '服务暂时不可用，请稍后重试。',
  MODEL_DEGRADED: '模型暂不可用，已保留你的输入，请稍后重试。',
  CLARIFY_NEED_TEXT: '请粘贴需要处理的文本。',
  CLARIFY_NEED_FEATURE: '需要我做哪项处理？',
};

export function errMsg(code: string): string {
  return ERRORS[code] ?? ERRORS.SERVICE_UNAVAILABLE;
}
