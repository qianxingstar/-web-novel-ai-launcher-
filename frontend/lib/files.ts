// 文件解析 —— 对应 technical_design.md §9
// 覆盖 txt/md/docx/pdf/json 五种格式；mammoth（docx）+ unpdf（pdf）

export const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
export const MAX_FILE_COUNT = 5;
const ALLOWED_EXT = ['.txt', '.md', '.docx', '.pdf', '.json'];

export function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i === -1 ? '' : name.slice(i).toLowerCase();
}

// 抛出带 code 的错误，由路由转为 { ok:false, code, message }
export function codedError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

export function validateFileMeta(name: string, size: number): void {
  if (!ALLOWED_EXT.includes(extOf(name))) {
    throw codedError('FILE_UNSUPPORTED', '暂不支持该格式，请使用 txt、md、docx、pdf 或 json。');
  }
  if (size > MAX_FILE_SIZE) {
    throw codedError('FILE_TOO_LARGE', '单文件不超过10MB，单次最多5个文件。');
  }
}

export async function extractText(name: string, buf: Buffer): Promise<string> {
  const ext = extOf(name);
  try {
    if (ext === '.docx') {
      const mammoth = await import('mammoth');
      const { value } = await mammoth.extractRawText({ buffer: buf });
      return value;
    }
    if (ext === '.pdf') {
      const { extractText, getDocumentProxy } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(buf));
      const { text } = await extractText(pdf, { mergePages: true });
      return text;
    }
    // txt / md / json 直接按 utf-8 读
    return buf.toString('utf-8');
  } catch {
    throw codedError('FILE_PARSE_FAILED', '文件解析失败，请检查格式或改为粘贴文本。');
  }
}
