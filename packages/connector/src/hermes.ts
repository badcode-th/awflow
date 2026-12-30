/** แชตของ Hermes อยู่ใน ~/.hermes/state.db อ่านอย่างเดียว */
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import { query } from "./sqlite";

export const HERMES_ID = /^\d{8}_\d{6}_[0-9a-f]+$/;
export const hermesDb = () => path.join(process.env.HERMES_HOME ?? path.join(homedir(), ".hermes"), "state.db");

/** เวลาที่แชตถูกเขียนล่าสุด คืน null เมื่อไม่มีแชตนี้ */
export function hermesUpdated(session: string): number | null {
  const [row] = query(hermesDb(), "select coalesce((select max(timestamp) from messages where session_id = s.id), s.started_at) as at from sessions s where s.id = ?", session);
  return row ? Number(row.at) * 1000 : null;
}

export function hermesSaid(session: string): { role: "user" | "assistant"; at: number; text: string }[] {
  const rows = query(hermesDb(), "select role, content, timestamp from messages where session_id = ? and role in ('user','assistant') order by timestamp desc, id desc limit 200", session).reverse();
  return rows.flatMap((row) => {
    const role = row.role as "user" | "assistant", text = typeof row.content === "string" ? row.content : "";
    // ข้อความที่ Hermes ใส่เองในชื่อ user ขึ้นต้นด้วยวงเล็บเหลี่ยม
    if (!text || (role === "user" && /^\[(IMPORTANT|ASYNC|System|Continuing)/.test(text))) return [];
    return [{ role, at: Number(row.timestamp) * 1000, text }];
  });
}

/** แชตที่ยังไม่จบ และมี hermes เปิดอยู่ในเทอร์มินัล ถือว่าอาจเปิดอยู่ คนบนเว็บกดให้ส่งเลยได้ */
export async function hermesOpen(session: string): Promise<boolean> {
  const [row] = query(hermesDb(), "select ended_at from sessions where id = ?", session);
  if (!row || row.ended_at !== null) return false;
  return new Promise((resolve) => execFile("ps", ["-axo", "tty=,command="], (error, out) =>
    resolve(!error && out.split("\n").some((line) => !/^\s*\?/.test(line) && /(^|[\s/])hermes(\s|$)/.test(line)))));
}
