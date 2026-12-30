import { body, handle } from "@/server/http";
import { intake } from "@/server/issues";
import { scheduleWebhookSend } from "@/server/webhooks";

export const POST = handle(async (req) => {
  const token = /^Bearer (\S+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  const result = await intake(token, (await body<Record<string, unknown> | null>(req, 64 * 1024)) ?? {});
  scheduleWebhookSend();
  return result;
});
