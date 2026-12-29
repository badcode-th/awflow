import { requireUser } from "@/server/auth";
import { createDelegation, myDelegations } from "@/server/delegations";
import { body, handle, text, HttpError } from "@/server/http";

export const GET = handle(async () => myDelegations(await requireUser()));
export const POST = handle(async (req) => {
  const u = await requireUser(), b = await body<Record<string, unknown>>(req);
  if (typeof b.projectId !== "string" || typeof b.toId !== "string") throw new HttpError(400, "การมอบบทบาทไม่ถูกต้อง");
  return createDelegation(u, { projectId: b.projectId, toId: b.toId, startsAt: text(b.startsAt, "เวลาเริ่ม"), endsAt: text(b.endsAt, "เวลาสิ้นสุด") });
});
