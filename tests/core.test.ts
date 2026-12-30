import { beforeEach, expect, test } from "vitest";
import type { WorkSnapshot } from "../packages/connector/src/protocol";
import type { Rule } from "@/lib/stages";
import type { User } from "@/server/auth";
import { approvalState, decide, ingest, jobsFor, reportDelivery } from "@/server/core";
import { voidPending } from "@/server/access";
import { json, sql, tx } from "@/server/db";
import { gateDetail, gateItems, history, workDoc } from "@/server/views";

const T0 = "2026-12-29T01:00:00.000Z", T1 = "2026-12-29T02:00:00.000Z";
const user = (id: string): User => ({ id, name: id, username: id, is_admin: false });
const po = user("po"), tl = user("tl"), admin = user("admin"), outsider = user("outsider");

function work(o: { digest?: string; key?: string; round?: number; stage?: string; at?: string; closed?: "GATE_APPROVED" | "GATE_REJECTED"; session?: boolean; owner?: string | null } = {}): WorkSnapshot {
  const stage = o.stage ?? "functional-design", sha = o.digest ?? "d1";
  const doc = { path: "aidlc/a.md", name: "a.md", stage, sha, text: `body ${sha}` };
  return {
    space: "default", dir: "w1", label: "งาน", description: null, scope: null, lifecycle: "in-flight", completed: 1, planned: 3, currentStage: { slug: stage, name: stage },
    lastActivity: o.at ?? T0, hasSession: o.session ?? true, owner: o.owner ?? null, openQuestions: [], units: [], trace: [], issues: [], questions: [], closed: [], phases: [],
    events: o.closed ? [{ id: "e", type: o.closed, at: T1, stage, text: null }] : [], docs: [doc],
    gates: o.closed ? [] : [{ kind: "stage", unit: null, context: null, key: o.key ?? "1:t0", stage, openedAt: T0, round: o.round ?? 1, digest: sha, docs: [{ path: doc.path, name: doc.name, sha }] }],
  };
}
const RULES: Rule[] = [];
beforeEach(async () => {
  await sql("truncate users, projects, machines cascade");
  for (const u of [po, tl, admin, outsider]) await sql("insert into users (id,username,name,password_hash) values ($1,$1,$1,'x')", [u.id]);
  await sql("insert into projects (id,name,rules) values ('p','P',$1)", [json(RULES)]);
  for (const [u, roles] of [["po", ["PO"]], ["tl", ["Tech Lead"]], ["admin", []]] as const) await sql("insert into members (project_id,user_id,is_admin,roles) values ('p',$1,$2,$3)", [u, u === "admin", json(roles)]);
  for (const m of ["m1", "m2"]) await sql("insert into machines (id,project_id,name,token_hash,last_seen_at) values ($1,'p',$1,$1,now())", [m]);
});
const open = async () => { await ingest("p", "m1", [work()]); return (await gateItems(po))[0]; };
const approve = (id: string, u: User, digest = "d1") => decide(id, u, { kind: "approve", digest, note: null });

