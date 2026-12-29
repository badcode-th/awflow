import { requireUser } from "@/server/auth";
import { decide } from "@/server/core";
import { body, handle, HttpError, text } from "@/server/http";
import { scheduleWebhookSend } from "@/server/webhooks";

export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const b = await body<Record<string, unknown>>(req);
  if (b.kind !== "approve" && b.kind !== "change") throw new HttpError(400, "ผลไม่ถูกต้อง");
  if (b.comments !== undefined && (!Array.isArray(b.comments) || !b.comments.every((id) => typeof id === "string"))) throw new HttpError(400, "ความเห็นไม่ถูกต้อง");
  const comments = b.kind === "change" ? b.comments as string[] | undefined : [];
  let note = "";
  if (b.note !== undefined && b.note !== null) {
    if (typeof b.note !== "string" || b.note.length > 4000) throw new HttpError(400, "สิ่งที่อยากให้แก้ยาวเกิน 4000 ตัวอักษร");
    note = b.note.trim();
  }
  const result = await decide((await params).id, user, {
    kind: b.kind, digest: text(b.digest, "รหัสฉบับ"), note: b.kind === "change" ? note : null, comments,
  });
  scheduleWebhookSend();
  return result;
});
