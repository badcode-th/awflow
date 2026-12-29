import { requireUser } from "@/server/auth";
import { body, handle, HttpError } from "@/server/http";
import { releaseHeld } from "@/server/machines";

export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser(), b = await body<Record<string, unknown>>(req);
  if (typeof b.send !== "boolean") throw new HttpError(400, "ต้องเลือกว่าจะส่งหรือไม่ส่ง");
  return releaseHeld((await params).id, u, b.send);
});
