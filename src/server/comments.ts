import "server-only";
import { json, type Sql } from "./db";
import { HttpError } from "./http";

export interface CommentRow {
  id: string; path: string; sha: string; block: number; quote: string; user_name: string; body: string;
}

export async function unsentComments(q: Sql, gateId: string, docs: { path: string; sha: string }[], ids: string[]) {
  if (ids.length > 100) throw new HttpError(400, "ส่งความเห็นได้ครั้งละไม่เกิน 100 ข้อ");
  const rows = ids.length ? await q<CommentRow>(`select id,path,sha,block,quote,user_name,body from doc_comments
    where gate_id=$1 and (path,sha) in (select x->>'path',x->>'sha' from jsonb_array_elements($2::jsonb) x)
      and id=any($3::text[]) and sent_at is null and deleted_at is null for update`, [gateId, json(docs), ids]) : [];
  if (rows.length !== new Set(ids).size) throw new HttpError(409, "ความเห็นเปลี่ยนไปแล้ว ลองใหม่");
  return ids.map((id) => rows.find((row) => row.id === id)!);
}

export function commentLines(rows: CommentRow[], docs: { path: string; name: string }[]) {
  return rows.map((row) => {
    const name = docs.find((doc) => doc.path === row.path)?.name ?? row.path;
    const quote = row.quote.replace(/\s+/g, " ").slice(0, 160);
    return `- ${name}, "${quote}": ${row.body} (${row.user_name})`;
  });
}
