import { requireUser } from "@/server/auth";
import { handle, HttpError } from "@/server/http";
import { isoDate, pageQuery } from "@/server/page";
import { history } from "@/server/views";

export const GET = handle(async (req) => {
  const user = await requireUser(), search = new URL(req.url).searchParams, kind = search.get("kind"), before = search.get("before");
  if (kind !== null && kind !== "approve" && kind !== "change") throw new HttpError(400, "ผลไม่ถูกต้อง");
  if (before !== null && (!/^\d{1,9}$/.test(before) || Number(before) < 1)) throw new HttpError(400, "ตัวเลื่อนไม่ถูกต้อง");
  return history(user, { kind, q: search.get("q"), person: search.get("person"), stage: search.get("stage"), project: search.get("project"), from: isoDate(search.get("from")), before: before ? Number(before) : null }, pageQuery(search));
});
