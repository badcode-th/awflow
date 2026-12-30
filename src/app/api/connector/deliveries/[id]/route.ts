import type { DeliveryReport } from "../../../../../../packages/connector/src/protocol";
import { reportDelivery } from "@/server/core";
import { body, handle, HttpError } from "@/server/http";
import { requireMachine } from "@/server/machine";

export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const m = await requireMachine(req);
  const r = await body<DeliveryReport>(req);
  if (!["sent", "waiting", "finished", "failed", "stale"].includes(r.status)) throw new HttpError(400, "สถานะไม่ถูกต้อง");
  await reportDelivery(m.id, (await params).id, "error" in r ? { status: r.status, error: String(r.error ?? "") } : r);
});
