import { body, handle } from "@/server/http";
import { fixResult } from "@/server/issues";
import { requireMachine } from "@/server/machine";

export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const m = await requireMachine(req);
  const b = await body<{ ok?: unknown; text?: unknown }>(req);
  await fixResult(m, (await params).id, b.ok === true, String(b.text ?? ""));
});
