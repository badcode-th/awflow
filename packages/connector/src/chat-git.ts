/** ผลของ git push และการเปิด MR หรือ PR ที่เห็นในแชตของ agent อ่านเฉพาะผลลัพธ์ของคำสั่ง ไม่อ่านข้อความที่คุยกัน */
import { open } from "node:fs/promises";
import { findChat } from "./chats";

export interface ChatPush { to: string; branch: string; from: string | null; sha: string | null; at: string | null }
export interface ChatRequest { url: string; number: number; branch: string | null; at: string | null }
export interface ChatGit { pushes: ChatPush[]; requests: ChatRequest[] }
interface State extends ChatGit { offset: number; rest: Buffer; creating: Set<string> }

const MAX = 200, CHUNK = 4 * 1024 * 1024;
const seen = new Map<string, State>();
const REQUEST = /https?:\/\/[^\s"'<>]+?\/(?:-\/merge_requests|pull)\/(\d+)/;

/** อ่านผลของ git push และข้อความที่ GitLab ตอบกลับมา */
export function readPush(text: string, at: string | null): ChatGit {
  const out: ChatGit = { pushes: [], requests: [] };
  let to: string | null = null, asked: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^remote:\s?/, "");
    const target = /^To (\S+)\s*$/.exec(line);
    if (target) { to = target[1]; continue; }
    const ref = to && /^\s+(?:\*\s+\[new branch\]|\+?\s*([0-9a-f]{7,64})\.{2,3}([0-9a-f]{7,64}))\s+\S+ -> (\S+)/.exec(line);
    if (ref) { out.pushes.push({ to: to!, branch: ref[3].replace(/^refs\/heads\//, ""), from: ref[1] ?? null, sha: ref[2] ?? null, at }); continue; }
    if (to && !/^\s/.test(line) && line) to = null;
    const view = /View merge request for (\S+?):\s*$/.exec(line);
    if (view) { asked = view[1]; continue; }
    const url = asked && REQUEST.exec(line);
    if (url) { out.requests.push({ url: url[0], number: Number(url[1]), branch: asked, at }); asked = null; }
  }
  return out;
}

interface Row { timestamp?: string; message?: { content?: unknown }; payload?: { type?: string; call_id?: string; arguments?: unknown; input?: unknown; output?: unknown } }
interface Part { type?: string; id?: string; tool_use_id?: string; input?: unknown; content?: unknown; text?: string }
const flat = (v: unknown): string => {
  if (Array.isArray(v)) return v.map((x: Part) => (typeof x?.text === "string" ? x.text : "")).join("\n");
  if (typeof v !== "string") return v && typeof v === "object" ? flat((v as { output?: unknown; content?: unknown }).output ?? (v as { content?: unknown }).content) : "";
  // Codex บางรุ่นห่อผลเป็น JSON อีกชั้น
  if (v.startsWith("{")) try { const o = (JSON.parse(v) as { output?: unknown }).output; if (typeof o === "string") return o; } catch { /* เป็นข้อความธรรมดา */ }
  return v;
};
const CREATE = /\b(?:gh\s+pr|glab\s+mr)\s+create\b/;
const headOf = (command: string) => /(?:--head|--source-branch|-H|-s)[=\s]+\\?["']?([\w./-]+)/.exec(command)?.[1].replace(/^.*:/, "") ?? null;

function take(s: State, line: string) {
  if (!/\/merge_requests\/|\/pull\/|->|(?:pr|mr)\s+create/.test(line)) return;
  let row: Row;
  try { row = JSON.parse(line); } catch { return; }
  const at = row.timestamp && !Number.isNaN(Date.parse(row.timestamp)) ? new Date(row.timestamp).toISOString() : null;
  const p = row.payload, uses: [string, string][] = [], results: [string, string][] = [];
  if (p?.call_id) (p.output === undefined ? uses : results).push([p.call_id, p.output === undefined ? JSON.stringify(p.arguments ?? p.input ?? "") : flat(p.output)]);
  else if (Array.isArray(row.message?.content)) for (const x of row.message.content as Part[]) {
    if (x?.type === "tool_use" && x.id) uses.push([x.id, JSON.stringify(x.input ?? "")]);
    if (x?.type === "tool_result" && x.tool_use_id) results.push([x.tool_use_id, flat(x.content)]);
  }
  for (const [id, command] of uses) if (CREATE.test(command)) s.creating.add(`${id}\0${headOf(command) ?? ""}`);
  for (const [id, text] of results) {
    const found = readPush(text, at), made = [...s.creating].find((x) => x.startsWith(`${id}\0`));
    if (made) {
      s.creating.delete(made);
      // คำสั่งสร้างพิมพ์ที่อยู่ของสิ่งที่สร้างไว้ท้ายสุด
      const url = text.split(/\r?\n/).map((l) => REQUEST.exec(l)).filter((m) => m !== null).at(-1);
      if (url && !found.requests.some((r) => r.url === url[0])) found.requests.push({ url: url[0], number: Number(url[1]), branch: made.split("\0")[1] || null, at });
    }
    s.pushes = [...s.pushes, ...found.pushes].slice(-MAX);
    s.requests = [...s.requests.filter((r) => !found.requests.some((x) => x.url === r.url && x.branch)), ...found.requests.filter((r) => r.branch || !s.requests.some((x) => x.url === r.url))].slice(-MAX);
  }
}

/** อ่านต่อจากที่อ่านไว้ แชตยาวจึงอ่านทั้งไฟล์แค่ครั้งแรก */
export async function chatGit(session: string): Promise<ChatGit> {
  const chat = await findChat(session);
  if (!chat) return { pushes: [], requests: [] };
  let s = seen.get(chat.file);
  try {
    const handle = await open(chat.file, "r");
    try {
      const size = (await handle.stat()).size;
      if (!s || size < s.offset) seen.set(chat.file, s = { offset: 0, rest: Buffer.alloc(0), creating: new Set(), pushes: [], requests: [] });
      while (s.offset < size) {
        const buffer = Buffer.alloc(Math.min(CHUNK, size - s.offset)), { bytesRead } = await handle.read(buffer, 0, buffer.length, s.offset);
        if (!bytesRead) break;
        s.offset += bytesRead;
        const all = Buffer.concat([s.rest, buffer.subarray(0, bytesRead)]), end = all.lastIndexOf(10);
        s.rest = Buffer.from(all.subarray(end + 1));
        if (end >= 0) for (const line of all.subarray(0, end).toString("utf8").split("\n")) take(s, line);
      }
    } finally { await handle.close(); }
  } catch { /* ไฟล์หายหรืออ่านไม่ได้ ใช้เท่าที่อ่านไว้ */ }
  return { pushes: s?.pushes ?? [], requests: s?.requests ?? [] };
}
