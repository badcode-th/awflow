import { handle } from "@/server/http";
import { requireMachine } from "@/server/machine";
import { connectorTemplates } from "@/server/templates";

export const GET = handle(async (req) => {
  await requireMachine(req);
  return { templates: await connectorTemplates() };
});
