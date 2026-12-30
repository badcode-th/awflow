import { requireUser } from "@/server/auth";
import { body, handle, HttpError } from "@/server/http";
import { markNoticesRead, NOTICE_KINDS, notices } from "@/server/notifications";
import { pageQuery } from "@/server/page";

export const GET = handle(async (req) => {
  const user = await requireUser(), search = new URL(req.url).searchParams, kind = search.get("kind");
  if (kind !== null && !NOTICE_KINDS.some((k) => k === kind)) throw new HttpError(400, "รายการแจ้งเตือนไม่ถูกต้อง");
  return notices(user.id, { unread: search.get("unread") === "1", kind, project: search.get("project"), q: search.get("q") }, pageQuery(search, 25, 100));
});
export const POST = handle(async (req) => {
  const u = await requireUser(), b = await body<Record<string, unknown>>(req);
  if (b.ids !== undefined && (!Array.isArray(b.ids) || !b.ids.every((x) => typeof x === "string"))) throw new HttpError(400, "รายการแจ้งเตือนไม่ถูกต้อง");
  await markNoticesRead(u.id, b.ids as string[] | undefined);
});
