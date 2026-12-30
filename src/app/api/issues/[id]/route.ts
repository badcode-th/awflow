import { requireUser } from "@/server/auth";
import { body, handle } from "@/server/http";
import { triage } from "@/server/issues";

export const PATCH = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  await triage((await params).id, user, (await body<{ action?: unknown }>(req)).action);
});
