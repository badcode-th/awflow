import { createInvite, listInvites } from "@/server/invites";
import { requireUser } from "@/server/auth";
import { body, handle, HttpError, text } from "@/server/http";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req, { params }: Ctx) => listInvites(await requireUser(), (await params).id));

export const POST = handle(async (req, { params }: Ctx) => {
  const actor = await requireUser(), projectId = (await params).id;
  const b = await body<Record<string, unknown>>(req);
  if (!Array.isArray(b.roles)) throw new HttpError(400, "ข้อมูลคำเชิญไม่ถูกต้อง");
  const base = process.env.AWFLOW_URL || new URL(req.url).origin;
  return createInvite(actor, projectId, text(b.name, "ชื่อที่แสดง", 60), b.roles, base);
});
