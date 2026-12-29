import { requireUser } from "@/server/auth";
import { body, handle, HttpError, text } from "@/server/http";
import { forwardQuestion } from "@/server/questions";

export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser(), b = await body<Record<string, unknown>>(req);
  if (typeof b.userId !== "string" || !b.userId) throw new HttpError(400, "ไม่พบคนนี้");
  const note = b.note === undefined || b.note === null || b.note === "" ? null : text(b.note, "หมายเหตุ", 500);
  return forwardQuestion((await params).id, user, b.userId, note);
});
