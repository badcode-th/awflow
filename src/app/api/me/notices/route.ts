import { requireUser } from "@/server/auth";
import { body, handle, HttpError } from "@/server/http";
import { markNoticesRead, notices } from "@/server/notifications";

export const GET = handle(async () => notices((await requireUser()).id));
export const POST = handle(async (req) => {
  const u = await requireUser(), b = await body<Record<string, unknown>>(req);
  if (b.ids !== undefined && (!Array.isArray(b.ids) || !b.ids.every((x) => typeof x === "string"))) throw new HttpError(400, "รายการแจ้งเตือนไม่ถูกต้อง");
  await markNoticesRead(u.id, b.ids as string[] | undefined);
});
