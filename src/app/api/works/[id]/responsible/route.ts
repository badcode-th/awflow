import { requireUser } from "@/server/auth";
import { body, handle, HttpError } from "@/server/http";
import { handOverWork } from "@/server/works";

export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser(), b = await body<Record<string, unknown>>(req);
  if (b.userId !== null && typeof b.userId !== "string") throw new HttpError(400, "ผู้รับผิดชอบต้องเป็นสมาชิกที่เปิดใช้งาน");
  return handOverWork((await params).id, user, b.userId as string | null);
});
