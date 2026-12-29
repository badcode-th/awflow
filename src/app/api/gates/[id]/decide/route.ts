import { requireUser } from "@/server/auth";
import { decide } from "@/server/core";
import { body, handle, HttpError, text } from "@/server/http";
import { scheduleWebhookSend } from "@/server/webhooks";

export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const b = await body<Record<string, unknown>>(req);
  if (b.kind !== "approve" && b.kind !== "change") throw new HttpError(400, "ผลไม่ถูกต้อง");
  const result = await decide((await params).id, user, {
    kind: b.kind, digest: text(b.digest, "รหัสฉบับ"), note: b.kind === "change" ? text(b.note, "สิ่งที่อยากให้แก้", 4000) : null,
  });
  scheduleWebhookSend();
  return result;
});
