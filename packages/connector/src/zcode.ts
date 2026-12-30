/** แชตของ ZCode อยู่ในฐานข้อมูลเดียวกันทั้งหมด อ่านอย่างเดียว และหาคำสั่งของ ZCode บนเครื่อง */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { query } from "./sqlite";

export const zcodeDb = () => process.env.AWFLOW_ZCODE_DB ?? path.join(homedir(), ".zcode", "cli", "db", "db.sqlite");
const APP = "/Applications/ZCode.app/Contents/Resources/glm/zcode.cjs";

type Row = Record<string, unknown>;

/** เวลาที่แชตถูกเขียนล่าสุด คืน null เมื่อไม่มีแชตนี้ */
export function zcodeUpdated(session: string): number | null {
  const [row] = query(zcodeDb(), "select time_updated as at from session where id = ?", session);
  return row ? Number(row.at) : null;
}

export function zcodeSaid(session: string): { role: "user" | "assistant"; at: number; text: string }[] {
  const rows = query(zcodeDb(), "select m.data as message, p.data as part, p.time_created as at from part p join message m on m.id = p.message_id where p.session_id = ? order by p.time_created desc limit 200", session).reverse();
  return rows.flatMap((row) => {
    try {
      const role = (JSON.parse(String(row.message)) as Row).role, part = JSON.parse(String(row.part)) as Row;
      if ((role !== "user" && role !== "assistant") || part.type !== "text" || typeof part.text !== "string") return [];
      if (role === "user" && /^\s*<system-reminder>/.test(part.text)) return [];
      return [{ role, at: Number(row.at), text: part.text }];
    } catch { return []; }
  });
}

/** บอกไม่ได้ว่าหน้าต่างไหนเปิดแชตไหนอยู่ ถ้า ZCode เปิดอยู่จึงรอก่อน คนบนเว็บกดให้ส่งเลยได้ */
export async function zcodeRunning(): Promise<boolean> {
  for (const name of ["ZCode", "zcode-cli"]) {
    if (await new Promise<boolean>((resolve) => execFile("pgrep", ["-x", name], (error) => resolve(!error)))) return true;
  }
  return false;
}

/** คำสั่งที่ใช้เรียก ZCode ตัวที่มากับแอปเป็นไฟล์ .cjs ต้องรันด้วย node */
export function zcodeCommand(onPath: boolean): { command: string; args: string[] } | null {
  const chosen = process.env.AWFLOW_ZCODE ?? (onPath ? "zcode" : existsSync(APP) ? APP : null);
  if (!chosen) return null;
  return chosen.endsWith(".cjs") ? { command: process.execPath, args: [chosen] } : { command: chosen, args: [] };
}
