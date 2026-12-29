import path from "node:path";
import { snapshot } from "../../../../../packages/connector/src/snapshot";
import { ROLES } from "@/lib/stages";
import { newId, requireUser, sha256 } from "@/server/auth";
import { ingest } from "@/server/core";
import { json, sql } from "@/server/db";
import { handle, HttpError } from "@/server/http";

/** โปรเจกต์ตัวอย่างจากข้อมูลสังเคราะห์ของ aidlc-ui ไม่มีเครื่องจริงมารับผลอนุมัติ */
export const POST = handle(async () => {
  const u = await requireUser();
  if (!u.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเพิ่มโปรเจกต์ได้");
  const [old] = await sql("select id from projects where demo");
  if (old) throw new HttpError(409, "มีโปรเจกต์ตัวอย่างอยู่แล้ว");
  const { works } = await snapshot(path.join(process.cwd(), "packages", "reader", "demo", "workspace"));
  // ชุดตัวอย่างหยุดอยู่ที่คำถาม จึงเติมจุดรออนุมัติสมมติให้ลองกดได้
  for (const w of works) {
    const stage = w.currentStage?.slug;
    if (!stage || w.lifecycle !== "in-flight") continue;
    const docs = w.docs.filter((d) => d.stage === stage).map(({ path, name, sha }) => ({ path, name, sha }));
    w.openQuestions = [];
    w.gates = [{ key: "demo", stage, openedAt: w.lastActivity, round: 1, digest: sha256(JSON.stringify(docs)), docs }];
  }
  const id = newId();
  await sql("insert into projects (id,name,demo) values ($1,'Lumen Notes',true)", [id]);
  await sql("insert into members (project_id,user_id,is_admin,roles) values ($1,$2,true,$3)", [id, u.id, json(ROLES)]);
  await ingest(id, null, works);
  return { id };
});
