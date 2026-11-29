// 上传原件与处理产物的落盘（格式调整/转换需要原始字节，光有解析文本不够）

import { promises as fs } from "fs";
import path from "path";
import { newId, readJSON, writeJSON } from "../store";

const UPLOAD_DIR = path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "uploads");
const OUTPUT_DIR = path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "outputs");
const META_FILE = "doc-outputs.json";

export type DocOutput = {
  id: string;
  name: string;
  mime: string;
  size: number;
  storedName: string;
  createdAt: number;
};

async function ensureDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
}

// ---------- 上传原件 ----------
export async function saveUploadBytes(id: string, fileName: string, buf: Buffer): Promise<string> {
  await ensureDir(UPLOAD_DIR);
  const ext = fileName.slice(fileName.lastIndexOf("."));
  const storedName = `${id}${ext}`;
  await fs.writeFile(path.join(/*turbopackIgnore: true*/ UPLOAD_DIR, storedName), buf);
  return storedName;
}

export async function readUploadBytes(storedName: string): Promise<Buffer> {
  return fs.readFile(path.join(/*turbopackIgnore: true*/ UPLOAD_DIR, storedName));
}

// ---------- 处理产物 ----------
export async function saveDocOutput(name: string, mime: string, buf: Buffer): Promise<DocOutput> {
  await ensureDir(OUTPUT_DIR);
  const id = newId();
  const storedName = `${id}__${name}`;
  await fs.writeFile(path.join(/*turbopackIgnore: true*/ OUTPUT_DIR, storedName), buf);

  const out: DocOutput = { id, name, mime, size: buf.length, storedName, createdAt: Date.now() };
  const all = await readJSON<DocOutput[]>(META_FILE, []);
  all.push(out);
  await writeJSON(META_FILE, all);
  return out;
}

export async function getDocOutput(id: string): Promise<DocOutput | null> {
  const all = await readJSON<DocOutput[]>(META_FILE, []);
  return all.find((o) => o.id === id) ?? null;
}

export async function readDocOutputBytes(out: DocOutput): Promise<Buffer> {
  return fs.readFile(path.join(/*turbopackIgnore: true*/ OUTPUT_DIR, out.storedName));
}
