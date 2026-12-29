import { randomInt } from "node:crypto";
import { requireProjectAdmin, requireUser, sha256 } from "@/server/auth";
import { sql } from "@/server/db";
import { handle } from "@/server/http";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export const POST = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser(), id = (await params).id;
  await requireProjectAdmin(id, u);
  const code = Array.from({ length: 12 }, (_, i) => (i && i % 4 === 0 ? "-" : "") + ALPHABET[randomInt(ALPHABET.length)]).join("");
  await sql("delete from pair_codes where expires_at < now()");
  await sql("insert into pair_codes (code_hash,project_id,created_by,expires_at) values ($1,$2,$3,now() + interval '10 minutes')", [sha256(code), id, u.id]);
  return { code };
});
