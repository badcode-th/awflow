import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";

export const GET = handle(async () => {
  const u = await requireUser();
  return { id: u.id, name: u.name, username: u.username, isAdmin: u.is_admin, isAuditor: Boolean(u.is_auditor) };
});
