import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { listTemplates } from "@/server/templates";

export const GET = handle(async () => {
  await requireUser();
  return listTemplates();
});
