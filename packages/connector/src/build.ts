import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function connectorBuild(): string | undefined {
  if (!import.meta.url.endsWith(".mjs")) return undefined;
  try { return createHash("sha256").update(readFileSync(fileURLToPath(import.meta.url))).digest("hex").slice(0, 12); } catch { return undefined; }
}
