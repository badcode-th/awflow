import { createHash } from "node:crypto";
import { RootFs } from "../../reader/src/index";
import type { ImageBytes, ImageFile, ImageSync } from "./protocol";

export const IMAGE_MAX_FILE = 2 * 1024 * 1024;
export const IMAGE_MAX_FILES = 100;
export const IMAGE_BATCH_BYTES = 6 * 1024 * 1024;

export interface ImageCacheEntry { size: number; mtimeMs: number; sha: string; type: ImageFile["type"] }
export type ImageCache = Map<string, ImageCacheEntry>;
export interface ImageScan { files: ImageFile[]; skipped: number }

const typeOf = (bytes: Buffer): ImageFile["type"] | null => {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 6 && (bytes.subarray(0, 6).toString() === "GIF87a" || bytes.subarray(0, 6).toString() === "GIF89a")) return "image/gif";
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return null;
};
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const imageName = (rel: string) => /\.(png|jpe?g|gif|webp)$/i.test(rel);
const hidden = (parts: string[]) => parts.some((part) => part.startsWith(".aidlc-"));
const inRecord = (parts: string[]) => parts[0] === "aidlc" && parts[1] === "spaces" && parts[3] === "intents" && parts.length >= 5;

export async function scanImages(root: string, cache: ImageCache = new Map()): Promise<ImageScan> {
  const fs = new RootFs(root), files: ImageFile[] = [];
  let skipped = 0;
  const visit = async (dir: string, parts: string[]): Promise<void> => {
    for (const entry of (await fs.list(dir)).toSorted((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isSymlink) { skipped++; continue; }
      const nextParts = [...parts, entry.name];
      if (hidden(nextParts)) continue;
      const next = `${dir}/${entry.name}`;
      if (entry.isDir) { await visit(next, nextParts); continue; }
      if (!entry.isFile || !inRecord(nextParts) || !imageName(entry.name)) continue;
      if (files.length >= IMAGE_MAX_FILES) { skipped++; continue; }
      const st = await fs.stat(next);
      if (!st || !st.isFile || st.size > IMAGE_MAX_FILE) { skipped++; continue; }
      const old = cache.get(next);
      let item = old && old.size === st.size && old.mtimeMs === st.mtimeMs ? old : null;
      if (!item) {
        const read = await fs.readBytes(next, IMAGE_MAX_FILE + 1);
        if (read.truncated) { skipped++; continue; }
        const type = typeOf(read.bytes);
        if (!type) { skipped++; continue; }
        item = { size: read.size, mtimeMs: read.mtimeMs, sha: sha256(read.bytes), type };
        cache.set(next, item);
      }
      files.push({ path: next, sha: item.sha, mtime: new Date(st.mtimeMs).toISOString(), type: item.type });
    }
  };
  await visit("aidlc", ["aidlc"]);
  const live = new Set(files.map((file) => file.path));
  for (const path of cache.keys()) if (!live.has(path)) cache.delete(path);
  return { files, skipped };
}

/** อ่านเฉพาะภาพที่เว็บขอ ไฟล์ที่เปลี่ยนไประหว่างนั้นรอรอบหน้า */
export async function imageBatch(root: string, scan: ImageScan, requested: Iterable<string>): Promise<ImageSync> {
  const fs = new RootFs(root), wanted = new Set(requested), bytes: ImageBytes[] = [];
  let size = 0;
  for (const { path, sha } of scan.files) {
    if (!wanted.has(path)) continue;
    const read = await fs.readBytes(path, IMAGE_MAX_FILE + 1).catch(() => null);
    if (!read || read.truncated || sha256(read.bytes) !== sha) continue;
    const file = { path, sha, bytes: read.bytes.toString("base64") };
    const next = Buffer.byteLength(JSON.stringify(file), "utf8");
    if (bytes.length && size + next > IMAGE_BATCH_BYTES) break;
    size += next; bytes.push(file);
  }
  return { files: scan.files, skipped: scan.skipped, bytes };
}
