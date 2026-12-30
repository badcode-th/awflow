import { body, handle, HttpError, text } from "@/server/http";
import { acceptInvite, inviteToken } from "@/server/invites";
import { enforceNetwork } from "@/server/network";

export const POST = handle(async (req) => {
  await enforceNetwork();
  const b = await body<Record<string, unknown>>(req);
  const token = inviteToken(b.token);
  const username = text(b.username, "ชื่อผู้ใช้", 60).toLowerCase();
  const password = text(b.password, "รหัสผ่าน");
  if (password.length < 10) throw new HttpError(400, "รหัสผ่านต้องยาวอย่างน้อย 10 ตัว");
  return acceptInvite(token, username, password);
});
