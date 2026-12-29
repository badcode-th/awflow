import "server-only";
import { createHash } from "node:crypto";
import type { ImageSync } from "../../packages/connector/src/protocol";
import { HttpError } from "./http";
import { sql, tx, type Sql } from "./db";

const MAX_FILE = 2 * 1024 * 1024, MAX_FILES = 100;
export type ImageType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";
const validSha = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/i.test(value);
const validType = (value: unknown): value is ImageType => ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(value as string);
const validPath = (value: unknown) => {
  if (typeof value !== "string" || value.length > 500 || !value.startsWith("aidlc/") || value.includes("\0") || value.includes("\\")) return false;
  const parts = value.split("/");
  return parts.length >= 5 && parts[1] === "spaces" && parts[3] === "intents" && parts.every((part) => part && part !== ".." && !part.startsWith(".aidlc-")) && /\.(png|jpe?g|gif|webp)$/i.test(parts.at(-1)!);
};
const detected = (bytes: Buffer): ImageType | null => {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 6 && (bytes.subarray(0, 6).toString() === "GIF87a" || bytes.subarray(0, 6).toString() === "GIF89a")) return "image/gif";
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return null;
};
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const decode = (value: unknown) => {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length % 4) throw new HttpError(400, "ไฟล์รูปไม่ถูกต้อง");
  return Buffer.from(value, "base64");
};

export async function syncImages(projectId: string, image: ImageSync) {
  return tx(async (q) => {
    await q("select id from projects where id=$1 for update", [projectId]);
    if (!image || !Array.isArray(image.files) || image.files.length > MAX_FILES || !Number.isInteger(image.skipped) || image.skipped < 0 || !Array.isArray(image.bytes)) throw new HttpError(400, "รายการรูปไม่ถูกต้อง");
    const files = new Map<string, { sha: string; type: ImageType }>();
    for (const file of image.files) {
      if (!validPath(file?.path) || !validSha(file?.sha) || !validType(file?.type) || files.has(file.path)) throw new HttpError(400, "รายการรูปไม่ถูกต้อง");
      files.set(file.path, { sha: file.sha.toLowerCase(), type: file.type });
    }
    const payload = new Map<string, { sha: string; bytes: Buffer }>();
    for (const item of image.bytes) {
      if (!files.has(item?.path) || !validSha(item?.sha) || payload.has(item.path)) throw new HttpError(400, "ข้อมูลรูปไม่ถูกต้อง");
      const bytes = decode(item.bytes);
      if (bytes.length > MAX_FILE || hash(bytes) !== item.sha.toLowerCase() || hash(bytes) !== files.get(item.path)!.sha) throw new HttpError(400, "ข้อมูลรูปไม่ถูกต้อง");
      const type = detected(bytes);
      if (!type || type !== files.get(item.path)!.type) throw new HttpError(400, "ชนิดรูปไม่ถูกต้อง");
      payload.set(item.path, { sha: item.sha.toLowerCase(), bytes });
    }
    await q("delete from project_files where project_id=$1 and not (path=any($2::text[]))", [projectId, [...files.keys()]]);
    for (const [filePath, file] of files) {
      const current = await q<{ sha: string }>("select sha from project_files where project_id=$1 and path=$2", [projectId, filePath]);
      if (current[0]?.sha === file.sha) continue;
      const data = payload.get(filePath);
      if (data) {
        await q(`insert into project_files (project_id,path,sha,type,bytes) values ($1,$2,$3,$4,$5)
          on conflict (project_id,path) do update set sha=excluded.sha,type=excluded.type,bytes=excluded.bytes,created_at=now()`, [projectId, filePath, file.sha, file.type, data.bytes]);
        continue;
      }
      const [known] = await q<{ type: ImageType; bytes: Buffer }>("select type,bytes from project_files where project_id=$1 and sha=$2 limit 1", [projectId, file.sha]);
      if (known && known.type !== file.type) throw new HttpError(400, "ชนิดรูปไม่ถูกต้อง");
      if (known) await q(`insert into project_files (project_id,path,sha,type,bytes) values ($1,$2,$3,$4,$5)
        on conflict (project_id,path) do update set sha=excluded.sha,type=excluded.type,bytes=excluded.bytes,created_at=now()`, [projectId, filePath, file.sha, known.type, known.bytes]);
    }
    const present = await q<{ path: string; sha: string }>("select path,sha from project_files where project_id=$1 and path=any($2::text[])", [projectId, [...files.keys()]]);
    const have = new Map(present.map((row) => [row.path, row.sha]));
    return { need: [...files.keys()].filter((filePath) => have.get(filePath) !== files.get(filePath)!.sha) };
  });
}

export async function imagePaths(projectId: string, q: Sql = sql) {
  return q<{ path: string }>("select path from project_files where project_id=$1 order by path", [projectId]);
}
