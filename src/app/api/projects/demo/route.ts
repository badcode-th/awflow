import { t } from "@/lib/i18n";
import { snapshot } from "../../../../../packages/connector/src/snapshot";
import { newId, requireUser, sha256 } from "@/server/auth";
import { ingest } from "@/server/core";
import { DEMO_ROOT, loadDemoWiki } from "@/server/wiki";
import { json, sql } from "@/server/db";
import { handle, HttpError } from "@/server/http";
import { audit } from "@/server/audit";
import { tx } from "@/server/db";
import { roleSettings } from "@/server/roles";

/** โปรเจกต์ตัวอย่างจากข้อมูลสังเคราะห์ของ aidlc-ui ไม่มีเครื่องจริงมารับผลอนุมัติ */
export const POST = handle(async () => {
  const u = await requireUser();
  if (!u.is_admin) throw new HttpError(403, "เฉพาะผู้ดูแลระบบเพิ่มโปรเจกต์ได้");
  const [old] = await sql("select id from projects where demo");
  if (old) throw new HttpError(409, "มีโปรเจกต์ตัวอย่างอยู่แล้ว");
  const { works } = await snapshot(DEMO_ROOT);
  // ชุดตัวอย่างหยุดอยู่ที่คำถาม จึงเติมจุดรออนุมัติสมมติให้ลองกดได้
  for (const w of works) {
    const stage = w.currentStage?.slug;
    if (!stage || w.lifecycle !== "in-flight") continue;
    const docs = w.docs.filter((d) => d.stage === stage).map(({ path, name, sha }) => ({ path, name, sha }));
    w.openQuestions = [];
    const plan = stage === "code-generation";
    w.gates = [{ key: "demo", stage, kind: plan ? "plan" : "stage", unit: null, context: null, openedAt: w.lastActivity, round: 1, digest: sha256(JSON.stringify(docs)), docs }];
    if (!plan) w.questions = [{
      key: "demo-question", type: "stage-question", stage, unit: null, askedAt: w.lastActivity, digest: sha256("demo-question"), context: null,
      items: [
        { key: "Q1", title: t("ถ้าแก้โน้ตเดียวกันจากสองเครื่อง ให้เก็บฉบับไหน", "If the same note is edited on two devices, which version should we keep?"), body: "", multi: false, options: [{ value: "A", label: t("ฉบับที่แก้ล่าสุด", "The latest edit") }, { value: "B", label: t("เก็บทั้งสองฉบับ แล้วให้ผู้ใช้เลือก", "Keep both and let the user choose") }] },
        { key: "Q2", title: t("รุ่นแรกต้องซิงก์อะไรบ้าง", "What should the first release sync?"), body: "", multi: true, options: [{ value: "A", label: t("ข้อความ", "Text") }, { value: "B", label: t("รูปภาพ", "Images") }, { value: "C", label: t("ไฟล์แนบ", "Attachments") }] },
      ],
    }];
  }
  // วันที่ในชุดตัวอย่างตายตัว เลื่อนมาเป็นวันนี้ จะได้ไม่ดูเป็นงานค้าง
  const recent = new Date(Date.now() - 2 * 3_600_000).toISOString();
  for (const w of works) {
    w.lastActivity = recent;
    for (const g of w.gates) if (g.key === "demo") g.openedAt = recent;
    for (const x of w.questions) if (x.key === "demo-question") x.askedAt = recent;
  }
  const id = newId();
  await tx(async (q) => {
    const roles = (await roleSettings(q)).roles;
    await q("insert into projects (id,name,demo,owner_can_approve,one_many_roles) values ($1,'Lumen Notes',true,true,true)", [id]);
    await q("insert into members (project_id,user_id,is_admin,roles) values ($1,$2,true,$3)", [id, u.id, json(roles)]);
    await audit(q, { action: "project_created", topic: "member", actorId: u.id, actorName: u.name, target: "Lumen Notes", projectId: id, projectName: "Lumen Notes", detail: {} });
  });
  await ingest(id, null, works);
  await loadDemoWiki(id);
  return { id };
});
