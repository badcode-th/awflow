import { requireProjectAdmin, requireUser } from "@/server/auth";
import { sql } from "@/server/db";
import { handle, HttpError } from "@/server/http";

export const DELETE = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser(), id = (await params).id;
  const [m] = await sql<{ project_id: string }>("select project_id from machines where id=$1", [id]);
  if (!m) throw new HttpError(404, "ไม่พบเครื่องนี้");
  await requireProjectAdmin(m.project_id, u);
  await sql("update machines set revoked_at=now() where id=$1", [id]);
});