test("ส่งให้ agent เมื่อครบทุกกลุ่มเท่านั้น และยืนยันเมื่อ AI-DLC บันทึก", async () => {
  const g = await open();
  expect((await approve(g.id, po)).complete).toBe(false);
  expect(await jobsFor("m1")).toHaveLength(0);
  expect((await approve(g.id, tl)).complete).toBe(true);
  const [job] = await jobsFor("m1");
  expect(job.message.split("\n")[0]).toBe("Approve");
  expect(await jobsFor("m2")).toHaveLength(0);
  await reportDelivery("m1", job.id, { status: "sent" });
  expect((await gateItems(po))[0].delivery?.status).toBe("sent");
  await ingest("p", "m1", [work({ closed: "GATE_APPROVED", at: T1 })]);
  const d = await gateDetail(po, g.id);
  expect([d.outcome, d.delivery?.status]).toEqual(["approved", "confirmed"]);
  expect((await history(po)).items.map((h) => h.delivery)).toEqual(["confirmed", "confirmed"]);
});
test("ไม่มีบทบาทหรือไม่อยู่ในโปรเจกต์ กดไม่ได้ แม้เป็นผู้ดูแล", async () => {
  const g = await open();
  await expect(approve(g.id, admin)).rejects.toMatchObject({ status: 403 });
  await expect(approve(g.id, outsider)).rejects.toMatchObject({ status: 404 });
  await expect(gateDetail(outsider, g.id)).rejects.toMatchObject({ status: 404 });
  await expect(workDoc(outsider, g.workId, "aidlc/a.md")).rejects.toMatchObject({ status: 404 });
});
test("เอกสารเปลี่ยนแล้ว ผลเดิมไม่นับ และกดกับฉบับเก่าไม่ได้", async () => {
  const g = await open();
  await approve(g.id, po);
  await ingest("p", "m1", [work({ digest: "d2", at: T1 })]);
  const d = await gateDetail(po, g.id);
  expect([d.version, d.mine, d.approvals.every((a) => !a.by)]).toEqual([2, true, true]);
  await expect(approve(g.id, po, "d1")).rejects.toMatchObject({ status: 409, code: "changed" });
});
test("เอกสารเปลี่ยนหลังอนุมัติครบแต่ยังไม่ส่ง ต้องไม่ส่งผลเก่า", async () => {
  const g = await open();
  await approve(g.id, po); await approve(g.id, tl);
  await ingest("p", "m1", [work({ digest: "d2", at: T1 })]);
  expect(await jobsFor("m1")).toHaveLength(0);
  expect((await gateItems(po))[0].mine).toBe(true);
});
test("ขอแก้ไขส่งทันที รอบใหม่เทียบกับฉบับก่อนได้", async () => {
  const g = await open();
  await decide(g.id, tl, { kind: "change", digest: "d1", note: "เพิ่มกรณีไม่มีใบเสร็จ" });
  expect((await jobsFor("m1"))[0].message).toMatch(/^Request Changes: เพิ่มกรณีไม่มีใบเสร็จ/);
  await expect(approve(g.id, po)).rejects.toMatchObject({ code: "decided" });
  const next = work({ digest: "d2", key: "2:t1", round: 2, at: T1 });
  next.events = work({ closed: "GATE_REJECTED" }).events; next.gates[0].openedAt = T1;
  await ingest("p", "m1", [next]);
  const [g2] = await gateItems(po);
  expect([g2.round, g2.version]).toEqual([2, 2]);
  expect((await gateDetail(po, g2.id)).docs[0]).toMatchObject({ text: "body d2", previous: "body d1" });
  expect((await gateDetail(po, g.id)).delivery?.status).toBe("confirmed");
});
test("agent จบเทิร์นแต่ AI-DLC ไม่บันทึก ต้องขึ้นว่าไม่สำเร็จ", async () => {
  const g = await open();
  await approve(g.id, po); await approve(g.id, tl);
  const [job] = await jobsFor("m1");
  await reportDelivery("m1", job.id, { status: "sent" });
  await expect(reportDelivery("m2", job.id, { status: "finished" })).rejects.toMatchObject({ status: 404 });
  await reportDelivery("m1", job.id, { status: "finished" });
  expect((await gateItems(po))[0].delivery?.status).toBe("failed");
});
test("ตัวเชื่อมดับกลางเทิร์น เรื่องไม่ค้างตลอดไป", async () => {
  const g = await open();
  await approve(g.id, po); await approve(g.id, tl);
  const [job] = await jobsFor("m1");
  await reportDelivery("m1", job.id, { status: "sent" });
  await sql("update deliveries set sent_at = now() - interval '2 hours'");
  await jobsFor("m1");
  expect((await gateItems(po))[0].delivery?.status).toBe("failed");
});
test("เครื่องที่ข้อมูลเก่ากว่าไม่ทับของใหม่", async () => {
  await ingest("p", "m1", [work({ digest: "d2", at: T1 })]);
  await ingest("p", "m2", [work({ digest: "d1", at: T0, session: false })]);
  const [g] = await gateItems(po);
  expect((await gateDetail(po, g.id)).digest).toBe("d2");
  expect(g.machine).toBe("m1");
});
test("กดพร้อมกันสองครั้ง สร้างการส่งครั้งเดียว", async () => {
  const g = await open();
  await approve(g.id, po);
  const r = await Promise.allSettled([approve(g.id, tl), approve(g.id, tl)]);
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(await jobsFor("m1")).toHaveLength(1);
});
test("คนเดียวสองบทบาทขึ้นกับ one_many_roles", () => {
  const d = [{ kind: "approve", digest: "d", roles: ["PO", "Tech Lead"], user_id: "a", user_name: "a", created_at: new Date() } as never];
  expect(approvalState({ requirements: [["PO"], ["Tech Lead"]], digest: "d" }, d).filter((x) => x.by)).toHaveLength(1);
  expect(approvalState({ requirements: [["PO"], ["Tech Lead"]], digest: "d" }, d, { oneManyRoles: true }).every((x) => x.by)).toBe(true);
});

test("เจ้าของจากเครื่องและชื่อถูกบล็อก แต่ขอแก้ไขได้ และชื่อทำงานโดยไม่มี session machine", async () => {
  await sql("update machines set owner_id='po' where id='m1'");
  const machineOwned = await open();
  await expect(approve(machineOwned.id, po)).rejects.toMatchObject({ status: 403, code: "owner" });
  await expect(decide(machineOwned.id, po, { kind: "change", digest: "d1", note: "แก้" })).resolves.toMatchObject({ complete: false });
  await sql("update deliveries set status='stale'");
  const named = await ingest("p", "m1", [work({ key: "name", owner: " TL ", session: false, at: T1 })]);
  expect(named).toBeUndefined();
  await sql("update works set session_machine_id=null where project_id='p'");
  const [g] = await gateItems(tl);
  expect(g.blocked).toBe("owner");
  await expect(approve(g.id, tl, "d1")).rejects.toMatchObject({ code: "owner" });
});

