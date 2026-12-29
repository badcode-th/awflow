import { requireUser } from "@/server/auth";
import { verifyAudit } from "@/server/audit";
import { handle, HttpError } from "@/server/http";

export const GET = handle(async () => {
  const user = await requireUser();
  if (!user.is_admin && !user.is_auditor) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเท่านั้น");
  return verifyAudit();
});
