import { requireUser } from "@/server/auth";
import { body, handle, HttpError, text } from "@/server/http";
import { answerQuestion } from "@/server/questions";
import { scheduleWebhookSend } from "@/server/webhooks";

export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const b = await body<Record<string, unknown>>(req);
  if (!Array.isArray(b.answers)) throw new HttpError(400, "ต้องส่งคำตอบ");
  const result = await answerQuestion((await params).id, user, text(b.digest, "รหัสคำถาม", 4000), b.answers);
  scheduleWebhookSend();
  return result;
});
