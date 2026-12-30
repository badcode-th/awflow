/** อ่านฐานข้อมูลแชตของ agent อย่างเดียว node:sqlite มีตั้งแต่ Node 22 เครื่องที่ไม่มีจะถือว่าหาแชตไม่เจอ */
import { existsSync } from "node:fs";

type Row = Record<string, unknown>;
type Db = { prepare(sql: string): { all(...args: string[]): Row[] }; close(): void };

export function query(file: string, sql: string, session: string): Row[] {
  if (!existsSync(file)) return [];
  let db: Db | undefined;
  try {
    const sqlite = (process as unknown as { getBuiltinModule?: (name: string) => { DatabaseSync: new (file: string, options: object) => Db } }).getBuiltinModule?.("node:sqlite");
    if (!sqlite) return [];
    db = new sqlite.DatabaseSync(file, { readOnly: true });
    return db.prepare(sql).all(session);
  } catch {
    return [];
  } finally {
    db?.close();
  }
}
