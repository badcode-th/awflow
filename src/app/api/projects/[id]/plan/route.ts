import { requireProjectAdmin, requireUser } from "@/server/auth";
import { body, handle } from "@/server/http";
import { savePlan } from "@/server/plan";

/** ขั้นที่เปิดใช้ มีผลเมื่อมีคนรันคำสั่ง plan ในโฟลเดอร์โปรเจกต์ */
export const PUT = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const u = await requireUser(), id = (await params).id;
  await requireProjectAdmin(id, u);
  return savePlan(u, id, (await body<{ on?: unknown }>(req)).on);
});
