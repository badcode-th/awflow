import { requireUser } from "@/server/auth";
import { body, handle } from "@/server/http";
import { deleteTemplate, saveTemplate, templateBody, templateName } from "@/server/templates";

export const PUT = handle(async (req, { params }: { params: Promise<{ name: string }> }) => {
  const user = await requireUser();
  const b = await body<Record<string, unknown>>(req);
  return saveTemplate(user, templateName((await params).name), templateBody(b.body));
});

export const DELETE = handle(async (_req, { params }: { params: Promise<{ name: string }> }) => {
  const user = await requireUser();
  return deleteTemplate(user, templateName((await params).name));
});