test("ชื่อเจ้าของเปิด opt-out ได้ และ delivery เดิมใช้ lenient view", async () => {
  await sql("update machines set owner_id=null");
  await sql("update projects set owner_can_approve=true,one_many_roles=true");
  await sql("update members set roles=$1 where project_id='p' and user_id='po'", [json(["PO", "Tech Lead"])]);
  await ingest("p", "m1", [work({ owner: " PO " })]);
  const [g] = await gateItems(po);
  await approve(g.id, po);
  const [job] = await jobsFor("m1");
  expect(job).toBeTruthy();
  await sql("update projects set one_many_roles=false");
  const view = (await gateItems(po))[0];
  expect(view.approvals.every((x) => x.by)).toBe(true);
  expect(JSON.stringify(view.delivery)).not.toContain("digest");
});

test("การจับคู่เลือก maximum matching ไม่ให้คนที่มีสองบทบาทแย่งกลุ่มผิด", () => {
  const d = [
    { kind: "approve", digest: "d", user_id: "a", roles: ["PO", "Tech Lead"], user_name: "A", serial: 1, created_at: new Date() },
    { kind: "approve", digest: "d", user_id: "b", roles: ["PO"], user_name: "B", serial: 2, created_at: new Date() },
  ] as never;
  expect(approvalState({ requirements: [["PO"], ["Tech Lead"]], digest: "d" }, d).every((x) => x.by)).toBe(true);
});

test("void queued approval recreates without the removed person, while failed approval stays failed", async () => {
  await sql("update projects set owner_can_approve=true");
  await sql("update members set roles=$1 where user_id in ('po','tl')", [json(["PO", "Tech Lead"])]);
  await ingest("p", "m1", [work()]);
  const gate = (await gateItems(po))[0];
  await approve(gate.id, po);
  await approve(gate.id, tl);
  await sql("update projects set one_many_roles=true");
  const stopped = await tx((q) => voidPending(q, "po", "p"));
  expect(stopped).toBe(0);
  const deliveries = await sql<{ status: string; message: string }>("select status,message from deliveries order by created_at");
  expect(deliveries[0].status).toBe("stale");
  expect(deliveries[1].status).toBe("queued");
  expect(deliveries[1].message).not.toContain("po");
  await ingest("p", "m1", [work({ digest: "d2", key: "g2", at: T1 })]);
  await sql("update projects set one_many_roles=false");
  const second = (await gateItems(po)).at(-1)!;
  await approve(second.id, po, "d2");
  await approve(second.id, tl, "d2");
  await sql("update projects set one_many_roles=true");
  await sql("update deliveries set status='failed' where digest='d2'");
  expect(await tx((q) => voidPending(q, "tl", "p"))).toBe(0);
  expect((await sql<{ status: string }>("select status from deliveries where digest='d2'"))[0].status).toBe("failed");
});

test("an old non-stale delivery blocks a second delivery even when its digest differs", async () => {
  await sql("update projects set owner_can_approve=true,one_many_roles=true");
  await sql("update members set roles=$1 where user_id='po'", [json(["PO", "Tech Lead"])]);
  await ingest("p", "m1", [work()]);
  const gate = (await gateItems(po))[0];
  await approve(gate.id, po);
  await sql("update deliveries set digest='old-digest',status='sent'");
  await sql("update projects set one_many_roles=false");
  await expect(approve(gate.id, tl)).rejects.toMatchObject({ code: "decided" });
  expect(await sql("select count(*)::int as n from deliveries")).toHaveLength(1);
});
test("นำคนที่อนุมัติไปแล้วบางส่วนออก แม้ยังไม่มีการส่ง ผลของเขาไม่นับต่อ", async () => {
  const g = await open();
  await approve(g.id, po);
  expect(await tx((q) => voidPending(q, "po", "p"))).toBe(0);
  expect((await gateDetail(tl, g.id)).approvals.every((a) => !a.by)).toBe(true);
  expect((await approve(g.id, tl)).complete).toBe(false);
});

test("เครื่องอื่นรายงานแทนไม่ได้ และรายงานซ้ำไม่ทำให้สถานะถอยหลังหรือส่งซ้ำ", async () => {
  const g = await open();
  await approve(g.id, po);
  await approve(g.id, tl);
  // เครื่องยังไม่รายงานว่าส่ง งานเดิมจึงยังอยู่ให้หยิบใหม่หลังเน็ตหลุด
  const [job] = await jobsFor("m1");
  expect((await jobsFor("m1")).map((j) => j.id)).toEqual([job.id]);
  await expect(reportDelivery("m2", job.id, { status: "sent" })).rejects.toMatchObject({ status: 404 });
  await reportDelivery("m1", job.id, { status: "sent" });
  await reportDelivery("m1", job.id, { status: "sent" });
  expect(await jobsFor("m1")).toHaveLength(0);
  expect((await sql<{ attempts: number }>("select attempts from deliveries"))[0].attempts).toBe(1);
  await ingest("p", "m1", [work({ closed: "GATE_APPROVED", at: T1 })]);
  await reportDelivery("m1", job.id, { status: "failed", error: "late" });
  await reportDelivery("m1", job.id, { status: "sent" });
  expect((await gateDetail(po, g.id)).delivery?.status).toBe("confirmed");
});
