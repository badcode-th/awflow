/** หาแชตเดิมบนเครื่อง ทั้งของ Claude Code และ Codex อ่านอย่างเดียว */
import { execFile } from "node:child_process";
import { open, readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { HERMES_ID, hermesDb, hermesOpen, hermesSaid, hermesUpdated } from "./hermes";
import { zcodeDb, zcodeRunning, zcodeSaid, zcodeUpdated } from "./zcode";

export type Agent = "claude" | "codex" | "zcode" | "hermes";
export interface Chat { agent: Agent; file: string }
export interface Said { role: "user" | "assistant"; at: number; text: string }

const claudeDir = () => path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(homedir(), ".claude"), "projects");
const codexDir = () => path.join(process.env.CODEX_HOME ?? path.join(homedir(), ".codex"), "sessions");
const list = (dir: string) => readdir(dir).catch(() => [] as string[]);
const found = new Map<string, Chat>();

export async function findChat(session: string): Promise<Chat | null> {
  if (!/^[\w-]+$/.test(session)) return null;
  const key = `${claudeDir()}\0${codexDir()}\0${session}`, known = found.get(key);
  if (known && await stat(known.file).catch(() => null)) return known;
  const chat = await search(session);
  if (chat) found.set(key, chat); else found.delete(key);
  return chat;
}
async function search(session: string): Promise<Chat | null> {
  if (HERMES_ID.test(session)) return hermesUpdated(session) === null ? null : { agent: "hermes", file: hermesDb() };
  if (session.startsWith("sess_")) return zcodeUpdated(session) === null ? null : { agent: "zcode", file: zcodeDb() };
  for (const dir of await list(claudeDir())) {
    const file = path.join(claudeDir(), dir, `${session}.jsonl`);
    if (await stat(file).catch(() => null)) return { agent: "claude", file };
  }
  // Codex เก็บเป็น ปี/เดือน/วัน ชื่อไฟล์ลงท้ายด้วยรหัสแชต
  for (const y of (await list(codexDir())).sort().reverse()) for (const m of (await list(path.join(codexDir(), y))).sort().reverse()) for (const d of (await list(path.join(codexDir(), y, m))).sort().reverse()) {
    const dir = path.join(codexDir(), y, m, d), name = (await list(dir)).find((x) => x.endsWith(`-${session}.jsonl`));
    if (name) return { agent: "codex", file: path.join(dir, name) };
  }
  return null;
}

/**
 * หน้าต่างแชตนี้ยังเปิดอยู่ไหม อ่านไม่ได้ถือว่าไม่เปิด
 * Claude Code จดรายการแชตที่เปิดไว้เอง ส่วน Codex ดูจากโปรแกรมที่ยังถือไฟล์แชตไว้ (ใช้ lsof จึงเช็กไม่ได้บน Windows)
 */
export async function chatOpen(session: string): Promise<boolean> {
  const chat = await findChat(session);
  if (chat?.agent === "codex") return held(chat.file);
  if (chat?.agent === "zcode") return zcodeRunning();
  if (chat?.agent === "hermes") return hermesOpen(session);
  const dir = path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(homedir(), ".claude"), "sessions");
  for (const name of await list(dir)) if (name.endsWith(".json")) try {
    const s = JSON.parse(await readFile(path.join(dir, name), "utf8")) as { sessionId?: string; kind?: string; pid?: number };
    if (s.sessionId === session && s.kind === "interactive" && s.pid && alive(s.pid)) return true;
  } catch { /* ไฟล์กำลังถูกเขียนหรือถูกลบ */ }
  return false;
}
// งานที่ทำเบื้องหลังอาจไม่มี /usr/sbin ใน PATH จึงลองที่อยู่เต็มด้วย lsof จบด้วยรหัส 1 เมื่อไม่มีใครเปิดไฟล์
async function held(file: string): Promise<boolean> {
  for (const command of ["lsof", "/usr/sbin/lsof"]) {
    const found = await new Promise<boolean | null>((resolve) => execFile(command, ["-t", "--", file], { timeout: 10_000 }, (error, out) =>
      resolve((error as NodeJS.ErrnoException | null)?.code === "ENOENT" ? null : out.trim() !== "")));
    if (found !== null) return found;
  }
  return false;
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; } };

/** ข้อความช่วงท้ายของแชต ไม่รวมแชตย่อยและข้อความที่โปรแกรมใส่เอง */
export async function said(session: string): Promise<Said[]> {
  const chat = await findChat(session);
  if (!chat) return [];
  const out: Said[] = [];
  if (chat.agent === "zcode") return zcodeSaid(session);
  if (chat.agent === "hermes") return hermesSaid(session);
  for (const line of (await readTail(chat.file)).split("\n")) try {
    const s = (chat.agent === "claude" ? fromClaude : fromCodex)(JSON.parse(line));
    if (s) out.push(s);
  } catch { /* บรรทัดที่เขียนไม่เสร็จ อ่านใหม่รอบหน้า */ }
  return out;
}
interface Part { type?: string; text?: string }
const textOf = (content: unknown, type: string) => (Array.isArray(content) ? (content as Part[]).filter((x) => x?.type === type && typeof x.text === "string").map((x) => x.text).join("\n") : typeof content === "string" ? content : "");
function fromClaude(row: { isSidechain?: boolean; type?: string; timestamp?: string; created_at?: string; message?: { role?: string; content?: unknown } }): Said | null {
  if (row.isSidechain || (row.type !== "user" && row.type !== "assistant") || (row.type === "user" && row.message?.role !== "user")) return null;
  return { role: row.type, at: Date.parse(row.timestamp ?? row.created_at ?? ""), text: textOf(row.message?.content, "text") };
}
function fromCodex(row: { type?: string; timestamp?: string; payload?: { type?: string; role?: string; content?: unknown } }): Said | null {
  const p = row.payload;
  if (row.type !== "response_item" || p?.type !== "message" || (p.role !== "user" && p.role !== "assistant")) return null;
  const text = textOf(p.content, p.role === "user" ? "input_text" : "output_text");
  // Codex ใส่ข้อมูลเครื่องและคำสั่งโปรเจกต์ในชื่อ user ด้วย
  if (p.role === "user" && /^\s*(<[a-z_]+>|# AGENTS\.md)/i.test(text)) return null;
  return { role: p.role, at: Date.parse(row.timestamp ?? ""), text };
}

async function readTail(file: string): Promise<string> {
  try {
    const handle = await open(file, "r");
    try {
      const size = (await handle.stat()).size, start = Math.max(0, size - 1024 * 1024), buffer = Buffer.alloc(size - start);
      let offset = 0;
      while (offset < buffer.length) {
        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, start + offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      return buffer.subarray(0, offset).toString("utf8");
    } finally { await handle.close(); }
  } catch { return ""; }
}
