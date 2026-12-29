import "server-only";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

let cached: { mtimeMs: number; build: string } | null = null;

export function expectedConnectorBuild(): string | null {
  const file = path.join(process.cwd(), "public", "connector.mjs");
  try {
    const mtimeMs = statSync(file).mtimeMs;
    if (cached?.mtimeMs === mtimeMs) return cached.build;
    const build = createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 12);
    cached = { mtimeMs, build };
    return build;
  } catch {
    cached = null;
    return null;
  }
}

/** เครื่องที่เคยติดต่อแล้วแต่ใช้ตัวเชื่อมคนละฉบับกับที่เว็บแจก */
export const outdated = (m: { last_seen_at: Date | string | null; connector_build: string | null }, expected = expectedConnectorBuild()) =>
  expected !== null && m.last_seen_at !== null && m.connector_build !== expected;
