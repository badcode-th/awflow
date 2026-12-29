import { createHash } from "node:crypto";
import { RootFs } from "../../reader/src/index";
import type { WikiFile, WikiSync, WikiText } from "./protocol";
import { redact } from "./redact";

export const WIKI_MAX_FILE = 512 * 1024;
export const WIKI_MAX_FILES = 2000;
export const WIKI_MAX_TOTAL = 20 * 1024 * 1024;
export const WIKI_BATCH_BYTES = 2 * 1024 * 1024;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export interface WikiCacheEntry {
  size: number;
  mtimeMs: number;
  sha: string;
  text: string;
}
export type WikiCache = Map<string, WikiCacheEntry>;

export interface WikiScan extends WikiSync {
  cache: WikiCache;
}

const hidden = (parts: string[]) => parts.some((part) => part.startsWith("."));
const auditRecord = (parts: string[]) => {
  for (let i = 1; i + 2 < parts.length; i++) {
    if (parts[i] === "intents" && parts[i + 1] && parts[i + 2] === "audit") return true;
  }
  return false;
};

async function markdownFiles(fs: RootFs): Promise<{ found: string[]; skipped: number }> {
  const found: string[] = [];
  let skipped = 0;
  const visit = async (dir: string, parts: string[]): Promise<void> => {
    for (const entry of (await fs.list(dir)).toSorted((a, b) => a.name.localeCompare(b.name))) {
      const nextParts = [...parts, entry.name];
      if (hidden(nextParts) || auditRecord(nextParts)) continue;
      const next = `${dir}/${entry.name}`;
      if (entry.isDir) await visit(next, nextParts);
      else if (entry.isFile && entry.name.endsWith(".md")) {
        // ชื่อที่เซิร์ฟเวอร์ไม่รับ ถ้าส่งไปจะทำให้ทั้งรายการถูกปฏิเสธ
        if (next.length > 500 || /[\\\0]/.test(next)) skipped++;
        else found.push(next);
      }
    }
  };
  await visit("aidlc", ["aidlc"]);
  return { found, skipped };
}

/** Read only bounded markdown files below aidlc/. The cache is intentionally caller-owned. */
export async function scanWiki(root: string, cache: WikiCache = new Map()): Promise<WikiScan> {
  const fs = new RootFs(root);
  const files: WikiFile[] = [];
  const texts = new Map<string, WikiText>();
  let skipped = 0, total = 0;
  const candidates = await markdownFiles(fs);
  skipped += candidates.skipped;
  for (const path of candidates.found) {
    const st = await fs.stat(path);
    if (!st || !st.isFile) { skipped++; continue; }
    if (files.length >= WIKI_MAX_FILES || st.size > WIKI_MAX_FILE || total + st.size > WIKI_MAX_TOTAL) {
      skipped++;
      continue;
    }
    total += st.size;
    const old = cache.get(path);
    let entry = old && old.size === st.size && old.mtimeMs === st.mtimeMs ? old : null;
    if (!entry) {
      const read = await fs.readText(path, WIKI_MAX_FILE);
      if (read.truncated) { skipped++; total -= st.size; continue; }
      const text = redact(read.text.replaceAll("\0", ""));
      entry = { size: st.size, mtimeMs: st.mtimeMs, sha: sha256(text), text };
      cache.set(path, entry);
    }
    const file = { path, sha: entry.sha, mtime: new Date(st.mtimeMs).toISOString() };
    files.push(file);
    texts.set(path, { path, sha: entry.sha, text: entry.text });
  }
  const live = new Set(files.map((file) => file.path));
  for (const path of cache.keys()) if (!live.has(path)) cache.delete(path);
  return { files, skipped, texts: [...texts.values()], cache };
}

/** One batch of requested texts. The first always goes, or a single big file would block the rest forever. */
export function wikiBatch(scan: WikiScan, requested: Iterable<string>): WikiSync {
  const wanted = new Set(requested), texts: WikiText[] = [];
  let bytes = 0;
  if (wanted.size) for (const text of scan.texts) {
    if (!wanted.has(text.path)) continue;
    bytes += Buffer.byteLength(JSON.stringify(text), "utf8");
    if (texts.length && bytes > WIKI_BATCH_BYTES) break;
    texts.push(text);
  }
  return { files: scan.files, skipped: scan.skipped, texts };
}
